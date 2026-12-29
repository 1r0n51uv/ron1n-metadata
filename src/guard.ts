import { lookup } from 'node:dns/promises'
import { BlockList } from 'node:net'
import type { FetchJson } from './http.js'

const internal = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 3],
] as const)
  internal.addSubnet(net, bits, 'ipv4')
for (const [net, bits] of [
  ['::', 127],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  internal.addSubnet(net, bits, 'ipv6')

export const isInternal = (address: string): boolean => {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1]
  if (v4) return internal.check(v4, 'ipv4')
  return internal.check(address, address.includes(':') ? 'ipv6' : 'ipv4')
}

/** Rifiuta gli indirizzi della rete di casa e degli altri container. */
export async function assertPublic(url: string): Promise<void> {
  const { protocol, hostname } = new URL(url)
  const refused = new Error('indirizzo non consentito')
  if (protocol !== 'https:' && protocol !== 'http:') throw refused
  const found = await lookup(hostname.replace(/^\[|\]$/g, ''), { all: true }).catch(() => {
    throw new Error('non raggiungibile')
  })
  if (found.some((a) => isInternal(a.address))) throw refused
}

/**
 * Per gli addon scelti dalle altre persone: senza questo controllo, un addon con un indirizzo interno
 * farebbe interrogare al server i servizi del mini PC che non sono esposti.
 */
export const publicOnly =
  (fetchJson: FetchJson): FetchJson =>
  (url, options) =>
    fetchJson(url, { ...options, check: assertPublic })
