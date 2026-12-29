import { readConfig } from './config.js'
import { fetchJson } from './http.js'
import { createApp } from './server.js'
import { Service } from './service.js'

const config = readConfig(process.env)
const service = new Service(config, fetchJson)
const server = createApp(service)

server.listen(config.port, () => {
  console.warn(`ron1n-metadata sulla porta ${config.port}`)
  if (!config.tmdbKey) console.warn('manca TMDB_API_KEY: righe e schede restano quelle degli addon')
  service.start()
})

const stop = () => {
  server.close()
  server.closeAllConnections()
  // Un aggiornamento in corso può durare minuti: SQLite regge la chiusura a metà.
  process.exit(0)
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
