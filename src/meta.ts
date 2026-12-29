import { type Json, num, obj, objs, str } from './http.js'
import type { Store } from './store.js'
import type { StremioClient } from './stremio.js'
import { backdrop, image, pickLogo, pickName, pickOverview, poster, type Tmdb } from './tmdb.js'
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

/**
 * Completa gli episodi con le schede degli altri addon. Le stagioni non sono divise allo stesso modo
 * ovunque: si copia solo da una stagione con lo stesso numero di episodi.
 */
export function fillEpisodes(episodes: Episode[], metas: Json[]): void {
  const incomplete = (e: Episode) => !e.overview || !e.thumbnail || isGeneric(e.title)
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

export class MetaBuilder {
  private readonly running = new Map<string, Promise<Json | null>>()

  constructor(
    private readonly deps: { stremio: StremioClient; tmdb: Tmdb; store: Store; addons: () => Addon[] },
  ) {}

  /** La scheda: subito quella salvata, che se è vecchia si rifà in sottofondo. `null` se non esiste. */
  async get(type: MediaType, id: string): Promise<Json | null> {
    const key = `meta:${type}:${id}`
    const hit = this.deps.store.cached<Json>(key)
    if (hit && Date.now() - hit.at < FRESH_MS) return hit.value
    let build = this.running.get(key)
    if (!build) {
      build = this.build(type, id)
        .then((meta) => {
          if (meta) this.deps.store.cache(key, meta)
          return meta
        })
        .finally(() => this.running.delete(key))
      this.running.set(key, build)
    }
    if (!hit) return build
    build.catch(() => undefined)
    return hit.value
  }

  /** Le schede degli addon che le danno, più Cinemeta; chi non risponde si salta. */
  private async addonMetas(type: MediaType, id: string): Promise<Json[]> {
    const bases = this.deps
      .addons()
      .filter((a) => a.manifest?.metaTypes.includes(type))
      .map((a) => a.base)
    const all = [...new Set([...bases, CINEMETA])]
    const found = await Promise.all(
      all.map((base) => this.deps.stremio.meta(base, type, id).catch(() => ({}))),
    )
    return found.filter((m) => str((m as Json).name))
  }

  private async build(type: MediaType, id: string): Promise<Json | null> {
    const { tmdb } = this.deps
    const othersSoon = this.addonMetas(type, id)
    const title = await tmdb.title(type, id).catch(() => null)
    if (!title) {
      // TMDB non lo conosce: la scheda dell'addon con più episodi.
      const others = await othersSoon
      return others.sort((a, b) => objs(b.videos).length - objs(a.videos).length)[0] ?? null
    }
    const metaId = title.imdbId ?? `tmdb:${title.tmdbId}`
    const [o, others] = await Promise.all([tmdb.details(type, title.tmdbId), othersSoon])
    const seasons = objs(o.seasons).filter((s) => num(s.season_number) > 0 && num(s.episode_count) > 0)
    const episodes = type === 'series' ? await this.episodes(title.tmdbId, seasons, str(o.poster_path)) : []
    fillEpisodes(episodes, others)

    const credits = obj(o.credits)
    const cast = objs(credits.cast).slice(0, 24)
    const directors =
      type === 'movie' ? objs(credits.crew).filter((c) => c.job === 'Director') : objs(o.created_by)
    const imdbRating = others.map((m) => str(m.imdbRating)).find(Boolean)
    const genres = objs(o.genres).map((g) => str(g.name))
    const cert = certification(o, type)
    const first = str(o.release_date) || str(o.first_air_date)
    const ended = ['Ended', 'Canceled'].includes(str(o.status))
    const lastYear = str(o.last_air_date).slice(0, 4)
    const years = type === 'movie' ? first.slice(0, 4) : `${first.slice(0, 4)}-${ended ? lastYear : ''}`
    const trailers = objs(obj(o.videos).results)
      .filter((v) => v.site === 'YouTube' && ['Trailer', 'Teaser'].includes(str(v.type)))
      .sort(
        (a, b) =>
          Number(b.iso_639_1 === 'it') - Number(a.iso_639_1 === 'it') ||
          Number(b.type === 'Trailer') - Number(a.type === 'Trailer'),
      )
      .slice(0, 5)
    const fromOthers = (field: string) => others.map((m) => str(m[field])).find(Boolean)
    const vote = num(o.vote_average)

    return {
      id: metaId,
      type,
      name: pickName(o),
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
        cast: cast.map((c) => person(c, '')),
        directors: directors.map((d) => person(d, type === 'movie' ? 'Regia' : 'Ideazione')),
        writers: [],
        certification: cert,
        ratings: {
          ...(vote > 0 ? { tmdb: { rating: vote.toFixed(1), votes: num(o.vote_count) } } : {}),
          ...(imdbRating ? { imdb: { rating: imdbRating } } : {}),
        },
        ...(type === 'series'
          ? { seasonPosters: seasons.map((s) => poster(s.poster_path) ?? poster(o.poster_path) ?? null) }
          : {}),
      },
      country: objs(o.production_countries)
        .map((c) => str(c.iso_3166_1))
        .join(', '),
      language: str(o.original_language),
      trailers: trailers.map((v) => ({ source: str(v.key), type: 'Trailer' })),
      links: genres.map((name) => ({
        name,
        category: 'genre',
        url: `stremio:///discover/${type}?genre=${encodeURIComponent(name)}`,
      })),
      releaseInfo: years,
      released: isoDate(first),
      runtime: minutes(o.runtime),
      imdbRating,
      ...(type === 'series'
        ? {
            videos: episodes.map((e) => ({
              id: `${metaId}:${e.season}:${e.episode}`,
              ...e,
              available: Boolean(e.released && Date.parse(e.released) <= Date.now()),
            })),
          }
        : {}),
      behaviorHints: {
        defaultVideoId: type === 'movie' ? metaId : undefined,
        hasScheduledVideos: type === 'series' && !ended,
      },
    }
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
