import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export interface Cached<T> {
  value: T
  at: number
}

/** Un solo file SQLite: `settings` sono le scelte, `cache` si può sempre ricostruire. */
export class Store {
  private readonly db: DatabaseSync
  /** Davanti a ogni chiave: separa i dati di un profilo da quelli in comune. */
  private prefix = ''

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

  /** Lo stesso file, visto da un profilo. */
  scope(id: string): Store {
    const scoped = Object.create(this) as Store
    scoped.prefix = `profilo/${id}/`
    return scoped
  }

  deleteScope(id: string): void {
    const start = `profilo/${id}/`
    for (const table of ['settings', 'cache'])
      this.db.prepare(`DELETE FROM ${table} WHERE substr(key, 1, ?) = ?`).run(start.length, start)
  }

  get<T>(key: string): T | undefined {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(this.prefix + key)
    return row ? (JSON.parse(row.value as string) as T) : undefined
  }

  set(key: string, value: unknown): void {
    this.db
      .prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
      .run(this.prefix + key, JSON.stringify(value))
  }

  delete(key: string): void {
    this.db.prepare('DELETE FROM settings WHERE key = ?').run(this.prefix + key)
  }

  cached<T>(key: string): Cached<T> | undefined {
    const row = this.db.prepare('SELECT value, at FROM cache WHERE key = ?').get(this.prefix + key)
    return row ? { value: JSON.parse(row.value as string) as T, at: row.at as number } : undefined
  }

  cache(key: string, value: unknown, at = Date.now()): void {
    this.db
      .prepare(
        'INSERT INTO cache VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, at = excluded.at',
      )
      .run(this.prefix + key, JSON.stringify(value), at)
  }

  /** Toglie dalla cache quello che non si aggiorna da più di `maxAgeMs`. */
  prune(maxAgeMs: number, now = Date.now()): void {
    this.db.prepare('DELETE FROM cache WHERE at < ?').run(now - maxAgeMs)
  }

  close(): void {
    this.db.close()
  }
}
