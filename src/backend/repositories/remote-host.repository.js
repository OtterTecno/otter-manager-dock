// ESM
import crypto from 'node:crypto';
import { BaseRepository } from './base.repository.js';

export class RemoteHostRepository extends BaseRepository {
  constructor(db) {
    super();
    this.db = db;
  }

  #mapRow(row, includeSecret = false) {
    if (!row) return null;
    let metrics = null;
    if (row.last_metrics) {
      try {
        metrics = JSON.parse(row.last_metrics);
      } catch {
        metrics = null;
      }
    }
    const base = {
      id: row.id,
      name: row.name,
      agentUrl: row.agent_url,
      tokenPreview: `${String(row.agent_token || '').slice(0, 6)}••••••••`,
      status: row.status,
      lastCheckedAt: row.last_checked_at,
      metrics,
      createdAt: row.created_at
    };
    if (includeSecret) {
      base.agentToken = row.agent_token;
    }
    return base;
  }

  async findAll() {
    const rows = this.db.prepare('SELECT * FROM remote_hosts ORDER BY name ASC').all();
    return rows.map((r) => this.#mapRow(r, false));
  }

  async findById(id, includeSecret = false) {
    const row = this.db.prepare('SELECT * FROM remote_hosts WHERE id = ?').get(id);
    return this.#mapRow(row, includeSecret);
  }

  async create({ name, agentUrl, agentToken }) {
    const id = `rmt-${crypto.randomBytes(6).toString('hex')}`;
    const token =
      agentToken && agentToken.trim().length >= 16
        ? agentToken.trim()
        : `otter_agt_${crypto.randomBytes(20).toString('hex')}`;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO remote_hosts (id, name, agent_url, agent_token, status, last_checked_at, last_metrics, created_at)
         VALUES (?, ?, ?, ?, 'disconnected', NULL, NULL, ?)`
      )
      .run(id, name.trim(), agentUrl.trim().replace(/\/+$/, ''), token, now);

    return {
      ...(await this.findById(id, false)),
      generatedToken: token
    };
  }

  async updateCheck(id, { status, metrics }) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE remote_hosts
         SET status = ?, last_checked_at = ?, last_metrics = ?
         WHERE id = ?`
      )
      .run(status, now, metrics ? JSON.stringify(metrics) : null, id);
    return this.findById(id, false);
  }

  async delete(id) {
    const res = this.db.prepare('DELETE FROM remote_hosts WHERE id = ?').run(id);
    return res.changes > 0;
  }
}
