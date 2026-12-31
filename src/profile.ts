import { randomBytes } from 'node:crypto'
import type { Config } from './config.js'
import { genreOptions, GENRES_BASE, genresAddon, isGenreRow } from './genres.js'
import { type FetchJson, isNetworkError, type Json, mapLimit, obj, objs, str } from './http.js'
import { FRESH_MS, listItem, MetaBuilder } from './meta.js'
import { Nuvio, type NuvioAddon } from './nuvio.js'
import { buildRow, enrich, rowSources, savedRow, toMetaPreview, visible } from './rows.js'
import type { Store } from './store.js'
import { kindOf, normalizeBase, type StremioClient } from './stremio.js'
import type { Tmdb } from './tmdb.js'
import { type Groups, reconcile, sourceKey, switchGroup } from './topics.js'
import {
  type Addon,
  type AddonManifest,
  MEDIA_TYPES,
  type MediaType,
  type Row,
  type RowItem,
} from './types.js'

export const ADDON_ID = 'space.ron1n.metadata'
/** Quante ne manda per volta il protocollo a chi scorre la riga. */
const PAGE = 100
/** Cinese, cantonese e le lingue dell'India: quelle che riempivano le righe senza interessare. */
const DEFAULT_HIDDEN = ['zh', 'cn', 'hi', 'ta', 'te', 'ml', 'kn', 'bn', 'pa', 'mr', 'gu', 'ur']

interface AddonRecord {
  base: string
  name: string
  enabled: boolean
}

const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).host : '')

export interface ProfileDeps {
  config: Config
  fetchJson: FetchJson
  stremio: StremioClient
  tmdb: Tmdb
  /** Quello che è uguale per tutti: titoli, schede, manifest. */
  shared: Store
}

/** Una persona: il suo account Nuvio, le sue righe, le sue lingue e il suo indirizzo dell'addon. */
export class Profile {
  readonly nuvio: Nuvio
  private readonly tmdb: Tmdb
  private readonly stremio: StremioClient
  private readonly metas: MetaBuilder
  private list: Addon[] = []
  private syncError?: string
  private lastSync?: number
  private refreshing?: Promise<void>
  private dirty = false
  private preparing = false
  private stopped = false
  private rowErrors = new Map<string, string[]>()

  constructor(
    private readonly deps: ProfileDeps,
    readonly id: string,
    private readonly store: Store,
  ) {
    const { config, fetchJson, stremio, tmdb } = deps
    this.tmdb = tmdb
    this.stremio = stremio
    this.nuvio = new Nuvio(fetchJson, store, {
      url: config.nuvioUrl,
      key: config.nuvioKey,
      profile: this.isOwner ? config.nuvioProfile : 1,
    })
    this.metas = new MetaBuilder({
      stremio,
      tmdb,
      store: deps.shared,
      own: store,
      addons: () => this.activeAddons(),
    })
    if (!this.secret) this.renewSecret()
  }

  private get isOwner(): boolean {
    return this.store === this.deps.shared
  }

  /** Il segreto nell'indirizzo dell'addon. Quello nel `.env` vale solo per chi gestisce. */
  get secret(): string {
    return (this.isOwner && this.deps.config.addonSecret) || (this.store.get<string>('secret') ?? '')
  }

  /** Un indirizzo nuovo: quello di prima smette di valere. */
  renewSecret(): void {
    this.store.set('secret', randomBytes(18).toString('base64url'))
  }

  async stop(): Promise<void> {
    this.stopped = true
    this.dirty = false
    this.nuvio.login = undefined
    await this.refreshing
  }

  /** Nessun addon raggiungibile, o Nuvio irraggiungibile: di solito manca la rete, come dopo un riavvio. */
  get offline(): boolean {
    const addons = this.list.filter((a) => a.base !== GENRES_BASE)
    return (
      isNetworkError(this.syncError) || (addons.length > 0 && addons.every((a) => isNetworkError(a.error)))
    )
  }

  // Addon

  private get addonsOff(): string[] {
    return this.store.get<string[]>('addons.off') ?? []
  }

  activeAddons(): Addon[] {
    const off = new Set(this.addonsOff)
    return this.list.filter((a) => a.manifest && !off.has(a.key))
  }

  /** L'elenco da Nuvio; se non risponde vale l'ultimo letto. */
  private async records(): Promise<AddonRecord[]> {
    let mine = this.store.get<AddonRecord[]>('nuvio.addons') ?? []
    if (this.nuvio.linked) {
      try {
        const addons = await this.nuvio.addons()
        mine = addons.map((a) => ({ base: normalizeBase(a.url), name: a.name, enabled: a.enabled }))
        this.store.set('nuvio.addons', mine)
        const plugins = await this.nuvio.plugins().catch(() => undefined)
        if (plugins) this.store.set('nuvio.plugins', plugins)
        this.syncError = undefined
        this.lastSync = Date.now()
      } catch (error) {
        this.syncError = (error as Error).message
        console.warn(`nuvio: ${this.syncError}`)
      }
    }
    const extra = (this.isOwner ? this.deps.config.extraAddons : []).map((u) => ({
      base: normalizeBase(u),
      name: '',
      enabled: true,
    }))
    const all = [...mine, ...extra]
    return all.filter((a, i) => URL.canParse(a.base) && all.findIndex((b) => b.base === a.base) === i)
  }

  /** Rilegge gli addon e costruisce subito le righe accese che sono nuove o hanno cambiato nome. */
  async sync(): Promise<void> {
    // Un aggiornamento in corso fa già tutto.
    if (this.refreshing) return this.refreshing
    const key = (r: Row) => `${r.type}:${r.id}:${r.name}`
    const before = new Set(this.shownRows().map(key))
    await this.syncAddons()
    const changed = this.shownRows().filter((r) => r.group && !before.has(key(r)))
    if (changed.length === 0 || this.stopped) return
    await mapLimit(changed, 3, (row) => this.build(row))
    void this.prepareCards()
  }

  /** Rilegge addon e manifest e allinea le righe ai cataloghi. */
  private async syncAddons(): Promise<void> {
    const records = await this.records()
    const read = await Promise.all(
      records.map(async (r) => {
        const cacheKey = `manifest:${r.base}`
        try {
          const manifest = await this.stremio.manifest(r.base)
          this.deps.shared.cache(cacheKey, manifest)
          return { ...r, manifest, error: undefined }
        } catch (error) {
          const manifest = this.deps.shared.cached<AddonManifest>(cacheKey)?.value
          return { ...r, manifest, error: (error as Error).message }
        }
      }),
    )
    const used = new Map<string, number>()
    this.list = read
      // Leggere sé stesso farebbe un giro infinito.
      .filter((r) => r.manifest?.id !== ADDON_ID && !r.base.endsWith(`/a/${this.secret}`))
      .map(({ base, name, enabled, manifest, error }) => {
        const host = new URL(base).host
        // Lo stesso addon può esserci due volte con configurazioni diverse.
        const id = manifest?.id ?? host
        const n = (used.get(id) ?? 0) + 1
        used.set(id, n)
        return {
          key: n > 1 ? `${id}#${n}` : id,
          base,
          name: manifest?.name || name || host,
          host,
          enabledOnNuvio: enabled,
          manifest,
          error,
        }
      })
    // Dopo gli altri: le righe nuove si aggiungono in fondo, e prima di collegare Nuvio non ce ne sono.
    // Chi ha collegato Nuvio ma non ha addon di cataloghi ha comunque le categorie.
    if (this.tmdb.available && (this.list.length > 0 || this.lastSync)) this.list.push(genresAddon())
    const before = this.rows()
    const after = this.reconciled(before)
    if (JSON.stringify(after) !== JSON.stringify(before)) this.store.set('rows', after)
  }

  setAddon(key: string, on: boolean): void {
    const off = new Set(this.addonsOff)
    if (on) off.delete(key)
    else off.add(key)
    this.store.set('addons.off', [...off])
    this.store.set('rows', this.reconciled(this.rows()))
    this.requestRefresh()
  }

  // Righe

  rows(): Row[] {
    return this.store.get<Row[]>('rows') ?? []
  }

  setRows(rows: Row[]): void {
    // I cataloghi persi per strada (es. pagina aperta da ieri) tornano come nuovi.
    this.store.set('rows', this.reconciled(rows))
    this.requestRefresh()
  }

  private get groups(): Groups {
    return this.store.get<Groups>('groups') ?? {}
  }

  private reconciled(rows: Row[]): Row[] {
    return reconcile(rows, this.activeAddons(), this.groups)
  }

  /** L'interruttore di un gruppo: vale anche per i cataloghi che l'addon aggiungerà. */
  setGroup(group: string, on: boolean): boolean {
    const rows = this.rows()
    if (!rows.some((r) => r.group === group)) return false
    this.store.set('groups', { ...this.groups, [group]: on })
    this.store.set('rows', switchGroup(rows, group, on))
    this.requestRefresh()
    return true
  }

  private shownRows(): Row[] {
    const addons = this.activeAddons()
    return this.rows().filter((r) => r.on && rowSources(r, addons).length > 0)
  }

  get hiddenLanguages(): string[] {
    return this.store.get<string[]>('languages.hidden') ?? DEFAULT_HIDDEN
  }

  set hiddenLanguages(languages: string[]) {
    this.store.set('languages.hidden', languages)
  }

  requestRefresh(): void {
    if (this.stopped) return
    // Una modifica fatta mentre si aggiorna vale per il giro dopo.
    if (this.refreshing) this.dirty = true
    else void this.refresh()
  }

  /** Rilegge gli addon e ricostruisce le righe accese, tre alla volta. */
  refresh(): Promise<void> {
    this.refreshing ??= this.refreshAll()
      .catch((error: Error) => console.error(`aggiornamento: ${error.message}`))
      .finally(() => {
        this.refreshing = undefined
        if (this.dirty) {
          this.dirty = false
          void this.refresh()
        }
      })
    return this.refreshing
  }

  private async refreshAll(): Promise<void> {
    await this.syncAddons()
    await mapLimit(this.shownRows(), 3, (row) => this.build(row))
    // Le righe sono già usabili: le schede si preparano dopo, senza farle aspettare.
    void this.prepareCards()
    if (!this.offline) this.store.set('rows.refreshed', Date.now())
  }

  /** Prepara le schede dei titoli nelle righe, così sulla TV si aprono subito. Quelle recenti si saltano. */
  private async prepareCards(): Promise<void> {
    if (this.preparing || !this.tmdb.available) return
    this.preparing = true
    try {
      const items = this.shownRows().flatMap((r) =>
        visible(savedRow(this.store, r.type, r.id)?.value ?? [], this.hiddenLanguages),
      )
      const unique = [...new Map(items.map((i) => [`${i.type}:${i.id}`, i])).values()]
      await mapLimit(unique, 4, async (i) => {
        if (!this.stopped) await this.metas.card(i.type, i.id).catch(() => null)
      })
    } finally {
      this.preparing = false
    }
  }

  private async build(row: Row): Promise<void> {
    const errors = await buildRow(this.context, row, this.activeAddons())
    this.rowErrors.set(`${row.type}:${row.id}`, errors)
  }

  private get context() {
    return { stremio: this.stremio, tmdb: this.tmdb, store: this.store }
  }

  async rowItems(type: MediaType, id: string): Promise<RowItem[] | undefined> {
    const row = this.rows().find((r) => r.type === type && r.id === id)
    if (!row) return undefined
    if (!savedRow(this.store, type, id)) await this.build(row)
    return visible(savedRow(this.store, type, id)?.value ?? [], this.hiddenLanguages)
  }

  // Protocollo Stremio

  manifest(): Json {
    return {
      id: ADDON_ID,
      version: '0.5.0',
      name: 'ron1n Metadata',
      description: 'I cataloghi dei tuoi addon uniti, con schede complete in italiano.',
      resources: ['catalog', { name: 'meta', types: MEDIA_TYPES, idPrefixes: ['tt', 'tmdb:'] }],
      types: MEDIA_TYPES,
      catalogs: [
        ...this.shownRows().map((r) => ({
          type: r.type,
          id: r.id,
          name: r.name,
          extra: [
            { name: 'skip', isRequired: false },
            // Una categoria non si filtra per categoria.
            ...(isGenreRow(r.id)
              ? []
              : [{ name: 'genre', isRequired: false, options: genreOptions(r.type) }]),
          ],
        })),
        // La ricerca non è una riga: compare solo quando si cerca.
        ...MEDIA_TYPES.map((type) => ({
          type,
          id: 'cerca',
          name: 'Cerca',
          extra: [{ name: 'search', isRequired: true }],
        })),
      ],
      behaviorHints: { configurable: false, adult: false, p2p: false },
    }
  }

  async catalog(type: MediaType, id: string, extra: URLSearchParams): Promise<Json | undefined> {
    const query = extra.get('search')?.trim()
    if (id === 'cerca') return { metas: query ? await this.search(type, query) : [] }
    if (id === 'uscite') return { metas: type === 'movie' ? this.shown(await this.upcoming()) : [] }
    const items = await this.rowItems(type, id)
    if (!items) return undefined
    const skip = Math.max(0, Number(extra.get('skip')) || 0)
    const genre = extra.get('genre')
    const shown = genre ? items.filter((i) => i.genres?.includes(genre)) : items
    return { metas: shown.slice(skip, skip + PAGE).map(toMetaPreview) }
  }

  /** La ricerca non nasconde le lingue: chi cerca un titolo per nome lo vuole vedere. */
  private async search(type: MediaType, query: string): Promise<Json[]> {
    const ids = await this.tmdb.search(type, query)
    const infos = await mapLimit(ids, 8, (id) => this.tmdb.title(type, `tmdb:${id}`).catch(() => null))
    return infos
      .flatMap((info) => (info ? [enrich({ id: '', type, name: info.name }, info)] : []))
      .filter((item) => item.poster)
      .map(toMetaPreview)
  }

  /** I film in uscita, per il calendario di ron1n-tvOS. Non è nel manifest: non è una riga. */
  private async upcoming(): Promise<Json[]> {
    const hit = this.deps.shared.cached<Json[]>('upcoming')
    if (hit && Date.now() - hit.at < FRESH_MS) return hit.value
    const items = (await this.tmdb.upcoming()).map((m) => listItem(m, 'movie'))
    this.deps.shared.cache('upcoming', items)
    return items
  }

  /**
   * Una scheda. `only` è un'estensione per ron1n-tvOS, che non può scaricare mille episodi a ogni
   * spostamento: `titolo` (come in una riga), `scheda` (senza episodi) o `stagione-N`.
   */
  async meta(type: MediaType, id: string, only = ''): Promise<Json | null> {
    if (!only) return this.withShownSimilar(await this.metas.get(type, id))
    if (only === 'scheda') return this.withShownSimilar(await this.metas.card(type, id))
    if (only === 'titolo') {
      const info = await this.tmdb.title(type, id)
      return info && toMetaPreview(enrich({ id, type, name: info.name }, info))
    }
    const season = /^stagione-(\d+)$/.exec(only)
    return season && type === 'series' ? this.metas.season(id, Number(season[1])) : null
  }

  /** Come `visible`, per gli elenchi già nel formato Stremio. */
  private shown(items: Json[], alwaysShown = ''): Json[] {
    const hidden = this.hiddenLanguages
    return items.filter((i) => str(i.language) === alwaysShown || !hidden.includes(str(i.language)))
  }

  /** Chi apre un anime vuole altri anime: la lingua del titolo aperto resta tra i simili anche se è nascosta. */
  private withShownSimilar(meta: Json | null): Json | null {
    const extras = obj(meta?.app_extras)
    if (!meta || !extras.similar) return meta
    return {
      ...meta,
      app_extras: { ...extras, similar: this.shown(objs(extras.similar), str(meta.language)) },
    }
  }

  // Paginetta

  state(): Json {
    const off = new Set(this.addonsOff)
    const sources: Record<string, Json> = {}
    for (const addon of this.list)
      for (const c of addon.manifest?.catalogs ?? [])
        sources[sourceKey(addon, c)] = { name: c.name, addon: addon.name, active: !off.has(addon.key) }
    return {
      nuvio: {
        available: this.nuvio.available,
        linked: this.nuvio.linked,
        login: this.nuvio.login,
        error: this.syncError,
        lastSync: this.lastSync,
      },
      tmdb: this.tmdb.available,
      manifestUrl: `${this.deps.config.publicUrl}/a/${this.secret}/manifest.json`,
      refreshing: this.refreshing !== undefined,
      refreshed: this.store.get<number>('rows.refreshed'),
      hiddenLanguages: this.hiddenLanguages,
      // Mai l'indirizzo completo: può contenere le chiavi dell'addon.
      addons: this.list.map((a) => ({
        key: a.key,
        name: a.name,
        host: a.host,
        on: !off.has(a.key),
        enabledOnNuvio: a.enabledOnNuvio,
        error: a.error,
        kind: kindOf(a.manifest),
        catalogs: a.manifest?.catalogs.length ?? 0,
        meta: (a.manifest?.metaTypes.length ?? 0) > 0,
      })),
      plugins: (this.store.get<NuvioAddon[]>('nuvio.plugins') ?? []).map((p) => ({
        name: p.name || hostOf(p.url),
        host: hostOf(p.url),
        enabledOnNuvio: p.enabled,
      })),
      sources,
      groups: this.groups,
      rows: this.rows().map((r) => ({
        ...r,
        genre: isGenreRow(r.id),
        count: visible(savedRow(this.store, r.type, r.id)?.value ?? [], this.hiddenLanguages).length,
        errors: this.rowErrors.get(`${r.type}:${r.id}`) ?? [],
      })),
    }
  }
}
