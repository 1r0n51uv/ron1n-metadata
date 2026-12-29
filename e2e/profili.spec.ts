import { expect, test } from '@playwright/test'

test('un profilo nuovo ha account, indirizzo e lingue suoi', async ({ page, request }) => {
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Anna' : undefined))
  const section = (name: string) => page.locator('.section > summary', { hasText: name })
  const profile = (name: string) => page.locator('#profiles').getByRole('button', { name, exact: true })
  const address = async () => new URL((await page.locator('.url').textContent()) ?? '').pathname

  await page.goto('/')
  await page.getByRole('button', { name: '+ Nuovo profilo' }).click()
  await expect(profile('Anna')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Serve per leggere gli addon di Anna')).toBeVisible()
  const anna = await address()
  expect(anna).not.toBe('/a/prova/manifest.json')
  expect((await request.get(anna)).status()).toBe(200)

  await page.getByRole('button', { name: 'Collega', exact: true }).click()
  await expect(page.getByText('Anna deve aprire il link')).toBeVisible()
  await expect(page.getByText('Nuvio collegato')).toBeVisible({ timeout: 15_000 })

  await section('Lingue nascoste').click()
  await page.getByRole('button', { name: 'Coreano' }).click()
  await expect(section('Lingue nascoste')).toContainText('13')

  // L'altro profilo non è cambiato, e la scelta resta ricaricando.
  await profile('Io').click()
  await expect(section('Lingue nascoste')).toContainText('12')
  await profile('Anna').click()
  await expect(section('Lingue nascoste')).toContainText('13')
  await page.reload()
  await expect(profile('Anna')).toHaveAttribute('aria-pressed', 'true')

  await section('Account').click()
  await page.getByRole('button', { name: 'Elimina profilo' }).click()
  await expect(profile('Io')).toHaveAttribute('aria-pressed', 'true')
  await expect(profile('Anna')).toHaveCount(0)
  expect((await request.get(anna)).status()).toBe(404)
})
