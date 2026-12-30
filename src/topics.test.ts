import { describe, expect, it } from 'vitest'
import { reconcile, topicOf } from './topics.js'
import type { Addon, MediaType } from './types.js'

const catalog = (name: string, id = 'x', type: MediaType = 'movie') => ({
  type,
  id,
  name,
  skip: false,
  defaultExtra: '',
})
const addon = (key: string, names: string[], base = `https://${key}.it`): Addon => ({
  key,
  base,
  name: key,
  host: `${key}.it`,
  enabledOnNuvio: true,
  manifest: { id: key, name: key, metaTypes: [], catalogs: names.map((n) => catalog(n, n)) },
})

describe('topicOf', () => {
  it.each([
    ['Trending Movies', 'tendenza'],
    ['Popolari', 'popolari'],
    ['Anime Popolari - Serie', 'anime'],
    ['Netflix Top 10', 'netflix-top'],
    ['Netflix Movies', 'netflix'],
    ['NOW / Sky Top 10', 'now-top'],
    ['Now Playing', 'cinema'],
    ['Top X Italia', 'top-italia'],
    ['Critically Acclaimed Movies', 'migliori'],
    ['Top 10 Netflix United States', undefined],
    ['Movies by Year', undefined],
    ['Perché hai guardato Eternals', undefined],
  ])('%s → %s', (name, topic) => {
    expect(topicOf(catalog(name))?.id).toBe(topic)
  })
})

describe('reconcile', () => {
  it('unisce gli argomenti uguali di addon diversi', () => {
    const rows = reconcile([], [addon('a', ['Trending']), addon('b', ['Di tendenza'])])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: 'tendenza', on: true })
    expect(rows[0]?.sources.map((s) => s.key)).toEqual(['a|movie|Trending', 'b|movie|Di tendenza'])
  })

  it('lascia spenti i cataloghi che non riconosce', () => {
    const many = Array.from({ length: 100 }, (_, i) => `Consigli ${i}`)
    const rows = reconcile([], [addon('a', many)])
    expect(rows).toHaveLength(100)
    expect(rows.some((r) => r.on)).toBe(false)
  })

  it('tiene a parte i consigli misti, anche se l’argomento o l’id esistono già', () => {
    const recs = addon('r', [])
    recs.manifest!.catalogs = [{ ...catalog('Anime', 'anime'), mixedType: 'recommendr', row: { on: false } }]
    const rows = reconcile([], [addon('a', ['Anime']), recs])
    expect(rows.map((r) => [r.id, r.on])).toEqual([
      ['anime', true],
      ['r-anime', false],
    ])
  })

  it('conserva le scelte anche se l’indirizzo dell’addon cambia', () => {
    const [row] = reconcile([], [addon('a', ['Trending'])])
    const chosen = [{ ...row!, name: 'Mie', on: false }]
    expect(reconcile(chosen, [addon('a', ['Trending'], 'https://a.it/altra-chiave')])).toEqual(chosen)
  })

  it('non dimentica una riga se l’addon non risponde', () => {
    const rows = reconcile([], [addon('a', ['Trending'])])
    expect(reconcile(rows, [])).toEqual(rows)
  })
})
