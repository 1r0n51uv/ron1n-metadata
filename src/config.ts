export interface Config {
  port: number
  dataDir: string
  publicUrl: string
  addonSecret: string
  tmdbKey: string
  tmdbUrl: string
  nuvioUrl: string
  nuvioKey: string
  nuvioProfile: number
  /** Addon aggiunti a mano, oltre a quelli di Nuvio: `ADDONS`, separati da spazi. */
  extraAddons: string[]
}

export function readConfig(env: NodeJS.ProcessEnv): Config {
  const text = (name: string, fallback = '') => env[name]?.trim() || fallback
  return {
    port: Number(text('PORT', '8080')),
    dataDir: text('DATA_DIR', 'data'),
    publicUrl: text('PUBLIC_URL').replace(/\/+$/, ''),
    addonSecret: text('ADDON_SECRET'),
    tmdbKey: text('TMDB_API_KEY'),
    tmdbUrl: text('TMDB_API_URL', 'https://api.themoviedb.org/3').replace(/\/+$/, ''),
    nuvioUrl: text('NUVIO_SUPABASE_URL').replace(/\/+$/, ''),
    nuvioKey: text('NUVIO_SUPABASE_ANON_KEY'),
    nuvioProfile: Number(text('NUVIO_PROFILE', '1')),
    extraAddons: text('ADDONS').split(/\s+/).filter(Boolean),
  }
}
