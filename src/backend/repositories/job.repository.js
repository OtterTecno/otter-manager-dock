// ESM
import { BaseRepository } from './base.repository.js';

export const HOST_HEALTH_JOB_ID = 'job-host-health-check';
export const LOG_ROTATION_JOB_ID = 'job-log-rotation-compress';
export const CONTAINER_STATS_JOB_ID = 'job-container-stats-monitor';
export const CONTAINER_STATS_STREAM_JOB_ID = 'job-container-stats-stream';
export const CONTAINER_NATIVE_LOGS_JOB_ID = 'job-container-native-logs';

export class JobRepository extends BaseRepository {
  constructor(db) {
    super();
    this.db = db;
    this.#ensureSchema();
    this.#seedDefaultJobs();
  }

  #ensureSchema() {
    const cols = this.db.prepare('PRAGMA table_info(scheduled_jobs)').all();
    if (!cols.some((c) => c.name === 'schedule_time')) {
      this.db.exec("ALTER TABLE scheduled_jobs ADD COLUMN schedule_time TEXT DEFAULT '00:00'");
    }
  }

  #seedDefaultJobs() {
    const defaults = [
      {
        id: HOST_HEALTH_JOB_ID,
        name: 'Verificación de conexión de Hosts',
        description:
          'Comprueba periódicamente si cada host Docker registrado responde y actualiza su estado.',
        enabled: 0,
        intervalSeconds: 30
      },
      {
        id: LOG_ROTATION_JOB_ID,
        name: 'Compresión diaria de logs (.tar.gz)',
        description:
          'Se ejecuta a las 00:00 para comprimir los logs rotativos de días anteriores en .tar.gz y aplicar la retención.',
        enabled: 0,
        intervalSeconds: 86400
      },
      {
        id: CONTAINER_STATS_JOB_ID,
        name: 'Monitoreo Docker (docker stats)',
        description:
          'Monitorea CPU, RAM, Red y Disco de los contenedores activos cada N segundos y guarda el log en config/log/conteiner_log/.',
        enabled: 0,
        intervalSeconds: 60
      },
      {
        id: CONTAINER_STATS_STREAM_JOB_ID,
        name: 'Monitoreo Docker en Stream (docker stats --stream)',
        description:
          'Captura continuamente cada variación en tiempo real (stream) de todos los contenedores activos y la guarda en config/log/conteiner_log/.',
        enabled: 0,
        intervalSeconds: 1
      },
      {
        id: CONTAINER_NATIVE_LOGS_JOB_ID,
        name: 'Docker Log Contenedor Nativo (docker logs)',
        description:
          'Extrae logs nativos (stdout/stderr) por contenedor cada 5 minutos en config/log/docker_log_nativo/ con cursor en SQLite y catch-up cada 30s para históricos.',
        enabled: 0,
        intervalSeconds: 300
      }
    ];

    for (const job of defaults) {
      const existing = this.db
        .prepare('SELECT id FROM scheduled_jobs WHERE id = ?')
        .get(job.id);
      if (existing) continue;

      this.db
        .prepare(
          `INSERT INTO scheduled_jobs (id, name, description, enabled, interval_seconds, last_run_at, last_status, last_message, updated_at)
           VALUES (?, ?, ?, ?, ?, NULL, 'idle', NULL, ?)`
        )
        .run(
          job.id,
          job.name,
          job.description,
          job.enabled,
          job.intervalSeconds,
          new Date().toISOString()
        );
    }
  }

  #mapRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      enabled: Boolean(row.enabled),
      intervalSeconds: Number(row.interval_seconds),
      scheduleTime: row.schedule_time || '00:00',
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

  async updateConfig(id, { enabled, intervalSeconds, scheduleTime }) {
    const existing = await this.findById(id);
    if (!existing) return null;

    const nextEnabled = typeof enabled === 'boolean' ? (enabled ? 1 : 0) : existing.enabled ? 1 : 0;
    const nextInterval =
      typeof intervalSeconds === 'number' ? intervalSeconds : existing.intervalSeconds;
    const nextTime =
      typeof scheduleTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(scheduleTime)
        ? scheduleTime
        : existing.scheduleTime || '00:00';

    this.db
      .prepare(
        `UPDATE scheduled_jobs
         SET enabled = ?, interval_seconds = ?, schedule_time = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(nextEnabled, nextInterval, nextTime, new Date().toISOString(), id);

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
