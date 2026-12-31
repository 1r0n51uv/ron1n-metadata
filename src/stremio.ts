import { arr, type FetchJson, type Json, obj, objs, str } from './http.js'
import {
  type AddonKind,
  type AddonManifest,
  MEDIA_TYPES,
  type MediaType,
  type RawItem,
  type SourceCatalog,
} from './types.js'

/** Accetta `stremio://…`, `https://…/manifest.json` e l'indirizzo base. */
export const normalizeBase = (url: string): string =>
  url
    .trim()
    .replace(/^(stremio|nuvio):\/\//, 'https://')
    .replace(/\/manifest\.json$/, '')
    .replace(/\/+$/, '')

const isMedia = (value: unknown): value is MediaType => MEDIA_TYPES.includes(value as MediaType)

/** I tipi propri di un addon di consigli: ogni catalogo mescola film e serie. */
const MIXED_TYPES = ['recommendr']
/** L'unico catalogo misto che parte acceso: «Per te». Gli altri sono decine. */
const MIXED_ON = 'for-you'

/** Le righe di un catalogo del manifest: nessuna se chiede la ricerca o un id, due se mescola film e serie. */
function parseCatalog(c: Json): SourceCatalog[] {
  const id = str(c.id)
  const type = str(c.type)
  const mixed = MIXED_TYPES.includes(type)
  if (!id || !(mixed || isMedia(type))) return []
  const extras = objs(c.extra)
  const required = new Set([
    ...arr(c.extraRequired).map(str),
    ...extras.filter((e) => e.isRequired === true).map((e) => str(e.name)),
  ])
  const values: string[] = []
  for (const name of required) {
    const extra = extras.find((e) => e.name === name) ?? {}
    const value = str(extra.default) || str(arr(extra.options)[0])
    if (name === 'search' || !value) return []
    values.push(`${name}=${encodeURIComponent(value)}`)
  }
  const skip = extras.some((e) => e.name === 'skip') || arr(c.extraSupported).includes('skip')
  const catalog = { id, name: str(c.name) || id, skip, defaultExtra: values.join('&') }
  if (isMedia(type)) return [{ type, ...catalog }]
  return MEDIA_TYPES.map((t) => ({ type: t, ...catalog, mixedType: type, row: { on: id === MIXED_ON } }))
}

const WATCHED = /^(perch[eé]['’]? hai (guardato|visto)|because you(['’]ve)? watched)\b/i

/**
 * Mette nei gruppi i «Perché hai guardato …» di qualunque addon e i temi di Recommendr. Recommendr dà lo
 * stesso consiglio misto (`row-abc`) e di un solo tipo (`row-abc-movies`): il misto resta fuori, o le
 * righe sarebbero doppie.
 */
function withGroups(catalogs: SourceCatalog[]): SourceCatalog[] {
  const recommendr = catalogs.some((c) => c.mixedType)
  const single = new Set(catalogs.filter((c) => !c.mixedType).map((c) => c.id))
  return catalogs.map((c) => {
    if (c.mixedType && (single.has(`${c.id}-movies`) || single.has(`${c.id}-series`))) return c
    if (WATCHED.test(c.name)) return { ...c, group: 'guardati' }
    if (recommendr && !c.id.startsWith(MIXED_ON)) return { ...c, group: 'temi' }
    return c
  })
}

export function parseManifest(json: unknown): AddonManifest {
  const m = obj(json)
  const id = str(m.id)
  if (!id) throw new Error('manifest non valido')
  const types = arr(m.types).filter(isMedia)
  const meta = arr(m.resources).find((r) => r === 'meta' || obj(r).name === 'meta')
  const metaTypes = meta === undefined ? [] : arr(obj(meta).types ?? types).filter(isMedia)
  return {
    id,
    name: str(m.name) || id,
    catalogs: withGroups(objs(m.catalogs).flatMap(parseCatalog)),
    metaTypes,
    resources: arr(m.resources).map((r) => str(r) || str(obj(r).name)),
  }
}

/** I cataloghi vincono: un addon che dà anche le righe va regolato da lì. */
export function kindOf(manifest: AddonManifest | undefined): AddonKind {
  if (!manifest) return 'altro'
  if (manifest.catalogs.length > 0) return 'cataloghi'
  const resources = manifest.resources ?? []
  if (resources.includes('stream')) return 'fonti'
  if (resources.includes('subtitles')) return 'sottotitoli'
  return manifest.metaTypes.length > 0 ? 'cataloghi' : 'altro'
}

/** `type` vale per i titoli che non dicono il loro; senza, quei titoli si saltano. */
export function parseItems(json: unknown, type?: MediaType): RawItem[] {
  return objs(obj(json).metas).flatMap((m) => {
    const id = str(m.id) || str(m.imdb_id)
    const name = str(m.name)
    const itemType = isMedia(m.type) ? m.type : type
    if (!id || !name || !itemType) return []
    return {
      id,
      type: itemType,
      name,
      poster: str(m.poster) || undefined,
      background: str(m.background) || undefined,
      logo: str(m.logo) || undefined,
      description: str(m.description) || undefined,
      releaseInfo: str(m.releaseInfo) || str(m.year) || undefined,
    }
  })
}

export class StremioClient {
  constructor(private readonly fetchJson: FetchJson) {}

  async manifest(base: string): Promise<AddonManifest> {
    return parseManifest(await this.fetchJson(`${base}/manifest.json`))
  }

  async catalog(base: string, catalog: SourceCatalog, skip = 0): Promise<RawItem[]> {
    const extra = [catalog.defaultExtra, skip > 0 ? `skip=${skip}` : ''].filter(Boolean).join('&')
    const path = `${base}/catalog/${encodeURIComponent(catalog.mixedType ?? catalog.type)}/${encodeURIComponent(catalog.id)}`
    const json = await this.fetchJson(`${path}${extra && `/${extra}`}.json`)
    return parseItems(json, catalog.mixedType ? undefined : catalog.type)
  }

  async meta(base: string, type: MediaType, id: string): Promise<Json> {
    const url = `${base}/meta/${type}/${encodeURIComponent(id)}.json`
    return obj(obj(await this.fetchJson(url, { timeoutMs: 8_000 })).meta)
  }
}
