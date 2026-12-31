// ESM
import crypto from 'node:crypto';

export class StackRepository {
  constructor(db) {
    this.db = db;
  }

  findAll() {
    return this.db
      .prepare(
        `SELECT id, name, host_id, compose_yaml, env_json, description, status, last_deploy_log, created_by, created_at, updated_at
         FROM docker_stacks
         ORDER BY name ASC`
      )
      .all();
  }

  findById(id) {
    return (
      this.db
        .prepare(
          `SELECT id, name, host_id, compose_yaml, env_json, description, status, last_deploy_log, created_by, created_at, updated_at
           FROM docker_stacks
           WHERE id = ?`
        )
        .get(id) || null
    );
  }

  findByName(name) {
    return (
      this.db
        .prepare(
          `SELECT id, name, host_id, compose_yaml, env_json, description, status, last_deploy_log, created_by, created_at, updated_at
           FROM docker_stacks
           WHERE name = ?`
        )
        .get(name) || null
    );
  }

  upsert({ name, hostId, composeYaml, envJson = '[]', description = '', createdBy = 'admin' }) {
    const now = new Date().toISOString();
    const existing = this.findByName(name);
    if (existing) {
      this.db
        .prepare(
          `UPDATE docker_stacks
           SET host_id = ?, compose_yaml = ?, env_json = ?, description = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(hostId, composeYaml, envJson, description, now, existing.id);
      return { ...this.findById(existing.id), updated: true };
    }

    const id = `stk-${crypto.randomBytes(8).toString('hex')}`;
    this.db
      .prepare(
        `INSERT INTO docker_stacks
         (id, name, host_id, compose_yaml, env_json, description, status, last_deploy_log, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'draft', '', ?, ?, ?)`
      )
      .run(id, name, hostId, composeYaml, envJson, description, createdBy, now, now);
    return { ...this.findById(id), updated: false };
  }

  updateDeployState(id, { status, lastDeployLog = '' }) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE docker_stacks
         SET status = ?, last_deploy_log = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(status, lastDeployLog, now, id);
    return this.findById(id);
  }

  deleteById(id) {
    const res = this.db.prepare('DELETE FROM docker_stacks WHERE id = ?').run(id);
    return res.changes > 0;
  }
}
