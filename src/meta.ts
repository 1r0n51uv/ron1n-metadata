import { arr, HttpError, type Json, num, obj, objs, str } from './http.js'
import { genreNames } from './genres.js'
import type { Store } from './store.js'
import type { StremioClient } from './stremio.js'
import {
  backdrop,
  image,
  pickLogo,
  pickName,
  pickOverview,
  poster,
  type TitleInfo,
  type Tmdb,
} from './tmdb.js'
import type { Addon, MediaType } from './types.js'

export const FRESH_MS = 12 * 3_600_000
const CINEMETA = 'https://v3-cinemeta.strem.io'

const isGeneric = (name: string) => /^(episodio|episode|ep\.?)\s*\d+$/i.test(name.trim())
const minutes = (value: unknown) => (num(value) > 0 ? `${num(value)}min` : undefined)
const isoDate = (value: unknown) => (str(value) ? `${str(value).slice(0, 10)}T00:00:00.000Z` : undefined)
const person = (p: Json, role: string) => ({
  name: str(p.name),
  character: str(p.character) || role,
  photo: image(p.profile_path, 'w500'),
})

/** L'età consigliata: quella italiana, altrimenti quella americana. */
export function certification(o: Json, type: MediaType): string | undefined {
  const of = (country: string) => {
    if (type === 'series')
      return str(objs(obj(o.content_ratings).results).find((r) => r.iso_3166_1 === country)?.rating)
    const dates = objs(obj(o.release_dates).results).find((r) => r.iso_3166_1 === country)
    return objs(dates?.release_dates)
      .map((d) => str(d.certification))
      .find(Boolean)
  }
  return of('IT') || of('US') || undefined
}

interface Episode {
  season: number
  episode: number
  title: string
  overview?: string
  thumbnail?: string
  released?: string
  runtime?: string
  rating?: string
  seasonPoster?: string
}

const incomplete = (e: Episode) => !e.overview || !e.thumbnail || isGeneric(e.title)

/** Le stagioni vere: senza gli speciali e senza quelle annunciate ma vuote. */
const realSeasons = (o: Json) =>
  objs(o.seasons).filter((s) => num(s.season_number) > 0 && num(s.episode_count) > 0)

/**
 * Completa gli episodi con le schede degli altri addon. Le stagioni non sono divise allo stesso modo
 * ovunque: si copia solo da una stagione con lo stesso numero di episodi.
 */
export function fillEpisodes(episodes: Episode[], metas: Json[]): void {
  const count = (list: { season: unknown }[], season: number) =>
    list.filter((v) => num(v.season) === season).length
  for (const meta of metas) {
    if (!episodes.some(incomplete)) return
    const videos = objs(meta.videos).map(
      (v) => ({ ...v, season: num(v.season) }) as Json & { season: number },
    )
    const index = new Map(videos.map((v) => [`${v.season}:${num(v.episode) || num(v.number)}`, v]))
    const matches = new Map(
      [...new Set(episodes.map((e) => e.season))].map((s) => [s, count(videos, s) === count(episodes, s)]),
    )
    for (const e of episodes) {
      if (!incomplete(e) || !matches.get(e.season)) continue
      const v = index.get(`${e.season}:${e.episode}`)
      if (!v) continue
      const title = str(v.title) || str(v.name)
      if (isGeneric(e.title) && title) e.title = title
      e.overview ||= str(v.overview) || str(v.description) || undefined
      e.thumbnail ||= str(v.thumbnail) || undefined
    }
  }
}

/** Una riga di «simili» o di uscite, dai dati ridotti che TMDB dà negli elenchi. */
export function listItem(o: Json, type: MediaType): Json {
  const date = str(o.release_date) || str(o.first_air_date)
  const vote = num(o.vote_average)
  return {
    id: `tmdb:${num(o.id)}`,
    type,
    name: str(o.title) || str(o.name),
    poster: poster(o.poster_path),
    posterShape: 'poster',
    background: backdrop(o.backdrop_path),
    description: str(o.overview) || undefined,
    releaseInfo: date.slice(0, 4) || undefined,
    released: isoDate(date),
    language: str(o.original_language),
    app_extras: {
      tmdbId: num(o.id),
      ...(vote > 0 ? { ratings: { tmdb: { rating: vote.toFixed(1) } } } : {}),
    },
  }
}

/** I consigli di TMDB, o i simili per genere; senza il titolo stesso e chi non ha locandina. */
function similar(o: Json, type: MediaType): Json[] {
  const list = (key: string) =>
    objs(obj(o[key]).results).filter((t) => num(t.id) !== num(o.id) && str(t.poster_path))
  const recommended = list('recommendations')
  return (recommended.length > 0 ? recommended : list('similar')).slice(0, 20).map((t) => listItem(t, type))
}

const airing = (value: unknown): Json | undefined => {
  const e = obj(value)
  if (!str(e.air_date)) return undefined
  return {
    season: num(e.season_number),
    episode: num(e.episode_number),
    name: str(e.name),
    date: str(e.air_date),
  }
}

/** Le parti di una scheda che, se TMDB non le ha, si cercano negli altri addon. */
const CARD_FIELDS = ['poster', 'background', 'logo', 'description']

interface MetaDeps {
  stremio: StremioClient
  tmdb: Tmdb
  /** Le schede uguali per tutti: solo da TMDB e Cinemeta. */
  store: Store
  /**
   * Quelle completate con gli addon di un profilo. Restano sue: gli indirizzi delle immagini di un addon
   * possono contenere le chiavi di chi lo ha configurato.
   */
  own: Store
  addons: () => Addon[]
  /** Quanto si aspettano gli altri addon per la scheda: danno solo il voto IMDb e i ripieghi. */
  waitMs?: number
}

export class MetaBuilder {
  private readonly running = new Map<string, Promise<unknown>>()

  constructor(private readonly deps: MetaDeps) {}

  private get waitMs(): number {
    return this.deps.waitMs ?? 1_500
  }

  /** La copia salvata, che se è vecchia si rifà in sottofondo; senza copia si costruisce. */
  private async cached<T>(store: Store, key: string, build: () => Promise<T | null>): Promise<T | null> {
    const hit = store.cached<T>(key)
    if (hit && Date.now() - hit.at < FRESH_MS) return hit.value
    let task = this.running.get(key) as Promise<T | null> | undefined
    if (!task) {
      task = build()
        .then((value) => {
          if (value !== null) store.cache(key, value)
          return value
        })
        .finally(() => this.running.delete(key))
      this.running.set(key, task)
    }
    if (!hit) return task
    task.catch(() => undefined)
    return hit.value
  }

  /** La scheda senza gli episodi: poche righe, si può chiedere a ogni spostamento sulla TV. */
  async card(type: MediaType, id: string): Promise<Json | null> {
    // La stessa scheda per `tt…` e `tmdb:…`; con il numero non serve cercare prima il titolo.
    const direct = this.deps.tmdb.available && id.startsWith('tmdb:') ? num(id.split(':').at(-1)) : 0
    const tmdbId = direct || (await this.title(type, id))?.tmdbId
    if (tmdbId) {
      const imdbId = direct ? undefined : id
      const card = await this.cached(this.deps.store, `card:${type}:${tmdbId}`, () =>
        this.buildCard(type, tmdbId, imdbId),
      )
      // Gli altri addon si chiedono solo se manca qualcosa che si vede.
      if (!card || CARD_FIELDS.every((f) => card[f]) || !this.hasMetaAddons(type)) return card
      return this.cached(this.deps.own, `completa:${type}:${tmdbId}`, async () => {
        const others = await this.addonMetas(type, str(card.id), this.waitMs)
        const filled = CARD_FIELDS.map((f) => [f, card[f] || others.map((m) => str(m[f])).find(Boolean)])
        return { ...card, ...Object.fromEntries(filled) }
      })
    }
    return this.cached(this.deps.own, `other:${type}:${id}`, async () => {
      const others = await this.addonMetas(type, id)
      return others.sort((a, b) => objs(b.videos).length - objs(a.videos).length)[0] ?? null
    })
  }

  /** La scheda completa del protocollo Stremio. */
  async get(type: MediaType, id: string): Promise<Json | null> {
    const [card, videos] = await Promise.all([
      this.card(type, id),
      type === 'series' ? this.videos(id) : undefined,
    ])
    return card && videos ? { ...card, videos } : card
  }

  /** Gli episodi di una stagione sola. */
  async season(id: string, season: number): Promise<Json | null> {
    const videos: Json[] =
      (await this.videos(id))?.map((v) => ({ ...v })) ?? objs((await this.card('series', id))?.videos)
    return { id, type: 'series', videos: videos.filter((v) => num(v.season) === season) }
  }

  private hasMetaAddons(type: MediaType): boolean {
    return this.deps.addons().some((a) => a.manifest?.metaTypes.includes(type))
  }

  private title(type: MediaType, id: string): Promise<TitleInfo | null> {
    return this.deps.tmdb.available ? this.deps.tmdb.title(type, id) : Promise.resolve(null)
  }

  /** Le schede degli addon che le danno, più Cinemeta; chi non risponde entro `waitMs` si salta. */
  private async addonMetas(type: MediaType, id: string, waitMs?: number): Promise<Json[]> {
    const bases = this.deps
      .addons()
      .filter((a) => a.manifest?.metaTypes.includes(type))
      .map((a) => a.base)
    const found: (Json | undefined)[] = []
    const all = Promise.all(
      [...new Set([...bases, CINEMETA])].map(async (base, i) => {
        found[i] = await this.deps.stremio.meta(base, type, id).catch(() => undefined)
      }),
    )
    let timer: NodeJS.Timeout | undefined
    const late = new Promise(
      (resolve) => (timer = waitMs === undefined ? undefined : setTimeout(resolve, waitMs)),
    )
    await Promise.race([all, late])
    clearTimeout(timer)
    return found.filter((m): m is Json => str(m?.name) !== '')
  }

  /** Il voto IMDb, che TMDB non ha. */
  private async cinemeta(type: MediaType, imdbId: string | undefined): Promise<Json[]> {
    if (!imdbId) return []
    const slow = new Promise<Json>((resolve) => setTimeout(resolve, this.waitMs, {}).unref())
    return [await Promise.race([this.deps.stremio.meta(CINEMETA, type, imdbId).catch(() => ({})), slow])]
  }

  private async buildCard(type: MediaType, tmdbId: number, imdbHint?: string): Promise<Json | null> {
    const early = imdbHint ? this.cinemeta(type, imdbHint) : undefined
    const o = await this.deps.tmdb.details(type, tmdbId).catch((error: unknown) => {
      if (error instanceof HttpError && error.status === 404) return null
      throw error
    })
    if (!o) return null
    const imdbId = imdbHint ?? (str(o.imdb_id) || str(obj(o.external_ids).imdb_id) || undefined)
    const metaId = imdbId ?? `tmdb:${tmdbId}`
    const others = await (early ?? this.cinemeta(type, imdbId))
    const seasons = realSeasons(o)
    const credits = obj(o.credits)
    const cast = objs(credits.cast).slice(0, 24)
    const directors =
      type === 'movie' ? objs(credits.crew).filter((c) => c.job === 'Director') : objs(o.created_by)
    const fromOthers = (field: string) => others.map((m) => str(m[field])).find(Boolean)
    const imdbRating = fromOthers('imdbRating')
    const genres = genreNames(o.genres)
    const cert = certification(o, type)
    const first = str(o.release_date) || str(o.first_air_date)
    const ended = ['Ended', 'Canceled'].includes(str(o.status))
    const lastYear = ended ? str(o.last_air_date).slice(0, 4) : ''
    const countries = objs(o.production_countries).map((c) => str(c.iso_3166_1))
    const trailers = objs(obj(o.videos).results)
      .filter((v) => v.site === 'YouTube' && ['Trailer', 'Teaser'].includes(str(v.type)))
      .sort(
        (a, b) =>
          Number(b.type === 'Trailer') - Number(a.type === 'Trailer') ||
          Number(b.iso_639_1 === 'it') - Number(a.iso_639_1 === 'it') ||
          Number(b.official === true) - Number(a.official === true),
      )
      .slice(0, 5)
    const vote = num(o.vote_average)

    return {
      id: metaId,
      type,
      name: pickName(o),
      tagline: str(o.tagline) || undefined,
      poster: poster(o.poster_path) ?? fromOthers('poster'),
      posterShape: 'poster',
      background: backdrop(o.backdrop_path) ?? fromOthers('background'),
      logo: pickLogo(o) ?? fromOthers('logo'),
      description: pickOverview(o) ?? fromOthers('description'),
      genres,
      cast: cast.map((c) => str(c.name)),
      director: directors.map((d) => str(d.name)),
      status: str(o.status) || undefined,
      ageRating: cert,
      app_extras: {
        tmdbId,
        cast: cast.map((c) => person(c, '')),
        directors: directors.map((d) => person(d, type === 'movie' ? 'Regia' : 'Ideazione')),
        writers: [],
        certification: cert,
        ratings: {
          ...(vote > 0 ? { tmdb: { rating: vote.toFixed(1), votes: num(o.vote_count) } } : {}),
          ...(imdbRating ? { imdb: { rating: imdbRating } } : {}),
        },
        similar: similar(o, type),
        ...(type === 'series'
          ? {
              seasonPosters: seasons.map((s) => poster(s.poster_path) ?? poster(o.poster_path) ?? null),
              seasons: seasons.map((s) => ({
                number: num(s.season_number),
                name: str(s.name),
                episodes: num(s.episode_count),
                poster: poster(s.poster_path),
              })),
              lastEpisode: airing(o.last_episode_to_air),
              nextEpisode: airing(o.next_episode_to_air),
            }
          : {}),
      },
      country: (countries.length > 0 ? countries : arr(o.origin_country).map(str)).join(', '),
      language: str(o.original_language),
      trailers: trailers.map((v) => ({ source: str(v.key), type: 'Trailer' })),
      links: genres.map((name) => ({
        name,
        category: 'genre',
        url: `stremio:///discover/${type}?genre=${encodeURIComponent(name)}`,
      })),
      releaseInfo: type === 'movie' ? first.slice(0, 4) : `${first.slice(0, 4)}-${lastYear}`,
      released: isoDate(first),
      runtime: minutes(o.runtime) ?? minutes(arr(o.episode_run_time)[0]),
      imdbRating,
      behaviorHints: {
        defaultVideoId: type === 'movie' ? metaId : undefined,
        hasScheduledVideos: type === 'series' && !ended,
      },
    }
  }

  /** Gli episodi nel formato Stremio; `null` se TMDB non conosce la serie. */
  private async videos(id: string): Promise<(Episode & { id: string })[] | null> {
    const title = await this.title('series', id)
    if (!title) return null
    const metaId = title.imdbId ?? `tmdb:${title.tmdbId}`
    const videos = await this.cached(this.deps.store, `videos:${title.tmdbId}`, async () => {
      const o = await this.deps.tmdb.details('series', title.tmdbId)
      const episodes = await this.episodes(title.tmdbId, realSeasons(o), str(o.poster_path))
      if (episodes.some(incomplete)) fillEpisodes(episodes, await this.cinemeta('series', title.imdbId))
      return episodes.map((e) => ({
        id: `${metaId}:${e.season}:${e.episode}`,
        ...e,
        available: Boolean(e.released && Date.parse(e.released) <= Date.now()),
      }))
    })
    if (!videos?.some(incomplete) || !this.hasMetaAddons('series')) return videos
    return this.cached(this.deps.own, `completa-videos:${title.tmdbId}`, async () => {
      const filled = videos.map((v) => ({ ...v }))
      fillEpisodes(filled, await this.addonMetas('series', metaId, 8_000))
      return filled
    })
  }

  /** Tutti gli episodi, in italiano e dove manca in inglese. */
  private async episodes(tmdbId: number, seasons: Json[], seriesPoster: string): Promise<Episode[]> {
    const numbers = seasons.map((s) => num(s.season_number))
    const italian = await this.deps.tmdb.seasons(tmdbId, numbers)
    // Una stagione persa darebbe una scheda monca, salvata per ore: meglio riprovare dopo.
    const missing = numbers.filter((n) => !italian.has(n))
    if (missing.length > 0) throw new Error(`stagioni non lette: ${missing.join(', ')}`)
    const raw = numbers.flatMap((n) => objs(italian.get(n)?.episodes).map((e) => ({ n, e })))
    const poor = numbers.filter((n) =>
      raw.some((r) => r.n === n && (!str(r.e.overview) || isGeneric(str(r.e.name)))),
    )
    const english = poor.length
      ? await this.deps.tmdb.seasons(tmdbId, poor, 'en-US').catch(() => new Map<number, Json>())
      : new Map<number, Json>()
    const posters = new Map(seasons.map((s) => [num(s.season_number), poster(s.poster_path)]))
    return raw.map(({ n, e }) => {
      const en = objs(english.get(n)?.episodes).find((x) => x.episode_number === e.episode_number) ?? {}
      const name = str(e.name)
      const vote = num(e.vote_average)
      return {
        season: n,
        episode: num(e.episode_number),
        title: (isGeneric(name) || !name) && str(en.name) && !isGeneric(str(en.name)) ? str(en.name) : name,
        overview: str(e.overview) || str(en.overview) || undefined,
        thumbnail: image(e.still_path, 'w500'),
        released: isoDate(e.air_date),
        runtime: minutes(e.runtime),
        rating: vote > 0 ? vote.toFixed(1) : undefined,
        seasonPoster: posters.get(n) ?? poster(seriesPoster),
      }
    })
  }
}
