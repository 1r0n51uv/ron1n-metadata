import { arr, type FetchJson, HttpError, type Json, num, obj, objs, str } from './http.js'
import { genreNames } from './genres.js'
import type { Store } from './store.js'
import type { MediaType } from './types.js'

const DAY = 86_400_000
const IMAGES = 'https://image.tmdb.org/t/p'

export const image = (path: unknown, size: string): string | undefined =>
  str(path) ? `${IMAGES}/${size}${str(path)}` : undefined
/** Lo sfondo in Full HD: `original` arriva a 4K e su una TV pesa senza vedersi. */
export const backdrop = (path: unknown) => image(path, 'w1920_and_h1080_multi_faces')
export const poster = (path: unknown) => image(path, 'w500')

/** Quello che serve di un titolo per metterlo in una riga. */
export interface TitleInfo {
  tmdbId: number
  imdbId?: string
  type: MediaType
  name: string
  lang: string
  poster?: string
  background?: string
  logo?: string
  description?: string
  genres: string[]
  year?: string
  rating?: string
}

const kind = (type: MediaType) => (type === 'movie' ? 'movie' : 'tv')

/** La traduzione in una lingua, dall'elenco `translations` di TMDB. */
function translation(o: Json, lang: string): { name: string; overview: string } {
  const data = obj(objs(obj(o.translations).translations).find((t) => t.iso_639_1 === lang)?.data)
  return { name: str(data.title) || str(data.name), overview: str(data.overview) }
}

const isLatin = (text: string) => !/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(text)

/**
 * Il nome da mostrare. Senza traduzione italiana TMDB risponde col titolo originale, che può essere in
 * un altro alfabeto («런닝맨»): in quel caso si usa l'inglese.
 */
export function pickName(o: Json): string {
  const name = str(o.title) || str(o.name)
  if (isLatin(name)) return name
  return translation(o, 'it').name || translation(o, 'en').name || name
}

/** Logo italiano, poi inglese, poi senza lingua. Gli SVG non si disegnano sulle TV. */
export function pickLogo(o: Json): string | undefined {
  const logos = objs(obj(o.images).logos).filter((l) => !str(l.file_path).endsWith('.svg'))
  const found = ['it', 'en', ''].map((lang) => logos.find((l) => str(l.iso_639_1) === lang)).find(Boolean)
  return image(found?.file_path, 'w500')
}

export const pickOverview = (o: Json) => str(o.overview) || translation(o, 'en').overview || undefined

export function parseTitle(o: Json, type: MediaType): TitleInfo {
  const vote = num(o.vote_average)
  return {
    tmdbId: num(o.id),
    imdbId: str(o.imdb_id) || str(obj(o.external_ids).imdb_id) || undefined,
    type,
    name: pickName(o),
    lang: str(o.original_language),
    poster: poster(o.poster_path),
    background: backdrop(o.backdrop_path),
    logo: pickLogo(o),
    description: pickOverview(o),
    genres: genreNames(o.genres),
    year: (str(o.release_date) || str(o.first_air_date)).slice(0, 4) || undefined,
    rating: vote > 0 ? vote.toFixed(1) : undefined,
  }
}

export class Tmdb {
  constructor(
    private readonly fetchJson: FetchJson,
    private readonly store: Store,
    private readonly options: { url: string; key: string },
  ) {}

  get available(): boolean {
    return Boolean(this.options.key)
  }

  async get(path: string, params: Record<string, string> = {}): Promise<Json> {
    if (!this.available) throw new Error('chiave TMDB mancante')
    const query = new URLSearchParams({ language: 'it-IT', ...params })
    // Le chiavi v4 sono JWT e vanno nell'intestazione, quelle v3 nell'indirizzo.
    const bearer = this.options.key.startsWith('ey')
    if (!bearer) query.set('api_key', this.options.key)
    const request = () =>
      this.fetchJson(`${this.options.url}${path}?${query}`, {
        headers: bearer ? { authorization: `Bearer ${this.options.key}` } : {},
      })
    try {
      return obj(await request())
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 429) throw error
      await new Promise((resolve) => setTimeout(resolve, 2_000))
      return obj(await request())
    }
  }

  /** Il numero TMDB di un id degli addon: `tt123`, `tmdb:123` o `tmdb:movie:123`. `null` se non c'è. */
  private async findId(type: MediaType, id: string): Promise<number | null> {
    if (id.startsWith('tmdb:')) return num(id.split(':').at(-1)) || null
    if (!/^tt\d+$/.test(id)) return null
    const found = await this.get(`/find/${id}`, { external_source: 'imdb_id' })
    return num(objs(found[`${kind(type)}_results`])[0]?.id) || null
  }

  /** I dati di un titolo, tenuti 14 giorni (1 se TMDB non lo conosce). Senza rete vale la copia vecchia. */
  async title(type: MediaType, id: string): Promise<TitleInfo | null> {
    const key = `title:${type}:${id}`
    const hit = this.store.cached<TitleInfo | null>(key)
    if (hit && Date.now() - hit.at < (hit.value ? 14 : 1) * DAY) return hit.value
    try {
      const info = await this.loadTitle(type, id)
      this.store.cache(key, info)
      return info
    } catch (error) {
      if (hit) return hit.value
      throw error
    }
  }

  private async loadTitle(type: MediaType, id: string): Promise<TitleInfo | null> {
    try {
      const tmdbId = await this.findId(type, id)
      if (!tmdbId) return null
      const details = await this.get(`/${kind(type)}/${tmdbId}`, {
        append_to_response: 'external_ids,images,translations',
        include_image_language: 'it,en,null',
      })
      const info = parseTitle(details, type)
      return id.startsWith('tt') ? { ...info, imdbId: id } : info
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return null
      throw error
    }
  }

  /** La scheda completa, con le stagioni in `season/N` (in `en` i testi inglesi, se servono). */
  async details(type: MediaType, tmdbId: number): Promise<Json> {
    return this.get(`/${kind(type)}/${tmdbId}`, {
      append_to_response: `external_ids,images,translations,credits,videos,recommendations,similar,${type === 'movie' ? 'release_dates' : 'content_ratings'}`,
      include_image_language: 'it,en,null',
      include_video_language: 'it,en',
    })
  }

  /** Le stagioni richieste con i loro episodi: 20 per chiamata, il massimo di TMDB. */
  async seasons(tmdbId: number, numbers: number[], language = 'it-IT'): Promise<Map<number, Json>> {
    const out = new Map<number, Json>()
    for (let i = 0; i < numbers.length; i += 20) {
      const keys = numbers.slice(i, i + 20)
      const part = await this.get(`/tv/${tmdbId}`, {
        language,
        append_to_response: keys.map((n) => `season/${n}`).join(','),
      })
      for (const n of keys) if (part[`season/${n}`]) out.set(n, obj(part[`season/${n}`]))
    }
    return out
  }

  /** I film in uscita in Italia, con la data (40 circa). */
  async upcoming(): Promise<Json[]> {
    const pages = await Promise.all(
      ['1', '2'].map((page) => this.get('/movie/upcoming', { region: 'IT', page })),
    )
    return pages.flatMap((p) => objs(p.results)).filter((m) => str(m.poster_path) && str(m.release_date))
  }

  /** Ricerca per nome; il numero basta, il resto lo dà `title`. */
  async search(type: MediaType, query: string): Promise<number[]> {
    const found = await this.get(`/search/${kind(type)}`, { query, include_adult: 'false' })
    return arr(found.results)
      .map((r) => num(obj(r).id))
      .filter(Boolean)
  }
}
