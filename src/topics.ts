import type { Addon, MediaType, Row, SourceCatalog } from './types.js'

interface Topic {
  id: string
  name: string
  test: RegExp
  /** Accesa quando compare per la prima volta. */
  on: boolean
}

const SERVICES: [id: string, name: string, test: string, topOn: boolean][] = [
  ['netflix', 'Netflix', 'netflix', true],
  ['prime', 'Prime Video', 'prime ?video|amazon', true],
  ['disney', 'Disney+', 'disney', true],
  ['now', 'NOW / Sky', '\\bnow ?/|\\bsky\\b|now ?tv', true],
  ['appletv', 'Apple TV+', 'apple', true],
  ['hbo', 'HBO Max', '\\bhbo\\b|\\bmax top', true],
  ['paramount', 'Paramount+', 'paramount', true],
  ['raiplay', 'RaiPlay', '\\brai ?play', true],
  ['crunchyroll', 'Crunchyroll', 'crunchyroll', false],
  ['discovery', 'Discovery+', 'discovery', false],
]

const SERVICE_TOP: Topic[] = SERVICES.map(([id, name, test, on]) => ({
  id: `${id}-top`,
  name: `Top 10 ${name}`,
  test: new RegExp(`(?=.*(${test}))(?=.*top ?\\d+)`, 'i'),
  on,
}))
const SERVICE: Topic[] = SERVICES.map(([id, name, test, on]) => ({
  id,
  name,
  test: new RegExp(test, 'i'),
  on,
}))
const FIRST: Topic[] = [
  { id: 'top-italia', name: 'Top 10 in Italia', test: /top ?x|top ?10 (in )?ital/i, on: true },
  { id: 'anime', name: 'Anime', test: /anime/i, on: true },
  { id: 'tendenza', name: 'Di tendenza', test: /trending|tendenza/i, on: true },
  { id: 'popolari', name: 'Popolari', test: /popular|popolar/i, on: true },
  { id: 'cinema', name: 'Al cinema', test: /in theat|now playing|al cinema/i, on: true },
]
const OTHERS: Topic[] = [
  { id: 'arrivo', name: 'In arrivo', test: /upcoming|coming soon|in arrivo/i, on: false },
  { id: 'novita', name: 'Novità', test: /\bnew\b|latest|novità|ultime|recent/i, on: true },
  {
    id: 'migliori',
    name: 'I più votati',
    test: /acclaimed|top.?rated|featured|in evidenza|più votati/i,
    on: true,
  },
  { id: 'onda', name: 'In onda', test: /airing|on (the )?air|in onda/i, on: false },
  { id: 'documentari', name: 'Documentari', test: /documentar/i, on: true },
  { id: 'famiglia', name: 'Per la famiglia', test: /family|famiglia|kids|bambini/i, on: true },
]

/** Vince il primo che corrisponde: «Netflix popolari» è una riga di Netflix. */
const MATCH = [...SERVICE_TOP, ...SERVICE, ...FIRST, ...OTHERS]
/** L'ordine delle righe la prima volta. */
const ORDER = new Map([...FIRST, ...SERVICE_TOP, ...OTHERS, ...SERVICE].map((t, i) => [t.id, i]))

/** Le classifiche di altri paesi e i cataloghi da filtrare per genere, anno o lingua restano a parte. */
const APART =
  /united states|\busa?\b|united kingdom|\buk\b|spain|france|germany|brazil|mexico|india|\bby (genre|year|language)\b|per (genere|anno|lingua)|international|world/i

export function topicOf(catalog: SourceCatalog): Topic | undefined {
  const text = `${catalog.name} ${catalog.id.replace(/[-_.]/g, ' ')}`
  return APART.test(text) ? undefined : MATCH.find((t) => t.test.test(text))
}

/** Un catalogo resta lo stesso anche se l'addon viene riconfigurato e il suo indirizzo cambia. */
export const sourceKey = (addon: Addon, catalog: SourceCatalog) =>
  `${addon.key}|${catalog.type}|${catalog.id}`

const slug = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[^\w]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()

/**
 * Aggiunge alle righe i cataloghi mai visti e lascia com'erano le scelte già fatte. I cataloghi
 * sconosciuti diventano righe spente: un addon con cento cataloghi non deve riempire la Home.
 */
export function reconcile(rows: Row[], addons: Addon[]): Row[] {
  const next = rows.map((r) => ({ ...r, sources: [...r.sources] }))
  const known = new Set(next.flatMap((r) => r.sources.map((s) => s.key)))
  const fresh: Row[] = []
  for (const addon of addons) {
    for (const catalog of addon.manifest?.catalogs ?? []) {
      const key = sourceKey(addon, catalog)
      if (known.has(key)) continue
      known.add(key)
      const topic = catalog.row ? undefined : topicOf(catalog)
      // Le categorie hanno già un id loro; quello di un altro addon può coincidere con una riga che c'è.
      const own = catalog.row && !catalog.mixedType
      const id = own ? catalog.id : (topic?.id ?? slug(`${addon.key}-${catalog.id}`))
      const same = (r: Row) => r.id === id && r.type === catalog.type
      const row = next.find(same) ?? fresh.find(same)
      if (row) row.sources.push({ key, on: true })
      else
        fresh.push({
          type: catalog.type,
          id,
          name: topic?.name ?? catalog.name,
          on: catalog.row?.on ?? topic?.on ?? false,
          sources: [{ key, on: true }],
        })
    }
  }
  const rank = (r: Row) => ORDER.get(r.id) ?? ORDER.size
  const typeRank = (type: MediaType) => (type === 'movie' ? 0 : 1)
  fresh.sort((a, b) => rank(a) - rank(b) || typeRank(a.type) - typeRank(b.type))
  return [...next, ...fresh]
}
