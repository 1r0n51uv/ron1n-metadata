import { describe, expect, it } from 'vitest'
import { parseManifest } from './stremio.js'
import { reconcile, switchGroup, topicOf } from './topics.js'
import type { Addon, MediaType, Row } from './types.js'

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

describe('gruppi', () => {
  type Entry = [id: string, name: string, type?: string]
  const recs = (...entries: Entry[]): Addon => ({
    ...addon('r', []),
    manifest: parseManifest({
      id: 'r',
      catalogs: entries.map(([id, name, type = 'movie']) => ({ type, id, name })),
    }),
  })
  const forYou: Entry = ['for-you', 'Per te', 'recommendr']
  const coco: Entry = ['row-aaa-movies', 'Perché hai guardato Coco']
  const dark: Entry = ['row-bbb-movies', 'Perché hai guardato Dark']
  const alien: Entry = ['row-ccc-movies', 'Perché hai guardato Alien']
  const theme: Entry = ['row-ddd-movies', 'Anime e lame']
  const watched = 'r|guardati'
  const names = (rows: Row[]) => rows.filter((r) => r.on).map((r) => r.name)
  const start = () => reconcile([], [addon('a', ['Trending']), recs(forYou, coco, theme, dark)])

  it('divide i consigli in «guardati» e «temi», senza «Per te» e senza unirli per argomento', () => {
    expect(start().map((r) => [r.name, r.group, r.on])).toEqual([
      ['Di tendenza', undefined, true],
      ['Per te', undefined, true],
      ['Perché hai guardato Coco', watched, false],
      ['Perché hai guardato Dark', watched, false],
      ['Anime e lame', 'r|temi', false],
      ['Per te', undefined, true],
    ])
  })

  it('lascia fuori la versione mista se c’è quella di un solo tipo', () => {
    const mixed: Entry = ['row-aaa', 'Perché hai guardato Coco', 'recommendr']
    const only: Entry = ['row-eee', 'Perché hai guardato Heat', 'recommendr']
    const rows = reconcile([], [recs(mixed, coco, only)])
    expect(rows.filter((r) => r.group === watched).map((r) => r.sources[0]!.key)).toEqual([
      'r|movie|row-aaa-movies',
      'r|movie|row-eee',
      'r|series|row-eee',
    ])
    // La versione di soli film arriva dopo: la mista, già accesa, non resta doppia.
    const lit = switchGroup(reconcile([], [recs(mixed, dark)]), watched, true)
    const after = reconcile(lit, [recs(mixed, coco, dark)], { [watched]: true })
    expect(names(after).filter((n) => n.endsWith('Coco'))).toHaveLength(1)
  })

  it('con il gruppo acceso segue i cataloghi aggiunti e tolti, e resta al suo posto', () => {
    const lit = switchGroup(start(), watched, true)
    const next = reconcile(lit, [addon('a', ['Trending']), recs(forYou, alien, theme, dark)], {
      [watched]: true,
    })
    expect(names(next)).toEqual([
      'Di tendenza',
      'Per te',
      'Perché hai guardato Dark',
      'Perché hai guardato Alien',
      'Per te',
    ])
    expect(next.some((r) => r.name.endsWith('Coco'))).toBe(false)
  })

  it('una riga spenta a mano resta spenta, e con il gruppo spento le nuove anche', () => {
    const all = [recs(forYou, coco, dark, alien)]
    const lit = switchGroup(start(), watched, true).map((r) =>
      r.name.endsWith('Coco') ? { ...r, on: false } : r,
    )
    expect(names(reconcile(lit, all, { [watched]: true }))).not.toContain('Perché hai guardato Coco')
    expect(names(reconcile(start(), all)).some((n) => n.startsWith('Perché'))).toBe(false)
  })

  it('segue i cambi di nome, ma non tocca un nome scelto a mano', () => {
    const renamed = [recs(forYou, ['row-aaa-movies', 'Perché hai guardato Up'], theme, dark)]
    expect(reconcile(start(), renamed).map((r) => r.name)).toContain('Perché hai guardato Up')
    const mine = start().map((r) => (r.name.endsWith('Coco') ? { ...r, name: 'Mia' } : r))
    const next = reconcile(mine, renamed).map((r) => r.name)
    expect(next).toContain('Mia')
    expect(next).not.toContain('Perché hai guardato Up')
  })

  it('prende le righe salvate prima dei gruppi senza cambiare quelle accese', () => {
    const old = start().map(({ group: _group, given: _given, ...r }) => ({
      ...r,
      on: r.name.endsWith('Coco'),
    }))
    const rows = reconcile(old, [recs(forYou, coco, theme, dark)])
    expect(rows.filter((r) => r.group === watched).map((r) => r.on)).toEqual([true, false])
  })

  it('non toglie righe se l’addon non risponde o dà un elenco vuoto', () => {
    expect(reconcile(start(), [])).toEqual(start())
    expect(reconcile(start(), [recs()])).toEqual(start())
  })
})
