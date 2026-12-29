import { expect, test } from '@playwright/test'

test('dal collegamento a Nuvio alla riga unita, letta dall’addon', async ({ page, request }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Collega' }).click()
  await expect(page.getByText('PROVA7')).toBeVisible()
  await expect(page.getByText('Nuvio collegato')).toBeVisible({ timeout: 15_000 })

  // Il film cinese è nascosto e quello doppio c'è una volta sola.
  const row = page.getByRole('button', { name: /^Di tendenza/ })
  await expect(row).toContainText('3 titoli · Uno, Due', { timeout: 15_000 })
  await expect(page.getByText('Accesso rifiutato: rigenera il suo link')).toBeVisible()

  const manifestUrl = '/a/prova/manifest.json'
  const names = async () => {
    const manifest = await (await request.get(manifestUrl)).json()
    return (manifest.catalogs as { name: string }[]).map((c) => c.name)
  }
  expect(await names()).toEqual(['Di tendenza', 'Cerca', 'Cerca'])
  const { metas } = await (await request.get('/a/prova/catalog/movie/tendenza.json')).json()
  expect((metas as { name: string }[]).map((m) => m.name)).toEqual(['Titolo 2', 'Titolo 1', 'Titolo 4'])

  // Rinominare e accendere una riga cambia il manifest, senza cambiare indirizzo.
  await row.click()
  await page.getByLabel('Nome della riga').fill('Le mie')
  await page.getByLabel('Nome della riga').press('Enter')
  await expect(page.getByRole('button', { name: /^Le mie/ })).toBeVisible()
  await page.getByText('Righe spente (2)').click()
  await page.getByRole('switch', { name: 'Mostra Consigli di Due' }).click()
  await expect(page.getByText('Righe spente (1)')).toBeVisible()
  expect(await names()).toEqual(['Le mie', 'Consigli di Due', 'Cerca', 'Cerca'])

  await page.reload()
  await expect(page.getByRole('button', { name: /^Le mie/ })).toBeVisible()
})
