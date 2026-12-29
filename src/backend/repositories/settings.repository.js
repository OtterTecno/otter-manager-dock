// ESM
import { BaseRepository } from './base.repository.js';

export const RETENTION_DAYS_KEY = 'health_log_retention_days';
const DEFAULT_RETENTION_DAYS = 7;

export class SettingsRepository extends BaseRepository {
  constructor(db) {
    super();
    this.db = db;
    this.#seedDefaults();
  }

  #seedDefaults() {
    const existing = this.db
      .prepare('SELECT key FROM app_settings WHERE key = ?')
      .get(RETENTION_DAYS_KEY);

    if (!existing) {
      this.db
        .prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)')
        .run(RETENTION_DAYS_KEY, String(DEFAULT_RETENTION_DAYS), new Date().toISOString());
    }
  }

  getRetentionDays() {
    const row = this.db
      .prepare('SELECT value FROM app_settings WHERE key = ?')
      .get(RETENTION_DAYS_KEY);
    const parsed = Number(row?.value);
    return Number.isInteger(parsed) && parsed >= 1 ? parsed : DEFAULT_RETENTION_DAYS;
  }

  setRetentionDays(days) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(RETENTION_DAYS_KEY, String(days), now);
    return days;
  }

  get(key, defaultValue = null) {
    const row = this.db.prepare('SELECT value FROM app_settings WHERE key = ?').get(String(key));
    return row ? row.value : defaultValue;
  }

  set(key, value) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(String(key), String(value), now);
    return String(value);
  }
}
