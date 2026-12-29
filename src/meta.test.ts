import { describe, expect, it } from 'vitest'
import { obj, objs } from './http.js'
import { certification, fillEpisodes, MetaBuilder } from './meta.js'
import { Store } from './store.js'
import { StremioClient } from './stremio.js'
import { Tmdb } from './tmdb.js'

const poor = () => [
  { season: 1, episode: 1, title: 'Episodio 1' },
  { season: 1, episode: 2, title: 'Il ritorno', overview: 'Trama' },
]

describe('fillEpisodes', () => {
  it('completa solo quello che manca', () => {
    const episodes = poor()
    fillEpisodes(episodes, [
      {
        videos: [
          { season: 1, episode: 1, title: 'Pilot', overview: 'Plot', thumbnail: 'https://a.it/1.jpg' },
          { season: 1, number: 2, name: 'The return', thumbnail: 'https://a.it/2.jpg' },
        ],
      },
    ])
    expect(episodes).toEqual([
      { season: 1, episode: 1, title: 'Pilot', overview: 'Plot', thumbnail: 'https://a.it/1.jpg' },
      { season: 1, episode: 2, title: 'Il ritorno', overview: 'Trama', thumbnail: 'https://a.it/2.jpg' },
    ])
  })

  it('non copia da una stagione divisa in un altro modo', () => {
    const episodes = poor()
    fillEpisodes(episodes, [{ videos: [{ season: 1, episode: 1, title: 'Altro', overview: 'X' }] }])
    expect(episodes).toEqual(poor())
  })
})

it('l’età consigliata è quella italiana, poi quella americana', () => {
  const results = [
    { iso_3166_1: 'US', rating: 'TV-14' },
    { iso_3166_1: 'IT', rating: 'T' },
  ]
  expect(certification({ content_ratings: { results } }, 'series')).toBe('T')
  expect(certification({ content_ratings: { results: results.slice(0, 1) } }, 'series')).toBe('TV-14')
})

describe('MetaBuilder', () => {
  const builder = (lost = false) => {
    const store = new Store(':memory:')
    const asked: string[] = []
    const fetchJson = async (url: string) => {
      const { hostname, pathname, searchParams } = new URL(url)
      asked.push(pathname)
      if (hostname !== 'tmdb.it') return { meta: { name: 'X', imdbRating: '9.0' } }
      if (pathname.startsWith('/find/')) return { tv_results: [{ id: 5 }] }
      const season = (n: number) => ({
        episodes: [{ episode_number: 1, name: `Titolo ${n}`, overview: 'Trama', still_path: '/s.jpg' }],
      })
      const parts = searchParams.get('append_to_response') ?? ''
      return {
        id: 5,
        name: 'Serie',
        external_ids: { imdb_id: 'tt5' },
        seasons: [0, 1, 2].map((n) => ({ season_number: n, episode_count: 1, name: `S${n}` })),
        next_episode_to_air: { season_number: 2, episode_number: 2, air_date: '2027-01-05' },
        recommendations: {
          results: [
            { id: 5, poster_path: '/a' },
            { id: 6, name: 'Simile', poster_path: '/b' },
          ],
        },
        ...(parts.includes('season/1') && { 'season/1': season(1) }),
        ...(parts.includes('season/2') && !lost && { 'season/2': season(2) }),
      }
    }
    const tmdb = new Tmdb(fetchJson, store, { url: 'https://tmdb.it', key: 'k' })
    return {
      asked,
      metas: new MetaBuilder({
        stremio: new StremioClient(fetchJson),
        tmdb,
        store,
        own: store,
        addons: () => [],
      }),
    }
  }

  it('dà la scheda leggera senza chiedere gli episodi', async () => {
    const { asked, metas } = builder()
    const card = await metas.card('series', 'tmdb:5')
    expect(card).toMatchObject({ id: 'tt5', name: 'Serie', imdbRating: '9.0' })
    // Il titolo si chiede a TMDB una volta sola.
    expect(asked.filter((p) => p === '/tv/5')).toHaveLength(1)
    expect(card).not.toHaveProperty('videos')
    const extras = obj(card?.app_extras)
    expect(extras.nextEpisode).toMatchObject({ season: 2, episode: 2, date: '2027-01-05' })
    expect(objs(extras.seasons).map((s) => s.number)).toEqual([1, 2])
    expect(objs(extras.similar).map((s) => s.name)).toEqual(['Simile'])
  })

  it('dà una stagione sola e la scheda completa, con gli id per le fonti', async () => {
    const { metas } = builder()
    expect(objs((await metas.season('tmdb:5', 2))?.videos).map((v) => v.id)).toEqual(['tt5:2:1'])
    expect(objs((await metas.get('series', 'tt5'))?.videos)).toHaveLength(2)
  })

  it('non salva una serie a cui manca una stagione', async () => {
    const { metas } = builder(true)
    await expect(metas.get('series', 'tt5')).rejects.toThrow('stagioni non lette: 2')
  })
})
