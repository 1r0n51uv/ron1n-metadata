import { describe, expect, it, vi } from 'vitest'
import { type FetchJson, HttpError } from './http.js'
import { Nuvio } from './nuvio.js'
import { Store } from './store.js'

const options = { url: 'https://n.it', key: 'k', profile: 1, pollMs: 1 }
const session = (n: number, expires_in = 3600) => ({
  access_token: `a${n}`,
  refresh_token: `r${n}`,
  expires_in,
})

describe('Nuvio', () => {
  it('collega l’account col codice e legge gli addon spenti', async () => {
    let polls = 0
    const fetchJson: FetchJson = async (url) => {
      if (url.includes('start_device')) return [{ device_code: 'lungo', user_code: 'ABCD' }]
      if (url.includes('poll_tv')) return [{ status: ++polls > 1 ? 'approved' : 'pending' }]
      if (url.includes('exchange')) return session(1)
      if (url.includes('get_sync_owner')) return 'io'
      if (url.includes('sync_pull_profiles')) return [{ profile_index: 1 }]
      return [{ url: 'https://a.it/manifest.json', name: 'A', enabled: false }]
    }
    const nuvio = new Nuvio(fetchJson, new Store(':memory:'), options)
    const linked = vi.fn()
    expect((await nuvio.startLogin(linked)).code).toBe('ABCD')
    await vi.waitFor(() => expect(linked).toHaveBeenCalled())
    expect(await nuvio.addons()).toEqual([{ url: 'https://a.it/manifest.json', name: 'A', enabled: false }])
  })

  it('rinnova la sessione una volta sola e la scollega se è rifiutata', async () => {
    const store = new Store(':memory:')
    store.set('nuvio.session', { access: 'a0', refresh: 'r0', expiresAt: 0 })
    let renewals = 0
    let refused = false
    const nuvio = new Nuvio(
      async (url) => {
        if (!url.includes('/auth/')) return url.includes('owner') ? 'io' : []
        renewals++
        if (refused) throw new HttpError(400)
        return session(renewals, 1)
      },
      store,
      options,
    )
    await Promise.all([nuvio.addons(), nuvio.addons()])
    expect(renewals).toBe(1)
    refused = true
    await expect(nuvio.addons()).rejects.toThrow('ricollega')
    expect(nuvio.linked).toBe(false)
  })
})
