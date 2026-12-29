import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export interface Cached<T> {
  value: T
  at: number
}

/** Un solo file SQLite: `settings` sono le scelte dell'utente, `cache` si può sempre ricostruire. */
export class Store {
  private readonly db: DatabaseSync

  constructor(dataDir: string) {
    if (dataDir !== ':memory:') mkdirSync(dataDir, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(dataDir === ':memory:' ? dataDir : join(dataDir, 'metadata.db'))
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, at INTEGER NOT NULL);
    `)
  }

  get<T>(key: string): T | undefined {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
    return row ? (JSON.parse(row.value as string) as T) : undefined
  }

  set(key: string, value: unknown): void {
    this.db
      .prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value))
  }

  delete(key: string): void {
    this.db.prepare('DELETE FROM settings WHERE key = ?').run(key)
  }

  cached<T>(key: string): Cached<T> | undefined {
    const row = this.db.prepare('SELECT value, at FROM cache WHERE key = ?').get(key)
    return row ? { value: JSON.parse(row.value as string) as T, at: row.at as number } : undefined
  }

  cache(key: string, value: unknown, at = Date.now()): void {
    this.db
      .prepare(
        'INSERT INTO cache VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, at = excluded.at',
      )
      .run(key, JSON.stringify(value), at)
  }

  /** Toglie dalla cache quello che non si aggiorna da più di `maxAgeMs`. */
  prune(maxAgeMs: number, now = Date.now()): void {
    this.db.prepare('DELETE FROM cache WHERE at < ?').run(now - maxAgeMs)
  }

  close(): void {
    this.db.close()
  }
}
