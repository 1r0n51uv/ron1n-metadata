import { describe, expect, it } from 'vitest'
import { kindOf, normalizeBase, parseItems, parseManifest, StremioClient } from './stremio.js'

describe('normalizeBase', () => {
  it('accetta gli indirizzi come li copiano le app', () => {
    for (const url of ['stremio://a.it/x/manifest.json', 'nuvio://a.it/x/manifest.json', ' https://a.it/x/ '])
      expect(normalizeBase(url)).toBe('https://a.it/x')
  })
})

describe('parseManifest', () => {
  const manifest = parseManifest({
    id: 'x',
    name: 'X',
    types: ['movie', 'series'],
    resources: ['catalog', { name: 'meta', types: ['series'] }],
    catalogs: [
      { type: 'movie', id: 'top', name: 'Popular', extra: [{ name: 'skip' }] },
      { type: 'movie', id: 'year', extra: [{ name: 'genre', isRequired: true, options: ['2026', '2025'] }] },
      { type: 'movie', id: 'cerca', extra: [{ name: 'search', isRequired: true }] },
      { type: 'series', id: 'ids', extraRequired: ['lastVideosIds'] },
      { type: 'channel', id: 'tv' },
    ],
  })

  it('tiene solo i cataloghi che possono essere righe', () => {
    expect(manifest.catalogs.map((c) => c.id)).toEqual(['top', 'year'])
    expect(manifest.catalogs[0]?.skip).toBe(true)
    expect(manifest.catalogs[1]?.defaultExtra).toBe('genre=2026')
  })

  it('legge i tipi delle schede dalla risorsa', () => {
    expect(manifest.metaTypes).toEqual(['series'])
  })

  it('rifiuta una pagina che non è un manifest', () => {
    expect(() => parseManifest({ errore: true })).toThrow('manifest non valido')
  })
})

it('salta gli elementi senza id o nome', () => {
  expect(parseItems({ metas: [{ id: 'tt1', name: 'A' }, { name: 'B' }, null] }, 'movie')).toHaveLength(1)
})

it('mette parametro obbligatorio e pagina nel percorso', async () => {
  let asked = ''
  const client = new StremioClient(async (url) => {
    asked = url
    return {}
  })
  const catalog = { type: 'movie', id: 'a b', name: '', skip: true, defaultExtra: 'genre=2026' } as const
  await client.catalog('https://a.it', catalog, 20)
  expect(asked).toBe('https://a.it/catalog/movie/a%20b/genre=2026&skip=20.json')
})

it.each([
  ['cataloghi', ['catalog', 'stream'], [{ type: 'movie', id: 'top' }]],
  [
    'fonti',
    [{ name: 'stream' }],
    [{ type: 'movie', id: 'x', extra: [{ name: 'search', isRequired: true }] }],
  ],
  ['sottotitoli', ['subtitles'], []],
  ['cataloghi', ['meta'], []],
  ['altro', [], []],
])('mette tra «%s» un addon con %j', (kind, resources, catalogs) => {
  expect(kindOf(parseManifest({ id: 'x', types: ['movie'], resources, catalogs }))).toBe(kind)
})
