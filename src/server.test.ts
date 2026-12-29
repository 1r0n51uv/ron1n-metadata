import { type AddressInfo, connect } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readConfig } from './config.js'
import { obj, objs } from './http.js'
import { createApp } from './server.js'
import { Service } from './service.js'

const CHIAVE = 'chiave-dell-utente'
const service = new Service(
  readConfig({
    DATA_DIR: ':memory:',
    ADDON_SECRET: 'segreto',
    PUBLIC_URL: 'https://metadata.it/',
    TMDB_API_KEY: 'k',
    TMDB_API_URL: 'https://tmdb.it',
    ADDONS: `https://a.it/${CHIAVE}/manifest.json https://b.it/manifest.json https://metadata.it/a/segreto/manifest.json`,
  }),
  async (url) => {
    if (url === `https://a.it/${CHIAVE}/manifest.json`)
      return { id: 'a', name: 'A', catalogs: [{ type: 'movie', id: 'trending', name: 'Trending' }] }
    if (url === `https://a.it/${CHIAVE}/catalog/movie/trending.json`)
      return { metas: [{ id: 'tt1', name: 'Uno' }] }
    const { hostname, pathname } = new URL(url)
    if (hostname === 'tmdb.it' && /^\/(tv|movie)\/\d+$/.test(pathname)) {
      const simile = (id: number, lang: string) => ({
        id,
        name: lang,
        original_language: lang,
        poster_path: '/p',
      })
      const results = [simile(8, 'ja'), simile(9, 'zh'), simile(10, 'en')]
      return { id: 7, name: 'Anime', original_language: 'ja', recommendations: { results } }
    }
    throw new Error('HTTP 401')
  },
)
const server = createApp(service)
let base = ''

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  await service.refresh()
})
afterAll(async () => {
  server.close()
  await service.stop()
})

/** Una richiesta con il percorso esatto: `fetch` risolverebbe i `..` prima di mandarla. */
const rawStatus = (path: string) =>
  new Promise<number>((resolve, reject) => {
    const { port } = server.address() as AddressInfo
    const socket = connect(port, '127.0.0.1', () =>
      socket.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`),
    )
    socket.once('data', (data) => {
      resolve(Number(data.toString().split(' ')[1]))
      socket.destroy()
    })
    socket.once('error', reject)
  })

describe('addon', () => {
  it('dà manifest e righe a chi ha il segreto', async () => {
    const manifest = obj(await (await fetch(`${base}/a/segreto/manifest.json`)).json())
    expect(objs(manifest.catalogs)[0]).toMatchObject({ type: 'movie', id: 'tendenza', name: 'Di tendenza' })
    const response = await fetch(`${base}/a/segreto/catalog/movie/tendenza.json`)
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
    expect(obj(await response.json()).metas).toEqual([
      { id: 'tt1', type: 'movie', name: 'Uno', posterShape: 'poster' },
    ])
    const next = await fetch(`${base}/a/segreto/catalog/movie/tendenza/skip=100.json`)
    expect(obj(await next.json()).metas).toEqual([])
  })

  it('tra i simili tiene la lingua del titolo aperto anche se è nascosta', async () => {
    const before = service.owner.hiddenLanguages
    service.owner.hiddenLanguages = ['ja', 'zh']
    const response = await fetch(`${base}/a/segreto/meta/series/tmdb:7/solo=scheda.json`)
    const { app_extras } = obj(obj(await response.json()).meta)
    expect(objs(obj(app_extras).similar).map((s) => s.name)).toEqual(['ja', 'en'])
    service.owner.hiddenLanguages = before
  })

  it('senza segreto risponde 404', async () => {
    for (const path of ['/a/altro/manifest.json', '/a//manifest.json', '/a/'])
      expect((await fetch(base + path)).status).toBe(404)
  })

  it('dal percorso pubblico non si arriva alla parte riservata', async () => {
    for (const path of ['/a/../api/state', '/a/segreto/../../api/state', '/a/%2e%2e/api/state'])
      expect(await rawStatus(path)).toBe(404)
  })
})

it('la pagina chiede script e stile con la loro impronta', async () => {
  const html = await (await fetch(base)).text()
  const files = [...html.matchAll(/"(\/(?:app\.js|style\.css)\?v=[0-9a-f]{12})"/g)].map((m) => m[1])
  expect(files).toHaveLength(2)
  for (const file of files) expect((await fetch(base + file)).status).toBe(200)
})

describe('api', () => {
  it('non rivela gli indirizzi degli addon, mostra gli errori e non legge sé stesso', async () => {
    const text = await (await fetch(`${base}/api/state`)).text()
    expect(text).not.toContain(CHIAVE)
    const { addons } = JSON.parse(text)
    expect(addons.map((a: { key: string }) => a.key)).toEqual(['a', 'b.it', 'categorie'])
    expect(addons[1]).toMatchObject({ host: 'b.it', error: 'HTTP 401' })
  })

  it('rifiuta le modifiche da un altro sito', async () => {
    const send = (headers: Record<string, string>) =>
      fetch(`${base}/api/languages`, { method: 'PUT', body: '{"hidden":["ko"]}', headers })
    const json = { 'content-type': 'application/json' }
    expect((await send({ ...json, 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect((await send({})).status).toBe(415)
    expect((await send({ ...json, 'sec-fetch-site': 'same-origin' })).status).toBe(200)
    expect(service.owner.hiddenLanguages).toEqual(['ko'])
  })

  it('rifiuta righe non valide', async () => {
    const response = await fetch(`${base}/api/rows`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rows: [{ type: 'altro', id: 'x', name: 'X' }] }),
    })
    expect(response.status).toBe(400)
  })
})
