/** Un errore HTTP. Il messaggio non contiene mai l'indirizzo: può avere dentro le chiavi dell'utente. */
export class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`)
  }
}

export interface FetchOptions {
  method?: string
  headers?: Record<string, string>
  body?: string
  timeoutMs?: number
}

export type FetchJson = (url: string, options?: FetchOptions) => Promise<unknown>

export const fetchJson: FetchJson = async (url, { timeoutMs = 15_000, headers, ...init } = {}) => {
  let response: Response
  try {
    response = await fetch(url, {
      ...init,
      headers: { 'user-agent': 'ron1n-metadata', accept: 'application/json', ...headers },
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    throw new Error((error as Error).name === 'TimeoutError' ? 'non risponde' : 'non raggiungibile', {
      cause: undefined,
    })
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
