const LANGUAGES = {
  zh: 'Cinese',
  cn: 'Cantonese',
  hi: 'Hindi',
  ta: 'Tamil',
  te: 'Telugu',
  ml: 'Malayalam',
  kn: 'Kannada',
  bn: 'Bengalese',
  pa: 'Punjabi',
  mr: 'Marathi',
  gu: 'Gujarati',
  ur: 'Urdu',
  ko: 'Coreano',
  ja: 'Giapponese',
  th: 'Thailandese',
  tl: 'Filippino',
  id: 'Indonesiano',
  vi: 'Vietnamita',
  tr: 'Turco',
  ar: 'Arabo',
  fa: 'Persiano',
  ru: 'Russo',
  pl: 'Polacco',
}

const $ = (id) => document.getElementById(id)
let state
let type = 'movie'
/** La riga aperta: `tipo:id`. */
let open
let failure = ''
let timer

/** Un elemento DOM: i testi passano sempre da textContent, perché i nomi li scrivono gli addon. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (key in node && key !== 'list') node[key] = value
    else node.setAttribute(key, value)
  }
  node.append(...children.filter((c) => c !== undefined && c !== false && c !== ''))
  return node
}

const toggle = (label, checked, onchange) =>
  el('input', {
    type: 'checkbox',
    role: 'switch',
    className: 'switch',
    checked,
    'aria-label': label,
    onchange: (e) => onchange(e.target.checked),
  })

async function call(method, path, body) {
  const response = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body && JSON.stringify(body),
  })
  const json = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(json.error ?? `HTTP ${response.status}`)
  return json
}

/** Manda una modifica e ridisegna con lo stato che risponde il server. */
async function change(method, path, body = {}) {
  try {
    const answer = await call(method, path, body)
    failure = ''
    if (answer.rows) state = answer
    else state = await call('GET', '/api/state')
  } catch (error) {
    failure = `Non salvato: ${error.message}`
  }
  render()
  schedule()
}

const saveRows = (rows) =>
  change('PUT', '/api/rows', {
    rows: rows.map(({ type, id, name, on, sources }) => ({ type, id, name, on, sources })),
  })

const sameRow = (a, b) => a.id === b.id && a.type === b.type
const editRow = (row, edit) => saveRows(state.rows.map((r) => (sameRow(r, row) ? { ...r, ...edit } : r)))

/** Scambia la riga con quella accesa prima o dopo dello stesso tipo. */
function moveRow(row, delta) {
  const shown = state.rows.filter((r) => r.type === row.type && r.on)
  const other = shown[shown.findIndex((r) => sameRow(r, row)) + delta]
  if (!other) return
  saveRows(state.rows.map((r) => (sameRow(r, row) ? other : sameRow(r, other) ? row : r)))
}

/** Sposta un catalogo in un'altra riga; quella che resta vuota sparisce. */
function moveSource(from, key, toId) {
  const rows = state.rows.map((r) => {
    if (sameRow(r, from)) return { ...r, sources: r.sources.filter((s) => s.key !== key) }
    if (r.type === from.type && r.id === toId) return { ...r, sources: [...r.sources, { key, on: true }] }
    return r
  })
  open = `${from.type}:${toId}`
  saveRows(rows.filter((r) => r.sources.length > 0))
}

const when = (ms) =>
  new Date(ms).toLocaleString('it-IT', { weekday: 'short', hour: '2-digit', minute: '2-digit' })

function renderStatus() {
  const text = failure
    ? failure
    : state.refreshing
      ? 'Aggiorno le righe…'
      : state.refreshed
        ? `Righe aggiornate ${when(state.refreshed)}`
        : 'Nessuna riga ancora'
  $('status').textContent = text
  $('status').classList.toggle('bad', Boolean(failure))
  $('refresh').disabled = state.refreshing
}

function accountItem() {
  const { nuvio } = state
  if (!nuvio.available) return el('div', { className: 'line bad' }, 'Nuvio non è configurato nel .env')
  if (nuvio.linked) {
    return el(
      'div',
      { className: 'line' },
      el(
        'div',
        { className: 'grow' },
        'Nuvio collegato',
        el(
          'div',
          { className: nuvio.error ? 'sub bad' : 'sub' },
          nuvio.error ?? (nuvio.lastSync ? `Addon letti ${when(nuvio.lastSync)}` : 'Leggo gli addon…'),
        ),
      ),
      el(
        'button',
        {
          type: 'button',
          onclick: () => confirm('Scollegare l’account Nuvio?') && change('POST', '/api/nuvio/logout'),
        },
        'Scollega',
      ),
    )
  }
  if (nuvio.login?.status === 'attesa') {
    return el(
      'div',
      { className: 'body' },
      el('p', { className: 'sub' }, 'Apri Nuvio e conferma questo codice:'),
      el('div', { className: 'code' }, nuvio.login.code),
      el(
        'div',
        { className: 'actions' },
        el(
          'a',
          { className: 'button', href: nuvio.login.url, target: '_blank', rel: 'noopener' },
          'Apri Nuvio',
        ),
      ),
    )
  }
  return el(
    'div',
    { className: 'line' },
    el(
      'div',
      { className: 'grow' },
      'Nuvio non collegato',
      el(
        'div',
        { className: nuvio.error || nuvio.login ? 'sub bad' : 'sub' },
        nuvio.login
          ? `Codice ${nuvio.login.status}: riprova`
          : (nuvio.error ?? 'Serve per leggere i tuoi addon'),
      ),
    ),
    el(
      'button',
      { type: 'button', className: 'main', onclick: () => change('POST', '/api/nuvio/login') },
      'Collega',
    ),
  )
}

function renderAccount() {
  const { linked, error } = state.nuvio
  summary(
    'account',
    error ? 'Da ricollegare' : linked ? 'Collegato' : 'Da collegare',
    !linked || Boolean(error),
  )
  $('account').replaceChildren(
    el('div', { className: 'item' }, accountItem()),
    el(
      'div',
      { className: 'item body' },
      el('p', { className: 'sub' }, 'Indirizzo da aggiungere su Nuvio. Chi lo conosce può usarlo.'),
      el('div', { className: 'url' }, state.manifestUrl),
      el(
        'div',
        { className: 'actions' },
        el(
          'button',
          {
            type: 'button',
            onclick: async (e) => {
              const button = e.target
              try {
                await navigator.clipboard.writeText(state.manifestUrl)
                button.textContent = 'Copiato'
              } catch {
                button.textContent = 'Copia a mano'
              }
            },
          },
          'Copia',
        ),
      ),
      !state.tmdb &&
        el('p', { className: 'bad' }, 'Manca la chiave TMDB: niente testi in italiano né filtro.'),
    ),
  )
}

function sourceItem(row, source) {
  const info = state.sources[source.key]
  const targets = state.rows.filter((r) => r.type === row.type && !sameRow(r, row))
  const select = el(
    'select',
    {
      'aria-label': `Sposta ${info.name} in un’altra riga`,
      onchange: (e) => moveSource(row, source.key, e.target.value),
    },
    el('option', { value: '' }, 'Unisci a un’altra riga…'),
    ...targets.map((r) => el('option', { value: r.id }, r.name)),
  )
  return el(
    'div',
    { className: 'source' },
    el(
      'div',
      { className: 'line' },
      el('div', { className: 'grow' }, info.name, el('div', { className: 'sub' }, info.addon)),
      toggle(`${info.name} di ${info.addon}`, source.on, (on) =>
        editRow(row, { sources: row.sources.map((s) => (s.key === source.key ? { ...s, on } : s)) }),
      ),
    ),
    select,
  )
}

function posters(row) {
  const box = el('div', { className: 'posters' })
  const query = new URLSearchParams({ type: row.type, id: row.id })
  call('GET', `/api/preview?${query}`)
    .then((items) =>
      box.replaceChildren(
        ...items
          .slice(0, 20)
          .filter((i) => i.poster)
          .map((i) =>
            el('img', {
              src: i.poster.replace('/w500/', '/w185/'),
              alt: i.name,
              title: i.name,
              loading: 'lazy',
            }),
          ),
      ),
    )
    .catch((error) => box.replaceChildren(el('p', { className: 'sub bad' }, error.message)))
  return box
}

function rowItem(row, index, total) {
  const key = `${row.type}:${row.id}`
  const sources = row.sources.filter((s) => state.sources[s.key]?.active)
  const names = [...new Set(sources.filter((s) => s.on).map((s) => state.sources[s.key].addon))]
  const isOpen = open === key
  const head = el(
    'div',
    { className: 'line' },
    el(
      'button',
      {
        type: 'button',
        className: 'open',
        'aria-expanded': String(isOpen),
        onclick: () => {
          open = isOpen ? undefined : key
          renderRows()
        },
      },
      row.name,
      el(
        'div',
        { className: 'sub' },
        [row.on && `${row.count} titoli`, names.join(', ')].filter(Boolean).join(' · '),
      ),
      ...row.errors.map((e) => el('div', { className: 'sub bad' }, e)),
    ),
    toggle(`Mostra ${row.name}`, row.on, (on) => editRow(row, { on })),
  )
  if (!isOpen) return el('div', { className: 'item' }, head)
  return el(
    'div',
    { className: 'item' },
    head,
    el(
      'div',
      { className: 'body' },
      posters(row),
      row.on &&
        el(
          'div',
          { className: 'actions' },
          el(
            'button',
            { type: 'button', disabled: index === 0, onclick: () => moveRow(row, -1) },
            'Sposta su',
          ),
          el(
            'button',
            { type: 'button', disabled: index === total - 1, onclick: () => moveRow(row, 1) },
            'Sposta giù',
          ),
        ),
      el(
        'label',
        { className: 'field' },
        'Nome della riga',
        el('input', {
          value: row.name,
          maxLength: 80,
          onchange: (e) => e.target.value.trim() && editRow(row, { name: e.target.value.trim() }),
        }),
      ),
      ...sources.map((s) => sourceItem(row, s)),
    ),
  )
}

function renderRows() {
  const usable = state.rows.filter(
    (r) => r.type === type && r.sources.some((s) => state.sources[s.key]?.active),
  )
  const on = usable.filter((r) => r.on)
  // Le categorie spente si accendono dalla loro sezione.
  const off = usable.filter((r) => !r.on && !r.genre)
  $('rows').replaceChildren(
    ...(on.length > 0
      ? on.map((r, i) => rowItem(r, i, on.length))
      : [el('div', { className: 'line sub' }, 'Nessuna riga accesa')]),
  )
  $('rows-off').replaceChildren(...off.map((r) => rowItem(r, 0, 0)))
  summary('righe', `${state.rows.filter((r) => r.on).length} accese`)
  $('off').hidden = off.length === 0
  $('off').querySelector('summary').textContent = `Righe spente (${off.length})`
  for (const tab of document.querySelectorAll('[data-type]'))
    tab.setAttribute('aria-pressed', String(tab.dataset.type === type))
}

function renderGenres() {
  const genres = state.rows.filter((r) => r.genre)
  $('s-categorie').hidden = genres.length === 0 || !state.addons.find((a) => a.key === 'categorie')?.on
  summary('categorie', `${genres.filter((r) => r.on).length} accese`)
  for (const kind of ['movie', 'series'])
    $(`categorie-${kind}`).replaceChildren(
      ...genres
        .filter((r) => r.type === kind)
        .map((r) =>
          el(
            'button',
            { type: 'button', 'aria-pressed': String(r.on), onclick: () => editRow(r, { on: !r.on }) },
            r.name,
          ),
        ),
    )
}

const problem = (error) =>
  error === 'HTTP 401' || error === 'HTTP 403'
    ? 'Accesso rifiutato: rigenera il suo link'
    : error === 'HTTP 404'
      ? 'Il suo link non esiste più: rigeneralo o toglilo da Nuvio'
      : `Errore: ${error}`

/** Un addon o un plugin. Solo quelli che danno cataloghi o schede si regolano da qui. */
function addonItem(a, isCatalog) {
  const gives = [a.catalogs > 0 && `${a.catalogs} cataloghi`, a.meta && 'schede'].filter(Boolean).join(' e ')
  const about = isCatalog ? gives : a.enabledOnNuvio ? 'Acceso su Nuvio' : 'Spento su Nuvio'
  return el(
    'div',
    { className: 'item line' },
    el(
      'div',
      { className: 'grow' },
      a.name,
      el('div', { className: 'sub' }, about),
      a.error && el('div', { className: 'sub bad' }, problem(a.error)),
    ),
    isCatalog && toggle(`Usa ${a.name}`, a.on, (on) => change('PUT', '/api/addon', { key: a.key, on })),
  )
}

/** Il riassunto accanto al titolo di una sezione, leggibile anche da chiusa. */
function summary(id, text, bad = false) {
  $(`n-${id}`).textContent = text
  $(`n-${id}`).classList.toggle('bad', bad)
}

function renderAddons() {
  const groups = { cataloghi: [], fonti: [], sottotitoli: [], altro: [], plugin: state.plugins }
  for (const a of state.addons) groups[a.kind].push(a)
  for (const [id, items] of Object.entries(groups)) {
    $(`s-${id}`).hidden = items.length === 0
    $(id).replaceChildren(...items.map((a) => addonItem(a, id === 'cataloghi')))
    const errors = items.filter((a) => a.error).length
    const on = items.filter((a) => (id === 'cataloghi' ? a.on : a.enabledOnNuvio)).length
    summary(id, errors ? `${errors} con problemi` : `${on} di ${items.length}`, errors > 0)
  }
}

function renderLanguages() {
  summary('lingue', String(state.hiddenLanguages.length))
  const hidden = new Set(state.hiddenLanguages)
  $('languages').replaceChildren(
    ...Object.entries(LANGUAGES).map(([code, name]) =>
      el(
        'button',
        {
          type: 'button',
          'aria-pressed': String(hidden.has(code)),
          onclick: () => {
            if (!hidden.delete(code)) hidden.add(code)
            change('PUT', '/api/languages', { hidden: [...hidden] })
          },
        },
        name,
      ),
    ),
  )
}

function render() {
  renderStatus()
  renderAccount()
  renderRows()
  renderGenres()
  renderAddons()
  renderLanguages()
}

$('refresh').addEventListener('click', () => change('POST', '/api/refresh'))
for (const tab of document.querySelectorAll('[data-type]'))
  tab.addEventListener('click', () => {
    type = tab.dataset.type
    open = undefined
    renderRows()
  })

/** Controlla più spesso mentre sta succedendo qualcosa. */
function schedule() {
  clearTimeout(timer)
  timer = setTimeout(poll, state?.refreshing || state?.nuvio.login?.status === 'attesa' ? 2_000 : 15_000)
}

async function poll() {
  let next
  try {
    next = await call('GET', '/api/state')
  } catch (error) {
    $('status').textContent = `Il server non risponde: ${error.message}`
    $('status').classList.add('bad')
    schedule()
    return
  }
  try {
    failure = ''
    // Ridisegnare mentre si scrive o si sceglie farebbe perdere il campo.
    const busy = ['INPUT', 'SELECT'].includes(document.activeElement?.tagName) || open !== undefined
    const changed = JSON.stringify(next) !== JSON.stringify(state)
    const first = !state
    if (first || !busy) state = next
    else Object.assign(state, { nuvio: next.nuvio, refreshing: next.refreshing, refreshed: next.refreshed })
    // Tutto chiuso, tranne quello che serve per cominciare.
    if (first && !next.nuvio.linked) $('s-account').open = true
    if (first || (changed && !busy)) render()
    else {
      renderStatus()
      if (changed) renderAccount()
    }
  } catch (error) {
    $('status').textContent = `Errore nella pagina, prova a ricaricarla: ${error.message}`
    $('status').classList.add('bad')
  }
  schedule()
}
poll()
