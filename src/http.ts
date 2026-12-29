/** Un errore HTTP. Il messaggio non contiene mai l'indirizzo: può avere dentro le chiavi dell'utente. */
export class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`)
  }
}

const UNREACHABLE = ['non raggiungibile', 'non risponde']
/** L'errore è della rete, non una risposta: può passare da solo. */
export const isNetworkError = (message: string | undefined) => UNREACHABLE.includes(message ?? '')

export interface FetchOptions {
  method?: string
  headers?: Record<string, string>
  body?: string
  timeoutMs?: number
  /** Controlla l'indirizzo prima di ogni richiesta, anche dopo un reindirizzamento. */
  check?: (url: string) => Promise<void>
}

export type FetchJson = (url: string, options?: FetchOptions) => Promise<unknown>

const MAX_REDIRECTS = 4

export const fetchJson: FetchJson = async (url, { timeoutMs = 15_000, headers, check, ...init } = {}) => {
  const signal = AbortSignal.timeout(timeoutMs)
  const request = {
    ...init,
    headers: { 'user-agent': 'ron1n-metadata', accept: 'application/json', ...headers },
    signal,
    redirect: check ? ('manual' as const) : ('follow' as const),
  }
  let response: Response
  let target = url
  for (let hops = 0; ; hops++) {
    await check?.(target)
    try {
      response = await fetch(target, request)
    } catch (error) {
      throw new Error((error as Error).name === 'TimeoutError' ? 'non risponde' : 'non raggiungibile', {
        cause: undefined,
      })
    }
    const location = response.headers.get('location')
    if (!check || response.status < 300 || response.status > 399 || !location) break
    await response.body?.cancel()
    if (hops === MAX_REDIRECTS || !URL.canParse(location, target)) throw new Error('troppi reindirizzamenti')
    target = new URL(location, target).href
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new HttpError(response.status)
  }
  try {
    return await response.json()
  } catch {
    throw new Error('risposta non valida')
  }
}

export type Json = Record<string, unknown>

export const obj = (value: unknown): Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {}
export const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
export const objs = (value: unknown): Json[] => arr(value).map(obj)
export const str = (value: unknown): string =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''
export const num = (value: unknown): number => {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  return Number.isFinite(n) ? n : 0
}

/** Esegue `run` su ogni elemento, al massimo `limit` alla volta, conservando l'ordine. */
export async function mapLimit<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await run(items[i] as T)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}
