import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, it } from 'vitest'
import { assertPublic, isInternal } from './guard.js'
import { fetchJson } from './http.js'

it('riconosce gli indirizzi interni', () => {
  for (const a of [
    '127.0.0.1',
    '172.18.0.4',
    '192.168.224.1',
    '100.103.1.1',
    '::1',
    'fd00::1',
    '::ffff:10.0.0.1',
  ])
    expect(isInternal(a), a).toBe(true)
  for (const a of ['1.1.1.1', '172.32.0.1', '2606:4700::1111']) expect(isInternal(a), a).toBe(false)
})

it('rifiuta nomi e protocolli che portano in casa', async () => {
  for (const url of ['http://localhost:8080/x', 'http://[::1]/', 'http://2130706433/', 'file:///etc/passwd'])
    await expect(assertPublic(url), url).rejects.toThrow('non consentito')
  await expect(assertPublic('https://1.1.1.1/manifest.json')).resolves.toBeUndefined()
})

it('ricontrolla l’indirizzo dopo un reindirizzamento', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/interno') res.end('{"segreto":1}')
    else res.writeHead(302, { location: '/interno' }).end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const check = async (url: string) => {
    if (url.endsWith('/interno')) throw new Error('indirizzo non consentito')
  }
  await expect(fetchJson(`${base}/pubblico`, { check })).rejects.toThrow('non consentito')
  expect(await fetchJson(`${base}/pubblico`)).toEqual({ segreto: 1 })
  server.close()
})
