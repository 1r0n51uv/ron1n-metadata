import { type Json, num, objs, str } from './http.js'
import type { Tmdb } from './tmdb.js'
import type { Addon, MediaType, RawItem, SourceCatalog } from './types.js'

/** Le categorie non vengono da un addon ma da TMDB: si comportano come un addon in più, con questa base. */
export const GENRES_BASE = 'tmdb:categorie'

type Genre = [id: number, name: string, on: boolean]

/** Quelle accese all'inizio sono poche: ogni categoria è una riga in più nella Home. */
const GENRES: Record<MediaType, Genre[]> = {
  movie: [
    [28, 'Azione', true],
    [12, 'Avventura', true],
    [35, 'Commedia', true],
    [878, 'Fantascienza', true],
    [53, 'Thriller', true],
    [27, 'Horror', true],
    [16, 'Animazione', true],
    [80, 'Crime', false],
    [18, 'Dramma', false],
    [14, 'Fantasy', false],
    [10751, 'Famiglia', false],
    [9648, 'Mistero', false],
    [10749, 'Romantico', false],
    [36, 'Storia', false],
    [10752, 'Guerra', false],
    [10402, 'Musica', false],
    [37, 'Western', false],
    [99, 'Documentario', false],
  ],
  series: [
    [10759, 'Azione e avventura', true],
    [35, 'Commedia', true],
    [80, 'Crime', true],
    [18, 'Dramma', true],
    [10765, 'Fantascienza e fantasy', true],
    [16, 'Animazione', false],
    [9648, 'Mistero', false],
    [10751, 'Famiglia', false],
    [10762, 'Bambini', false],
    [10768, 'Guerra e politica', false],
    [37, 'Western', false],
    [99, 'Documentario', false],
    [10764, 'Reality', false],
  ],
}

const NAMES = new Map(Object.values(GENRES).flatMap((list) => list.map(([id, name]) => [id, name])))

/** I nomi dei generi in italiano: TMDB lascia in inglese quelli delle serie. */
export const genreNames = (genres: unknown): string[] =>
  objs(genres).map((g) => NAMES.get(num(g.id)) ?? str(g.name))

export const genreOptions = (type: MediaType): string[] => GENRES[type].map(([, name]) => name)

const PREFIX = 'genere-'
export const isGenreRow = (id: string) => id.startsWith(PREFIX)

export const genresAddon = (): Addon => ({
  key: 'categorie',
  base: GENRES_BASE,
  name: 'Categorie',
  host: 'themoviedb.org',
  enabledOnNuvio: true,
  manifest: {
    id: 'categorie',
    name: 'Categorie',
    metaTypes: [],
    resources: ['catalog'],
    catalogs: (Object.keys(GENRES) as MediaType[]).flatMap((type) =>
      GENRES[type].map(([id, name, on]): SourceCatalog => ({
        type,
        id: `${PREFIX}${id}`,
        name,
        skip: false,
        defaultExtra: '',
        row: { on },
      })),
    ),
  },
})

const PAGES = ['1', '2', '3', '4', '5']
/** Notiziari, talk show e soap occupano le serie più popolari senza essere quello che si cerca. */
const NOT_SERIES = [10763, 10767, 10766]

/**
 * I titoli di una categoria, i più popolari del momento. Solo quelli che si possono vedere in Italia e
 * con abbastanza voti: senza questi due filtri la popolarità mondiale riempie le righe di sconosciuti.
 */
export async function genreItems(tmdb: Tmdb, catalog: SourceCatalog): Promise<RawItem[]> {
  const kind = catalog.type === 'movie' ? 'movie' : 'tv'
  const params = {
    with_genres: catalog.id.slice(PREFIX.length),
    sort_by: 'popularity.desc',
    include_adult: 'false',
    watch_region: 'IT',
    with_watch_monetization_types: 'flatrate|free|ads|rent|buy',
    'vote_count.gte': '100',
    ...(kind === 'tv' && { without_genres: NOT_SERIES.join(',') }),
  }
  const pages = await Promise.all(PAGES.map((page) => tmdb.get(`/discover/${kind}`, { ...params, page })))
  return pages
    .flatMap((p) => objs(p.results))
    .map((o: Json) => ({
      id: `tmdb:${num(o.id)}`,
      type: catalog.type,
      name: str(o.title) || str(o.name),
    }))
}
