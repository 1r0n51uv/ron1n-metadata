import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { type Json, obj, objs, str } from './http.js'
import { OWNER, type Service } from './service.js'
import { MEDIA_TYPES, type MediaType, type Row } from './types.js'

const PUBLIC_DIR = new URL('../public/', import.meta.url)
const FILES: Record<string, [file: string, type: string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
}
const MAX_BODY = 1_000_000

class BadRequest extends Error {}

const sha = (text: string) => createHash('sha256').update(text).digest()
const isMedia = (value: unknown): value is MediaType => MEDIA_TYPES.includes(value as MediaType)

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  })
  res.end(JSON.stringify(body))
}

async function readBody(req: IncomingMessage): Promise<Json> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > MAX_BODY) throw new BadRequest('richiesta troppo grande')
    chunks.push(chunk)
  }
  try {
    return obj(JSON.parse(Buffer.concat(chunks).toString() || '{}'))
  } catch {
    throw new BadRequest('JSON non valido')
  }
}

export function parseRows(value: unknown): Row[] {
  if (!Array.isArray(value)) throw new BadRequest('righe mancanti')
  const seen = new Set<string>()
  return objs(value).map((r) => {
    const id = str(r.id)
    const name = str(r.name).trim().slice(0, 80)
    if (!isMedia(r.type) || !id || !name || seen.has(`${r.type}:${id}`))
      throw new BadRequest('riga non valida')
    seen.add(`${r.type}:${id}`)
    return {
      type: r.type,
      id,
      name,
      on: r.on === true,
      sources: objs(r.sources).map((s) => ({ key: str(s.key), on: s.on === true })),
      ...(str(r.group) && { group: str(r.group), given: str(r.given) }),
    }
  })
}

/** L'addon: `/a/<segreto>/…`. È l'unica parte aperta a tutti (il resto sta dietro Cloudflare Access). */
async function addon(service: Service, parts: string[], res: ServerResponse): Promise<void> {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  const [secret = '', resource, type, id = '', extra = ''] = parts
  const notFound = () => sendJson(res, 404, { err: 'non trovato' }, cors)
  const profile = service.bySecret(secret)
  if (!profile) return notFound()
  if (resource === 'manifest.json' && parts.length === 2)
    return sendJson(res, 200, profile.manifest(), { ...cors, 'cache-control': 'max-age=300' })
  if (!isMedia(type) || parts.length < 4 || parts.length > 5 || !parts.at(-1)?.endsWith('.json'))
    return notFound()
  const clean = (part: string) => decodeURIComponent(part.replace(/\.json$/, ''))
  const cache = { ...cors, 'cache-control': 'max-age=1800, stale-if-error=604800' }
  if (resource === 'catalog') {
    const params = new URLSearchParams(extra.replace(/\.json$/, ''))
    const result = await profile.catalog(type, clean(id), params)
    return result ? sendJson(res, 200, result, cache) : notFound()
  }
  if (resource === 'meta' && /^(tt\d+|tmdb:(\w+:)?\d+)$/.test(clean(id))) {
    const meta = await profile.meta(type, clean(id), new URLSearchParams(clean(extra)).get('solo') ?? '')
    return meta ? sendJson(res, 200, { meta }, cache) : notFound()
  }
  return notFound()
}

function profileName(value: unknown): string {
  const name = str(value).trim().slice(0, 40)
  if (!name) throw new BadRequest('manca il nome')
  return name
}

/** L'API della paginetta. `profilo` nella query dice su quale profilo si lavora; senza, su quello di chi gestisce. */
async function api(service: Service, req: IncomingMessage, path: string, query: string, res: ServerResponse) {
  const params = new URLSearchParams(query)
  const profile = service.profile(params.get('profilo') ?? OWNER)
  if (!profile) return sendJson(res, 404, { error: 'profilo sconosciuto' })
  if (req.method === 'GET') {
    if (path === '/api/state') return sendJson(res, 200, service.state(profile))
    if (path === '/api/preview') {
      const type = params.get('type')
      const items = isMedia(type) ? await profile.rowItems(type, params.get('id') ?? '') : undefined
      return items ? sendJson(res, 200, items) : sendJson(res, 404, { error: 'riga sconosciuta' })
    }
    return sendJson(res, 404, { error: 'non trovato' })
  }
  // Un altro sito aperto nello stesso browser non deve poter cambiare le scelte.
  const site = req.headers['sec-fetch-site']
  if (site !== undefined && site !== 'same-origin') return sendJson(res, 403, { error: 'origine non valida' })
  if (!req.headers['content-type']?.startsWith('application/json'))
    return sendJson(res, 415, { error: 'serve JSON' })
  const body = await readBody(req)
  switch (`${req.method} ${path}`) {
    case 'POST /api/profiles': {
      const created = service.create(profileName(body.name))
      if (!created) throw new BadRequest('troppi profili')
      return sendJson(res, 200, service.state(created))
    }
    case 'PUT /api/profile':
      service.rename(profile.id, profileName(body.name))
      break
    case 'DELETE /api/profile':
      if (!(await service.remove(profile.id))) throw new BadRequest('questo profilo non si elimina')
      return sendJson(res, 200, service.state(service.owner))
    case 'POST /api/profile/secret':
      profile.renewSecret()
      break
    case 'POST /api/nuvio/login':
      await profile.nuvio.startLogin(() => profile.requestRefresh())
      break
    case 'POST /api/nuvio/logout':
      profile.nuvio.logout()
      break
    case 'POST /api/refresh':
      profile.requestRefresh()
      break
    case 'PUT /api/addon':
      profile.setAddon(str(body.key), body.on === true)
      break
    case 'PUT /api/rows':
      profile.setRows(parseRows(body.rows))
      break
    case 'PUT /api/group':
      if (!profile.setGroup(str(body.key), body.on === true)) throw new BadRequest('gruppo sconosciuto')
      break
    case 'PUT /api/languages':
      if (!Array.isArray(body.hidden)) throw new BadRequest('lingue mancanti')
      profile.hiddenLanguages = body.hidden.map(str).filter((l) => /^[a-z]{2}$/.test(l))
      break
    default:
      return sendJson(res, 404, { error: 'non trovato' })
  }
  return sendJson(res, 200, service.state(profile))
}

/**
 * La pagina con l'impronta di script e stile nei loro indirizzi: browser e Cloudflare tengono in cache i
 * `.js` anche se si chiede di no, e una pagina nuova con lo script di prima si rompe.
 */
async function page(): Promise<string> {
  let html = await readFile(new URL('index.html', PUBLIC_DIR), 'utf8')
  for (const name of ['app.js', 'style.css']) {
    const version = sha(await readFile(new URL(name, PUBLIC_DIR), 'utf8'))
      .toString('hex')
      .slice(0, 12)
    html = html.replace(`"/${name}"`, `"/${name}?v=${version}"`)
  }
  return html
}

async function handle(service: Service, req: IncomingMessage, res: ServerResponse): Promise<void> {
  // Il percorso si legge com'è arrivato: `new URL` risolverebbe i `..`, e `/a/../api` passerebbe il
  // controllo di Access su `/a` finendo sulla parte riservata.
  const [path = '/', query = ''] = (req.url ?? '/').split('?', 2)
  if (path.startsWith('/a/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS')
      return sendJson(res, 405, { err: 'metodo non valido' })
    return addon(service, path.slice(3).split('/'), res)
  }
  if (path === '/health') return sendJson(res, 200, { ok: true })
  if (path.startsWith('/api/')) return api(service, req, path, query, res)
  const file = FILES[path]
  if (!file) return sendJson(res, 404, { error: 'non trovato' })
  const body = path === '/' ? await page() : await readFile(new URL(file[0], PUBLIC_DIR))
  res.writeHead(200, {
    'content-type': file[1],
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'content-security-policy':
      "default-src 'self'; img-src https: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  })
  res.end(body)
}

export function createApp(service: Service): Server {
  return createServer((req, res) => {
    handle(service, req, res).catch((error: Error) => {
      const status = error instanceof BadRequest || error instanceof URIError ? 400 : 502
      if (status === 502) console.error(`richiesta fallita: ${error.message}`)
      if (res.headersSent) res.destroy()
      else sendJson(res, status, { error: error.message }, { 'access-control-allow-origin': '*' })
    })
  })
}
