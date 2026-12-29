import { expect, it } from 'vitest'
import { genreItems, genreNames, genresAddon } from './genres.js'
import { Store } from './store.js'
import { Tmdb } from './tmdb.js'
import { reconcile } from './topics.js'

it('le categorie sono righe a sé, con le principali accese', () => {
  const rows = reconcile([], [genresAddon()])
  const row = (id: string, type: string) => rows.find((r) => r.id === id && r.type === type)
  expect(row('genere-28', 'movie')).toMatchObject({ name: 'Azione', on: true })
  expect(row('genere-10751', 'movie')).toMatchObject({ name: 'Famiglia', on: false })
  expect(row('famiglia', 'movie')).toBeUndefined()
  expect(new Set(rows.map((r) => `${r.type}:${r.id}`)).size).toBe(rows.length)
})

it('chiede solo titoli visibili in Italia e abbastanza votati', async () => {
  const asked: URL[] = []
  const tmdb = new Tmdb(
    async (url) => {
      asked.push(new URL(url))
      return { results: [{ id: 5, name: 'Serie' }] }
    },
    new Store(':memory:'),
    { url: 'https://tmdb.it', key: 'k' },
  )
  const catalog = genresAddon().manifest!.catalogs.find((c) => c.id === 'genere-10759')!
  expect((await genreItems(tmdb, catalog))[0]).toEqual({ id: 'tmdb:5', type: 'series', name: 'Serie' })
  expect(asked[0]?.pathname).toBe('/discover/tv')
  expect(Object.fromEntries(asked[0]!.searchParams)).toMatchObject({
    with_genres: '10759',
    watch_region: 'IT',
    'vote_count.gte': '100',
  })
})

it('traduce i generi che TMDB lascia in inglese', () => {
  expect(
    genreNames([
      { id: 10765, name: 'Sci-Fi & Fantasy' },
      { id: 1, name: 'Altro' },
    ]),
  ).toEqual(['Fantascienza e fantasy', 'Altro'])
})
