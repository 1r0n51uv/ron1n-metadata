import { rmSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

const DATA_DIR = 'test-results/data'
// La configurazione si rilegge anche nei processi delle prove: lì il server sta già usando la cartella.
if (!process.env.TEST_WORKER_INDEX) rmSync(DATA_DIR, { recursive: true, force: true })

export default defineConfig({
  testDir: './e2e',
  // Le prove usano lo stesso server, una dopo l'altra.
  workers: 1,
  // Fuori dalla cartella dei dati, che Playwright svuota all'avvio.
  outputDir: 'test-results/output',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure' },
  projects: [{ name: 'telefono', use: { ...devices['Pixel 7'] } }],
  webServer: [
    { command: 'node e2e/upstream.mjs', url: 'http://localhost:4174/health' },
    {
      command: 'node dist/index.js',
      url: 'http://localhost:4173/health',
      env: {
        PORT: '4173',
        DATA_DIR,
        ADDON_SECRET: 'prova',
        PUBLIC_URL: 'http://localhost:4173',
        TMDB_API_KEY: 'prova',
        TMDB_API_URL: 'http://localhost:4174/3',
        NUVIO_SUPABASE_URL: 'http://localhost:4174',
        NUVIO_SUPABASE_ANON_KEY: 'prova',
      },
    },
  ],
})
