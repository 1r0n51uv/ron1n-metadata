import { expect, test } from '@playwright/test'

test('dal collegamento a Nuvio alla riga unita, letta dall’addon', async ({ page, request }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Collega' }).click()
  await expect(page.getByText('PROVA7')).toBeVisible()
  await expect(page.getByText('Nuvio collegato')).toBeVisible({ timeout: 15_000 })

  // Le sezioni partono chiuse e gli addon si dividono da soli.
  const section = (name: string) => page.locator('.section > summary', { hasText: name })
  await section('Righe').click()

  // Il film cinese è nascosto e quello doppio c'è una volta sola.
  const row = page.getByRole('button', { name: /^Di tendenza/ })
  await expect(row).toContainText('3 titoli · Uno, Due', { timeout: 15_000 })
  await expect(page.getByText('Accesso rifiutato: rigenera il suo link')).toBeHidden()
  await section('Da controllare').click()
  await expect(page.getByText('Accesso rifiutato: rigenera il suo link')).toBeVisible()
  await expect(section('Cataloghi')).toContainText('4 di 4')
  await section('Torrent e fonti video').click()
  await expect(page.locator('#fonti')).toContainText('Acceso su Nuvio')
  await section('Plugin').click()
  await expect(page.locator('#plugin')).toContainText('Plugin di prova')

  const manifestUrl = '/a/prova/manifest.json'
  const names = async () => {
    const manifest = await (await request.get(manifestUrl)).json()
    return (manifest.catalogs as { name: string }[]).map((c) => c.name)
  }
  // Oltre alle righe degli addon ci sono le categorie principali, e solo quelle.
  const rows = await names()
  expect(rows[0]).toBe('Di tendenza')
  expect(rows).toContain('Horror')
  // Recommendr: «Per te» parte accesa, divisa in film e serie; le altre spente.
  expect(rows.filter((name) => name === 'Per te')).toHaveLength(2)
  expect(rows).not.toContain('Serata tranquilla')
  for (const [type, title] of [
    ['movie', 'Titolo 5'],
    ['series', 'Serie 6'],
  ]) {
    const url = `/a/prova/catalog/${type}/consigli-for-you.json`
    const { metas } = await (await request.get(url)).json()
    expect((metas as { name: string }[]).map((m) => m.name)).toEqual([title])
  }
  expect(rows).not.toContain('Western')
  await section('Categorie').click()
  await page.locator('#categorie-movie').getByRole('button', { name: 'Western' }).click()
  await expect(section('Categorie')).toContainText('13 accese')
  expect(await names()).toContain('Western')
  const { metas } = await (await request.get('/a/prova/catalog/movie/tendenza.json')).json()
  expect((metas as { name: string }[]).map((m) => m.name)).toEqual(['Titolo 2', 'Titolo 1', 'Titolo 4'])

  // Rinominare e accendere una riga cambia il manifest, senza cambiare indirizzo.
  await row.click()
  await page.getByLabel('Nome della riga').fill('Le mie')
  await page.getByLabel('Nome della riga').press('Enter')
  await expect(page.getByRole('button', { name: /^Le mie/ })).toBeVisible()
  await page.getByText('Righe spente (4)').click()
  await page.getByRole('switch', { name: 'Mostra Consigli di Due' }).click()
  await expect(page.getByText('Righe spente (3)')).toBeVisible()
  const after = await names()
  expect(after[0]).toBe('Le mie')
  expect(after).toContain('Consigli di Due')

  // Un gruppo si accende con un tocco solo, film e serie insieme.
  expect(after.some((name) => name.startsWith('Perché hai guardato'))).toBe(false)
  await page.getByRole('switch', { name: 'Mostra il gruppo Perché hai guardato' }).click()
  const group = page.locator('#rows').getByRole('button', { name: /^Perché hai guardato/ })
  await expect(group).toContainText('1 di 1 righe di film · Recommendr')
  expect((await names()).filter((name) => name.startsWith('Perché hai guardato'))).toEqual([
    'Perché hai guardato Coco',
    'Perché hai guardato Dark',
  ])
  // Aperto, mostra le sue righe; si sposta tutto insieme.
  await group.click()
  await expect(page.getByRole('button', { name: /^Perché hai guardato Coco/ })).toBeVisible()
  const place = async () => (await names()).indexOf('Perché hai guardato Coco')
  const before = await place()
  await page.getByRole('button', { name: 'Sposta su il gruppo' }).click()
  await expect.poll(place).toBeLessThan(before)

  await page.reload()
  await expect(page.locator('details[open]')).toHaveCount(0)
  await section('Righe').click()
  await expect(page.getByRole('button', { name: /^Le mie/ })).toBeVisible()
})
