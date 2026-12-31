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

export const groupKey = (addon: Addon, catalog: SourceCatalog) =>
  catalog.group && `${addon.key}|${catalog.group}`

/** Il nome di una riga, come lo accetta anche la paginetta. */
export const rowName = (name: string) => name.trim().slice(0, 80)

/** Aggiorna gruppo e nome delle righe che ci sono già, seguendo il manifest. */
function follow(row: Row, live: Map<string, { addon: Addon; catalog: SourceCatalog }>, on: Groups): Row {
  // Una riga con altri cataloghi uniti a mano è di chi l'ha fatta: non segue più il gruppo.
  const found = row.sources.length === 1 ? live.get(row.sources[0]!.key) : undefined
  const alone = row.sources.length === 1
  const { group: was, given, ...rest } = row
  if (!found) return alone ? row : rest
  const group = groupKey(found.addon, found.catalog)
  // Uscita dal gruppo perché è arrivata la versione di soli film o sole serie: resterebbe doppia.
  if (!group) return was ? { ...rest, on: false } : rest
  const name = rowName(found.catalog.name)
  return {
    ...rest,
    on: row.on || (was !== group && on[group] === true),
    name: row.name === given ? name : row.name,
    group,
    given: name,
  }
}

/** Mette una riga nuova dopo l'ultima del suo gruppo, o in fondo se è la prima. */
function insert(rows: Row[], row: Row): void {
  const last = row.group ? rows.findLastIndex((r) => r.group === row.group) : -1
  rows.splice(last < 0 ? rows.length : last + 1, 0, row)
}

/** I gruppi accesi o spenti con il loro interruttore. */
export type Groups = Record<string, boolean>

/**
 * Aggiunge alle righe i cataloghi mai visti e lascia com'erano le scelte già fatte. I cataloghi
 * sconosciuti diventano righe spente: un addon con cento cataloghi non deve riempire la Home. Quelli di un
 * gruppo seguono il suo interruttore, e spariscono quando l'addon li toglie.
 */
export function reconcile(rows: Row[], addons: Addon[], groups: Groups = {}): Row[] {
  const live = new Map(
    addons.flatMap((addon) =>
      (addon.manifest?.catalogs ?? []).map((catalog) => [sourceKey(addon, catalog), { addon, catalog }]),
    ),
  )
  const next = rows.map((r) => follow({ ...r, sources: [...r.sources] }, live, groups))
  const known = new Set(next.flatMap((r) => r.sources.map((s) => s.key)))
  const fresh: Row[] = []
  for (const [key, { addon, catalog }] of live) {
    if (known.has(key)) continue
    known.add(key)
    const group = groupKey(addon, catalog)
    const topic = catalog.row || group ? undefined : topicOf(catalog)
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
        on: group ? groups[group] === true : (catalog.row?.on ?? topic?.on ?? false),
        sources: [{ key, on: true }],
        ...(group && { name: rowName(catalog.name), group, given: rowName(catalog.name) }),
      })
  }
  const rank = (r: Row) => ORDER.get(r.id) ?? ORDER.size
  const typeRank = (type: MediaType) => (type === 'movie' ? 0 : 1)
  fresh.sort((a, b) => rank(a) - rank(b) || typeRank(a.type) - typeRank(b.type))
  for (const row of fresh) insert(next, row)
  // Un elenco vuoto è un guasto dell'addon, non un elenco da seguire: si perderebbero le scelte.
  const reading = new Set(addons.filter((a) => a.manifest?.catalogs.length).map((a) => a.key))
  const gone = (r: Row) =>
    r.group !== undefined &&
    reading.has(r.group.slice(0, r.group.lastIndexOf('|'))) &&
    !r.sources.some((s) => live.has(s.key))
  return next.filter((r) => !gone(r))
}

/** Accende o spegne tutte le righe di un gruppo, e le mette vicine. */
export function switchGroup(rows: Row[], group: string, on: boolean): Row[] {
  const mine = rows.filter((r) => r.group === group)
  const at = rows.findIndex((r) => r.group === group && (r.on || !mine.some((m) => m.on)))
  const before = rows.slice(0, Math.max(at, 0)).filter((r) => r.group !== group)
  const after = rows.slice(Math.max(at, 0)).filter((r) => r.group !== group)
  return [...before, ...mine.map((r) => ({ ...r, on })), ...after]
}
