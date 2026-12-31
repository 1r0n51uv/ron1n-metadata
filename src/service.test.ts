import { afterEach, describe, expect, it, vi } from 'vitest'
import { readConfig } from './config.js'
import { obj, objs } from './http.js'
import { Service } from './service.js'

/** Due account Nuvio: il token dice di chi è la richiesta. */
const setup = () =>
  new Service(
    readConfig({
      DATA_DIR: ':memory:',
      PUBLIC_URL: 'https://metadata.it',
      TMDB_API_KEY: 'k',
      TMDB_API_URL: 'https://tmdb.it',
      NUVIO_SUPABASE_URL: 'https://nuvio.it',
      NUVIO_SUPABASE_ANON_KEY: 'k',
    }),
    async (url, options) => {
      const { hostname, pathname } = new URL(url)
      const who = options?.headers?.authorization?.replace('Bearer ', '') ?? ''
      if (pathname.endsWith('get_sync_owner')) return who
      if (pathname.endsWith('/addons')) return [{ url: `https://addon-${who}.it/manifest.json`, name: who }]
      if (hostname === 'nuvio.it') return []
      if (hostname.startsWith('addon-')) {
        const name = hostname.slice(6, -3)
        if (pathname === '/manifest.json')
          return {
            id: 'stesso-addon',
            name,
            types: ['movie'],
            resources: ['catalog', 'meta'],
            catalogs: [{ type: 'movie', id: 'top', name: 'Popular' }],
          }
        if (pathname.startsWith('/meta/'))
          return { meta: { name, poster: `https://${name}.it/p.jpg?chiave=${name}` } }
        return { metas: [{ id: 'tmdb:1', name }] }
      }
      if (pathname === '/movie/1') return { id: 1, title: 'Film', original_language: 'ko' }
      return { results: [] }
    },
  )

const link = (service: Service, id: string, who: string) => {
  const session = { access: who, refresh: 'r', expiresAt: Date.now() + 3_600_000 }
  // La sessione si scrive come farebbe il collegamento col codice.
  const store = Reflect.get(service, 'store') as {
    scope(id: string): typeof store
    set(k: string, v: unknown): void
  }
  ;(id === 'io' ? store : store.scope(id)).set('nuvio.session', session)
}

describe('profili', () => {
  it('tengono separati addon, righe, lingue e immagini', async () => {
    const service = setup()
    const anna = service.create('Anna')!
    link(service, 'io', 'io')
    link(service, anna.id, 'anna')
    await service.refresh()

    // Stesso addon e stesso catalogo, ma ognuno il suo.
    const image = async (p: typeof anna) => (await p.meta('movie', 'tmdb:1', 'scheda'))?.poster
    expect(await image(service.owner)).toContain('chiave=io')
    expect(await image(anna)).toContain('chiave=anna')

    anna.hiddenLanguages = ['ko']
    anna.setRows(anna.rows().map((r) => ({ ...r, name: 'Di Anna' })))
    expect(await anna.rowItems('movie', 'popolari')).toHaveLength(0)
    expect(await service.owner.rowItems('movie', 'popolari')).toHaveLength(1)
    expect(service.owner.rows()[0]?.name).toBe('Popolari')
    await service.stop()
  })

  it('un indirizzo cambiato o di un profilo eliminato non vale più', async () => {
    const service = setup()
    const anna = service.create('Anna')!
    link(service, anna.id, 'anna')
    const [first, owner] = [anna.secret, service.owner.secret]
    expect(service.bySecret(first)).toBe(anna)
    expect(service.bySecret(owner)).toBe(service.owner)
    anna.renewSecret()
    expect(service.bySecret(first)).toBeUndefined()

    const last = anna.secret
    expect(await service.remove(anna.id)).toBe(true)
    expect(service.bySecret(last)).toBeUndefined()
    expect(anna.nuvio.linked).toBe(false)
    expect(service.owner.secret).toBe(owner)
    expect(await service.remove('io')).toBe(false)
    expect(objs(service.state(service.owner).profiles).map((p) => obj(p).name)).toEqual(['Io'])
    await service.stop()
  })
})

describe('senza rete', () => {
  afterEach(() => void vi.useRealTimers())

  it('riprova dopo un minuto e smette quando la rete torna', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let online = false
    let asked = 0
    const service = new Service(
      readConfig({ DATA_DIR: ':memory:', ADDONS: 'https://a.it/manifest.json' }),
      async (url) => {
        if (!url.endsWith('/manifest.json')) return { metas: [{ id: 'tt1', name: 'Uno' }] }
        asked++
        if (!online) throw new Error('non raggiungibile')
        return { id: 'a', name: 'A', catalogs: [{ type: 'movie', id: 'top', name: 'Popular' }] }
      },
    )
    await service.refresh()
    expect(service.state(service.owner).refreshed).toBeUndefined()
    await vi.advanceTimersByTimeAsync(59_000)
    expect(asked).toBe(1)

    online = true
    await vi.advanceTimersByTimeAsync(2_000)
    expect(asked).toBe(2)
    expect(await service.owner.rowItems('movie', 'popolari')).toHaveLength(1)
    expect(service.state(service.owner).refreshed).toBeTypeOf('number')

    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(asked).toBe(2)
    await service.stop()
  })
})

describe('gruppi', () => {
  it('un catalogo nuovo compare alla lettura degli addon, già con i suoi titoli', async () => {
    let titles = ['Coco']
    let asked: string[] = []
    const service = new Service(
      readConfig({ DATA_DIR: ':memory:', ADDONS: 'https://r.it/manifest.json' }),
      async (url) => {
        if (!url.endsWith('/manifest.json')) {
          asked.push(url)
          return { metas: [{ id: 'tt1', name: 'Uno' }] }
        }
        const catalogs = titles.map((t) => ({ type: 'movie', id: t, name: `Perché hai guardato ${t}` }))
        return { id: 'r', name: 'R', catalogs }
      },
    )
    const shown = () => objs(service.owner.manifest().catalogs).map((c) => c.name)
    await service.refresh()
    expect(shown()).toEqual(['Cerca', 'Cerca'])
    expect(service.owner.setGroup('r|altro', true)).toBe(false)
    expect(service.owner.setGroup('r|guardati', true)).toBe(true)
    await service.refresh()
    expect(shown()).toContain('Perché hai guardato Coco')

    titles = ['Coco', 'Dark']
    asked = []
    await service.owner.sync()
    expect(shown().slice(0, 2)).toEqual(['Perché hai guardato Coco', 'Perché hai guardato Dark'])
    expect(asked).toEqual(['https://r.it/catalog/movie/Dark.json'])
    await service.stop()
  })
})
