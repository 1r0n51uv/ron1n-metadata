// Finti Nuvio, TMDB e addon per le prove: niente rete e niente chiavi vere.
import { createServer } from 'node:http'

const PORT = 4174
const base = `http://localhost:${PORT}`
let polls = 0

const manifest = (id, name) => ({
  id,
  name,
  types: ['series'],
  resources: ['catalog'],
  catalogs: [
    { type: 'movie', id: 'trending', name: 'Trending' },
    { type: 'movie', id: 'strani', name: `Consigli di ${name}` },
  ],
})
const film = (n) => ({ id: `tt${n}`, type: 'movie', name: `Film ${n}`, poster: `${base}/p.png` })
const title = (n) => ({
  id: n,
  title: `Titolo ${n}`,
  original_language: n === 3 ? 'zh' : 'en',
  external_ids: { imdb_id: `tt${n}` },
})

const routes = [
  [/start_device_login/, () => [{ device_code: 'd', user_code: 'PROVA7', poll_interval_seconds: 1 }]],
  [/poll_tv_login/, () => [{ status: ++polls > 1 ? 'approved' : 'pending' }]],
  [/tv-logins-exchange/, () => ({ access_token: 'a', refresh_token: 'r', expires_in: 3600 })],
  [/get_sync_owner/, () => 'io'],
  [/sync_pull_profiles/, () => [{ profile_index: 1 }]],
  [
    /rest\/v1\/addons/,
    () => [
      { url: `${base}/uno/manifest.json`, name: 'Uno', enabled: false },
      { url: `${base}/due/manifest.json`, name: 'Due', enabled: true },
      { url: `${base}/torrent/manifest.json`, name: 'Torrent', enabled: true },
      { url: `${base}/consigli/manifest.json`, name: 'Recommendr', enabled: true },
      { url: `${base}/rotto/manifest.json`, name: 'Rotto', enabled: true },
    ],
  ],
  [/rest\/v1\/plugins/, () => [{ url: `${base}/plugin.json`, name: 'Plugin di prova', enabled: true }]],
  [
    /^\/torrent\/manifest/,
    () => ({ id: 'torrent', name: 'Torrent', types: ['movie'], resources: [{ name: 'stream' }] }),
  ],
  [/^\/uno\/manifest/, () => manifest('uno', 'Uno')],
  [/^\/due\/manifest/, () => manifest('due', 'Due')],
  [
    /^\/consigli\/manifest/,
    () => ({
      id: 'consigli',
      name: 'Recommendr',
      resources: ['catalog'],
      catalogs: [
        { type: 'recommendr', id: 'for-you', name: 'Per te' },
        { type: 'recommendr', id: 'tema', name: 'Serata tranquilla' },
        { type: 'movie', id: 'row-aaa-movies', name: 'Perché hai guardato Coco' },
        { type: 'series', id: 'row-bbb-series', name: 'Perché hai guardato Dark' },
      ],
    }),
  ],
  [
    /^\/consigli\/catalog\/recommendr\//,
    () => ({ metas: [film(5), { id: 'tt6', type: 'series', name: 'Serie 6' }] }),
  ],
  [/^\/consigli\/catalog\/movie/, () => ({ metas: [film(5)] })],
  [/^\/consigli\/catalog\/series/, () => ({ metas: [{ id: 'tt6', type: 'series', name: 'Serie 6' }] })],
  [/^\/uno\/catalog/, () => ({ metas: [film(1), film(2), film(3)] })],
  [/^\/due\/catalog/, () => ({ metas: [film(2), film(4)] })],
  [/^\/3\/discover\/movie/, () => ({ results: [{ id: 1 }, { id: 3 }] })],
  [/^\/3\/discover\/tv/, () => ({ results: [] })],
  [/^\/3\/find\/tt6/, () => ({ tv_results: [{ id: 6 }] })],
  [/^\/3\/find\/tt(\d+)/, (m) => ({ movie_results: [{ id: Number(m[1]) }] })],
  [
    /^\/3\/tv\/6/,
    () => ({ id: 6, name: 'Serie 6', original_language: 'en', external_ids: { imdb_id: 'tt6' } }),
  ],
  [/^\/3\/movie\/(\d+)/, (m) => title(Number(m[1]))],
  [/^\/health/, () => ({ ok: true })],
]

createServer((req, res) => {
  for (const [pattern, answer] of routes) {
    const match = pattern.exec(req.url)
    if (!match) continue
    res.writeHead(200, { 'content-type': 'application/json' })
    return res.end(JSON.stringify(answer(match)))
  }
  res.writeHead(401).end()
}).listen(PORT)
