import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Config } from './config.js'
import { publicOnly } from './guard.js'
import type { FetchJson, Json } from './http.js'
import { Profile, type ProfileDeps } from './profile.js'
import { Store } from './store.js'
import { StremioClient } from './stremio.js'
import { Tmdb } from './tmdb.js'

const ROWS_EVERY_MS = 3 * 3_600_000
const ADDONS_EVERY_MS = 30 * 60_000
const RETRY_MS = 60_000
const MAX_PROFILES = 20
/** Il profilo di chi gestisce: c'è sempre e non si elimina. */
export const OWNER = 'io'

interface ProfileRecord {
  id: string
  name: string
}

const sha = (text: string) => createHash('sha256').update(text).digest()

/** I profili e quello che hanno in comune: TMDB, le schede e i manifest già letti. */
export class Service {
  readonly owner: Profile
  private readonly store: Store
  private readonly deps: ProfileDeps
  /** Per gli addon scelti da altri: solo indirizzi pubblici. */
  private readonly guarded: StremioClient
  private readonly profiles = new Map<string, Profile>()
  private readonly timers: NodeJS.Timeout[] = []
  private retryTimer?: NodeJS.Timeout
  private stopped = false

  constructor(config: Config, fetchJson: FetchJson) {
    this.store = new Store(config.dataDir)
    this.deps = {
      config,
      fetchJson,
      shared: this.store,
      stremio: new StremioClient(fetchJson),
      tmdb: new Tmdb(fetchJson, this.store, { url: config.tmdbUrl, key: config.tmdbKey }),
    }
    this.guarded = new StremioClient(publicOnly(fetchJson))
    // I dati di chi gestisce stanno dov'erano prima dei profili: indirizzo e scelte non cambiano.
    this.owner = new Profile(this.deps, OWNER, this.store)
    this.profiles.set(OWNER, this.owner)
    for (const { id } of this.records) this.profiles.set(id, this.open(id))
  }

  private get records(): ProfileRecord[] {
    return this.store.get<ProfileRecord[]>('profiles') ?? []
  }

  private open(id: string): Profile {
    return new Profile({ ...this.deps, stremio: this.guarded }, id, this.store.scope(id))
  }

  start(): void {
    void this.refresh()
    this.timers.push(
      setInterval(() => void this.each((p) => p.syncAddons()), ADDONS_EVERY_MS).unref(),
      setInterval(() => void this.refresh(), ROWS_EVERY_MS).unref(),
    )
  }

  async stop(): Promise<void> {
    this.timers.forEach(clearInterval)
    clearTimeout(this.retryTimer)
    this.stopped = true
    await Promise.all([...this.profiles.values()].map((p) => p.stop()))
    this.store.close()
  }

  /** Un profilo alla volta: insieme farebbero troppe richieste agli stessi addon. */
  private async each(run: (profile: Profile) => Promise<void>): Promise<void> {
    for (const profile of [...this.profiles.values()])
      await run(profile).catch((error: Error) => console.error(`profilo: ${error.message}`))
  }

  async refresh(): Promise<void> {
    await this.each((p) => p.refresh())
    if (this.stopped) return
    this.store.prune(30 * 86_400_000)
    this.retryOffline(RETRY_MS)
  }

  /** Senza rete si riprova dopo un minuto, poi sempre più di rado, invece di aspettare il giro dopo. */
  private retryOffline(wait: number): void {
    clearTimeout(this.retryTimer)
    if (this.stopped || ![...this.profiles.values()].some((p) => p.offline)) return
    this.retryTimer = setTimeout(() => {
      void this.each(async (p) => {
        if (p.offline) await p.refresh()
      }).then(() => this.retryOffline(Math.min(wait * 2, ADDONS_EVERY_MS)))
    }, wait).unref()
  }

  profile(id: string): Profile | undefined {
    return this.profiles.get(id)
  }

  /** Il profilo a cui appartiene un indirizzo; il confronto non rivela quanto ci si è avvicinati. */
  bySecret(secret: string): Profile | undefined {
    const asked = sha(secret)
    return [...this.profiles.values()].find((p) => timingSafeEqual(asked, sha(p.secret)))
  }

  create(name: string): Profile | undefined {
    if (this.records.length >= MAX_PROFILES) return undefined
    const id = randomBytes(6).toString('hex')
    this.store.set('profiles', [...this.records, { id, name }])
    const profile = this.open(id)
    this.profiles.set(id, profile)
    void profile.refresh()
    return profile
  }

  rename(id: string, name: string): void {
    if (id === OWNER) this.store.set('owner.name', name)
    else
      this.store.set(
        'profiles',
        this.records.map((r) => (r.id === id ? { ...r, name } : r)),
      )
  }

  /** Elimina un profilo con le sue scelte e la sua sessione Nuvio: il suo indirizzo smette di valere. */
  async remove(id: string): Promise<boolean> {
    const profile = this.profiles.get(id)
    if (!profile || id === OWNER) return false
    this.profiles.delete(id)
    this.store.set(
      'profiles',
      this.records.filter((r) => r.id !== id),
    )
    await profile.stop()
    this.store.deleteScope(id)
    return true
  }

  state(profile: Profile): Json {
    const all = [{ id: OWNER, name: this.store.get<string>('owner.name') ?? 'Io' }, ...this.records]
    return {
      profile: profile.id,
      profiles: all.map((r) => ({
        ...r,
        owner: r.id === OWNER,
        linked: this.profiles.get(r.id)?.nuvio.linked ?? false,
      })),
      ...profile.state(),
    }
  }
}
