import { describe, expect, it } from 'vitest'
import { buildRow, enrich, fuse, savedRow, toMetaPreview, visible } from './rows.js'
import { Store } from './store.js'
import { StremioClient } from './stremio.js'
import { Tmdb } from './tmdb.js'
import type { Addon, RawItem, Row } from './types.js'

const item = (id: string): RawItem => ({ id, type: 'movie', name: id })
const ids = (items: { id: string }[]) => items.map((i) => i.id)

describe('fuse', () => {
  it('fa salire i titoli presenti in più classifiche', () => {
    expect(ids(fuse([['a', 'b', 'c'].map(item), ['d', 'c'].map(item)]))).toEqual(['c', 'a', 'd', 'b'])
  })

  it('non premia un doppione nella stessa classifica', () => {
    expect(ids(fuse([['a', 'b', 'b'].map(item)]))).toEqual(['a', 'b'])
  })
})

it('senza TMDB resta il titolo dell’addon', () => {
  const raw = { ...item('tt1'), poster: 'https://a.it/p.jpg' }
  expect(enrich(raw, null)).toEqual(raw)
})

it('nasconde solo le lingue note e scelte', () => {
  const items = [{ ...item('a'), lang: 'zh' }, { ...item('b'), lang: 'en' }, item('c')]
  expect(ids(visible(items, ['zh']))).toEqual(['b', 'c'])
})

it('non manda il voto di TMDB come voto IMDb', () => {
  const preview = toMetaPreview({ ...item('a'), rating: '8.0', lang: 'en', tmdbId: 7 })
  expect(preview).toMatchObject({ app_extras: { tmdbId: 7, ratings: { tmdb: { rating: '8.0' } } } })
  expect(preview).not.toHaveProperty('imdbRating')
  expect(preview).not.toHaveProperty('lang')
})

describe('buildRow', () => {
  const catalog = { type: 'movie', id: 'top', name: 'Top', skip: false, defaultExtra: '' } as const
  const addon: Addon = {
    key: 'a',
    base: 'https://a.it/chiave-segreta',
    name: 'A',
    host: 'a.it',
    enabledOnNuvio: true,
    manifest: { id: 'a', name: 'A', metaTypes: [], catalogs: [catalog] },
  }
  const row: Row = {
    type: 'movie',
    id: 'top',
    name: 'Top',
    on: true,
    sources: [{ key: 'a|movie|top', on: true }],
  }

  it('toglie i doppioni con id diversi e, se l’addon cade, tiene la riga', async () => {
    let up = true
    const store = new Store(':memory:')
    const fetchJson = async (url: string) => {
      if (url.startsWith('https://a.it')) {
        if (!up) throw new Error('HTTP 500')
        return { metas: [item('tt1'), item('tmdb:7'), item('tt2')] }
      }
      const { pathname } = new URL(url)
      if (pathname === '/find/tt1') return { movie_results: [{ id: 7 }] }
      if (pathname === '/find/tt2') return { movie_results: [{ id: 8 }] }
      const id = Number(pathname.split('/').at(-1))
      return { id, title: `Film ${id}`, original_language: 'en', external_ids: { imdb_id: `tt${id - 6}` } }
    }
    const ctx = {
      stremio: new StremioClient(fetchJson),
      tmdb: new Tmdb(fetchJson, store, { url: 'https://tmdb.it', key: 'k' }),
      store,
    }
    expect(await buildRow(ctx, row, [addon])).toEqual([])
    expect(ids(savedRow(store, 'movie', 'top')!.value)).toEqual(['tt1', 'tt2'])

    up = false
    const errors = await buildRow(ctx, row, [addon])
    expect(errors).toEqual(['A: HTTP 500'])
    expect(ids(savedRow(store, 'movie', 'top')!.value)).toEqual(['tt1', 'tt2'])
  })
})
