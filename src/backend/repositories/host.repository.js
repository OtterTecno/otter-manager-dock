// ESM
import crypto from 'node:crypto';
import { BaseRepository } from './base.repository.js';

export class HostRepository extends BaseRepository {
  constructor(db) {
    super();
    this.db = db;
  }

  async findAll() {
    return this.db
      .prepare(
        `SELECT id, name, host, protocol, port, environment, status, last_checked_at AS lastCheckedAt, created_at AS createdAt
         FROM docker_hosts
         ORDER BY created_at DESC`
      )
      .all();
  }

  async findById(id) {
    const row = this.db
      .prepare(
        `SELECT id, name, host, protocol, port, environment, status, last_checked_at AS lastCheckedAt, created_at AS createdAt
         FROM docker_hosts
         WHERE id = ?`
      )
      .get(id);
    return row || null;
  }

  async create({ name, host, protocol = 'tcp', port = null, environment = 'local' }) {
    const id = `hst-${crypto.randomBytes(6).toString('hex')}`;
    const createdAt = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO docker_hosts (id, name, host, protocol, port, environment, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'disconnected', ?)`
      )
      .run(id, name, host, protocol, port, environment, createdAt);

    return {
      id,
      name,
      host,
      protocol,
      port,
      environment,
      status: 'disconnected',
      createdAt
    };
  }

  async updateStatus(id, status) {
    const checkedAt = new Date().toISOString();
    const result = this.db
      .prepare('UPDATE docker_hosts SET status = ?, last_checked_at = ? WHERE id = ?')
      .run(status, checkedAt, id);
    if (result.changes === 0) return null;
    return this.findById(id);
  }

  async delete(id) {
    const result = this.db.prepare('DELETE FROM docker_hosts WHERE id = ?').run(id);
    return result.changes > 0;
  }
}
