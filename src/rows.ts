import { genreItems, GENRES_BASE } from './genres.js'
import { mapLimit } from './http.js'
import type { Store } from './store.js'
import type { StremioClient } from './stremio.js'
import type { TitleInfo, Tmdb } from './tmdb.js'
import { sourceKey } from './topics.js'
import type { Addon, MediaType, RawItem, Row, RowItem, SourceCatalog } from './types.js'

export const ROW_SIZE = 100
/** Quanti titoli si chiedono a ogni catalogo. */
const PER_SOURCE = 60
/** Una classifica vecchia è meglio di una riga vuota, ma non per sempre. */
const STALE_MS = 14 * 86_400_000

/**
 * Unisce più classifiche in una: ogni titolo prende 1/(20+posizione) da ciascun catalogo che lo
 * contiene, quindi quelli presenti in più addon salgono. A parità vince il primo catalogo.
 */
export function fuse(lists: RawItem[][]): RawItem[] {
  const seen = new Map<string, { item: RawItem; score: number }>()
  for (const list of lists) {
    const inList = new Set<string>()
    list.forEach((item, position) => {
      if (inList.has(item.id)) return
      inList.add(item.id)
      const entry = seen.get(item.id) ?? { item, score: 0 }
      entry.score += 1 / (20 + position)
      seen.set(item.id, entry)
    })
  }
  return [...seen.values()].sort((a, b) => b.score - a.score).map((e) => e.item)
}

/** Il titolo con i dati di TMDB; quello che TMDB non ha resta dell'addon. */
export function enrich(item: RawItem, info: TitleInfo | null): RowItem {
  if (!info) return item
  return {
    id: info.imdbId ?? `tmdb:${info.tmdbId}`,
    type: item.type,
    name: info.name || item.name,
    poster: info.poster ?? item.poster,
    background: info.background ?? item.background,
    logo: info.logo ?? item.logo,
    description: info.description ?? item.description,
    releaseInfo: info.year ?? item.releaseInfo,
    genres: info.genres,
    rating: info.rating,
    lang: info.lang,
    tmdbId: info.tmdbId,
  }
}

export interface RowsContext {
  stremio: StremioClient
  tmdb: Tmdb
  store: Store
}

const rowKey = (row: Pick<Row, 'type' | 'id'>) => `row:${row.type}:${row.id}`

/** Fino a `PER_SOURCE` titoli di un catalogo; se l'addon non risponde vale l'ultima copia buona. */
async function sourceItems(
  ctx: RowsContext,
  addon: Addon,
  catalog: SourceCatalog,
): Promise<{ items: RawItem[]; error?: string }> {
  const key = `source:${sourceKey(addon, catalog)}`
  const own = addon.base === GENRES_BASE
  // Le categorie si chiedono più lunghe: il filtro delle lingue può togliere molti titoli.
  const limit = own ? ROW_SIZE : PER_SOURCE
  try {
    const items = own ? await genreItems(ctx.tmdb, catalog) : await ctx.stremio.catalog(addon.base, catalog)
    while (catalog.skip && items.length > 0 && items.length < PER_SOURCE) {
      const known = new Set(items.map((i) => i.id))
      const more = await ctx.stremio.catalog(addon.base, catalog, items.length).catch(() => [])
      const added = more.filter((i) => !known.has(i.id))
      if (added.length === 0) break
      items.push(...added)
    }
    const kept = items.filter((i) => i.type === catalog.type).slice(0, limit)
    if (kept.length > 0) ctx.store.cache(key, kept)
    return { items: kept }
  } catch (error) {
    const hit = ctx.store.cached<RawItem[]>(key)
    const items = hit && Date.now() - hit.at < STALE_MS ? hit.value : []
    return { items, error: (error as Error).message }
  }
}

/** I cataloghi accesi di una riga che esistono ancora, nell'ordine scelto. */
export function rowSources(row: Row, addons: Addon[]): { addon: Addon; catalog: SourceCatalog }[] {
  return row.sources.flatMap(({ key, on }) => {
    if (!on) return []
    for (const addon of addons) {
      const catalog = addon.manifest?.catalogs.find((c) => sourceKey(addon, c) === key)
      if (catalog) return [{ addon, catalog }]
    }
    return []
  })
}

/** Costruisce una riga e la salva. Se nessun addon dà niente lascia quella salvata prima. */
export async function buildRow(ctx: RowsContext, row: Row, addons: Addon[]): Promise<string[]> {
  const results = await Promise.all(
    rowSources(row, addons).map(async ({ addon, catalog }) => ({
      addon,
      ...(await sourceItems(ctx, addon, catalog)),
    })),
  )
  const errors = results.flatMap((r) => (r.error ? [`${r.addon.name}: ${r.error}`] : []))
  const items = fuse(results.map((r) => r.items)).slice(0, ROW_SIZE)
  if (items.length === 0 && errors.length > 0) return errors
  const full = await mapLimit(items, 8, async (item) =>
    // Se TMDB non risponde la riga si fa lo stesso, con i dati dell'addon.
    enrich(item, await ctx.tmdb.title(item.type, item.id).catch(() => null)),
  )
  // Lo stesso titolo può arrivare con id diversi (`tt…` e `tmdb:…`): si toglie dopo l'abbinamento.
  ctx.store.cache(rowKey(row), [...new Map(full.toReversed().map((i) => [i.id, i])).values()].toReversed())
  return errors
}

export const savedRow = (store: Store, type: MediaType, id: string) =>
  store.cached<RowItem[]>(rowKey({ type, id }))

/** Il filtro delle lingue vale quando la riga si legge, così cambiarlo ha effetto subito. */
export function visible(items: RowItem[], hiddenLanguages: string[]): RowItem[] {
  return items.filter((i) => !i.lang || !hiddenLanguages.includes(i.lang))
}

/** Un titolo nel formato del protocollo Stremio. */
export function toMetaPreview({ lang: _lang, rating, tmdbId, ...item }: RowItem): Record<string, unknown> {
  // Le app che conoscono TMDB aprono la scheda senza cercare di nuovo il titolo.
  const extras = tmdbId ? { app_extras: { tmdbId, ...(rating && { ratings: { tmdb: { rating } } }) } } : {}
  return { ...item, posterShape: 'poster', ...extras }
}
