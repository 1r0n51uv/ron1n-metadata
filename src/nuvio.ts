import { randomUUID } from 'node:crypto'
import { type FetchJson, HttpError, num, obj, objs, str } from './http.js'
import type { Store } from './store.js'

interface Session {
  access: string
  refresh: string
  expiresAt: number
}

export interface NuvioAddon {
  url: string
  name: string
  enabled: boolean
}

export interface LoginState {
  code: string
  url: string
  status: 'attesa' | 'collegato' | 'scaduto' | 'errore'
}

const LINK_PAGE = 'https://nuvio.tv/link'

/**
 * L'account Nuvio, in sola lettura: login a codice (come la TV) ed elenco degli addon. Il backend è
 * Supabase; indirizzo e chiave pubblica stanno nel `.env`, la sessione nel file SQLite.
 */
export class Nuvio {
  login?: LoginState
  private renewing?: Promise<Session>

  constructor(
    private readonly fetchJson: FetchJson,
    private readonly store: Store,
    private readonly options: { url: string; key: string; profile: number; pollMs?: number },
  ) {}

  get available(): boolean {
    return Boolean(this.options.url && this.options.key)
  }

  get linked(): boolean {
    return this.store.get('nuvio.session') !== undefined
  }

  private send(path: string, body?: unknown, token?: string): Promise<unknown> {
    if (!this.available) throw new Error('Nuvio non configurato')
    return this.fetchJson(this.options.url + path, {
      method: body === undefined ? 'GET' : 'POST',
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        apikey: this.options.key,
        authorization: `Bearer ${token ?? this.options.key}`,
        'content-type': 'application/json',
      },
    })
  }

  private saveSession(json: unknown): Session {
    const o = obj(json)
    const session: Session = {
      access: str(o.access_token),
      refresh: str(o.refresh_token),
      expiresAt: Date.now() + (num(o.expires_in) || 3600) * 1000,
    }
    if (!session.access || !session.refresh) throw new Error('sessione Nuvio incompleta')
    this.store.set('nuvio.session', session)
    return session
  }

  /** Chiede un codice da inserire su nuvio.tv/link e aspetta l'approvazione in sottofondo. */
  async startLogin(onLinked: () => void): Promise<LoginState> {
    const nonce = randomUUID()
    const answer = await this.send('/rest/v1/rpc/start_device_login_session', {
      p_device_nonce: nonce,
      p_redirect_base_url: LINK_PAGE,
      p_device_type: 'tv',
      p_device_name: 'ron1n metadata',
    })
    const row = objs(answer)[0] ?? {}
    const code = str(row.device_code) || str(row.code)
    if (!code) throw new Error('risposta vuota da Nuvio')
    const page = str(row.verification_uri_complete) || str(row.web_url)
    const login: LoginState = {
      code: str(row.user_code) || code,
      url: page.startsWith('https://') ? page : LINK_PAGE,
      status: 'attesa',
    }
    this.login = login
    const every = this.options.pollMs ?? (num(row.poll_interval_seconds) || 3) * 1000
    void this.waitApproval(login, code, nonce, every, onLinked)
    return login
  }

  private async waitApproval(
    login: LoginState,
    code: string,
    nonce: string,
    every: number,
    onLinked: () => void,
  ): Promise<void> {
    const deadline = Date.now() + 15 * 60_000
    // Un codice nuovo prende il posto di quello vecchio.
    while (this.login === login && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, every).unref())
      try {
        const poll = await this.send('/rest/v1/rpc/poll_tv_login_session', {
          p_code: code,
          p_device_nonce: nonce,
        })
        const status = str((objs(poll)[0] ?? {}).status).toLowerCase()
        if (status === 'approved') {
          this.saveSession(await this.send('/functions/v1/tv-logins-exchange', { code, device_nonce: nonce }))
          login.status = 'collegato'
          onLinked()
          return
        }
        if (status && status !== 'pending') {
          login.status = 'scaduto'
          return
        }
      } catch (error) {
        // Una richiesta persa non annulla il codice; un rifiuto sì.
        if (error instanceof HttpError && error.status < 500) {
          login.status = 'errore'
          return
        }
      }
    }
    if (login.status === 'attesa') login.status = 'scaduto'
  }

  logout(): void {
    this.store.delete('nuvio.session')
    this.login = undefined
  }

  private async token(): Promise<string> {
    const session = this.store.get<Session>('nuvio.session')
    if (!session) throw new Error('account Nuvio non collegato')
    if (Date.now() < session.expiresAt - 60_000) return session.access
    // Il refresh token vale una volta sola: due rinnovi insieme farebbero cadere la sessione.
    this.renewing ??= this.send('/auth/v1/token?grant_type=refresh_token', {
      refresh_token: session.refresh,
    })
      .then((json) => this.saveSession(json))
      .finally(() => (this.renewing = undefined))
    try {
      return (await this.renewing).access
    } catch (error) {
      if (error instanceof HttpError && (error.status === 400 || error.status === 401)) {
        this.logout()
        throw new Error('sessione Nuvio scaduta: ricollega l’account', { cause: error })
      }
      throw error
    }
  }

  /** Le righe di una tabella del profilo, accese e spente, nell'ordine di Nuvio. */
  private async list(table: 'addons' | 'plugins'): Promise<NuvioAddon[]> {
    const token = await this.token()
    const owner = str(await this.send('/rest/v1/rpc/get_sync_owner', {}, token))
    const profiles = objs(await this.send('/rest/v1/rpc/sync_pull_profiles', {}, token))
    const mine = profiles.find((p) => num(p.profile_index) === this.options.profile)
    // Un profilo può usare gli addon o i plugin del principale.
    const profile = mine?.[`uses_primary_${table}`] === true ? 1 : this.options.profile
    const query = new URLSearchParams({
      user_id: `eq.${owner}`,
      profile_id: `eq.${profile}`,
      select: 'url,name,enabled,sort_order',
      order: 'sort_order.asc',
    })
    return objs(await this.send(`/rest/v1/${table}?${query}`, undefined, token))
      .filter((a) => str(a.url))
      .map((a) => ({ url: str(a.url), name: str(a.name), enabled: a.enabled !== false }))
  }

  addons(): Promise<NuvioAddon[]> {
    return this.list('addons')
  }

  /** I repository di plugin: servono solo a mostrarli, li usa direttamente la TV. */
  plugins(): Promise<NuvioAddon[]> {
    return this.list('plugins')
  }
}
