// ESM
import { BaseRepository } from './base.repository.js';

export const HOST_HEALTH_JOB_ID = 'job-host-health-check';

export class JobRepository extends BaseRepository {
  constructor(db) {
    super();
    this.db = db;
    this.#seedDefaultJobs();
  }

  #seedDefaultJobs() {
    const existing = this.db
      .prepare('SELECT id FROM scheduled_jobs WHERE id = ?')
      .get(HOST_HEALTH_JOB_ID);

    if (existing) return;

    this.db
      .prepare(
        `INSERT INTO scheduled_jobs (id, name, description, enabled, interval_seconds, last_run_at, last_status, last_message, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, 'idle', NULL, ?)`
      )
      .run(
        HOST_HEALTH_JOB_ID,
        'Verificación de conexión de Hosts',
        'Comprueba periódicamente si cada host Docker registrado responde y actualiza su estado.',
        0,
        30,
        new Date().toISOString()
      );
  }

  #mapRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      enabled: Boolean(row.enabled),
      intervalSeconds: Number(row.interval_seconds),
      lastRunAt: row.last_run_at,
      lastStatus: row.last_status,
      lastMessage: row.last_message,
      updatedAt: row.updated_at
    };
  }

  async findAll() {
    const rows = this.db
      .prepare('SELECT * FROM scheduled_jobs ORDER BY id ASC')
      .all();
    return rows.map((r) => this.#mapRow(r));
  }

  async findById(id) {
    const row = this.db
      .prepare('SELECT * FROM scheduled_jobs WHERE id = ?')
      .get(id);
    return this.#mapRow(row);
  }

  async updateConfig(id, { enabled, intervalSeconds }) {
    const existing = await this.findById(id);
    if (!existing) return null;

    const nextEnabled = typeof enabled === 'boolean' ? (enabled ? 1 : 0) : existing.enabled ? 1 : 0;
    const nextInterval =
      typeof intervalSeconds === 'number' ? intervalSeconds : existing.intervalSeconds;

    this.db
      .prepare(
        `UPDATE scheduled_jobs
         SET enabled = ?, interval_seconds = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(nextEnabled, nextInterval, new Date().toISOString(), id);

    return this.findById(id);
  }

  async recordRun(id, { status, message }) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE scheduled_jobs
         SET last_run_at = ?, last_status = ?, last_message = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(now, status, message, now, id);

    return this.findById(id);
  }
}
