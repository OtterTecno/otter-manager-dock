// ESM
import crypto from 'node:crypto';
import { BaseRepository } from './base.repository.js';

export class GroupRepository extends BaseRepository {
  constructor(db) {
    super();
    this.db = db;
  }

  #hydrate(groupRow) {
    if (!groupRow) return null;
    const userIds = this.db
      .prepare('SELECT user_id FROM user_groups WHERE group_id = ?')
      .all(groupRow.id)
      .map((r) => r.user_id);

    const containerNames = this.db
      .prepare('SELECT container_name FROM group_containers WHERE group_id = ? ORDER BY container_name ASC')
      .all(groupRow.id)
      .map((r) => r.container_name);

    return {
      id: groupRow.id,
      name: groupRow.name,
      description: groupRow.description,
      createdAt: groupRow.created_at,
      userIds,
      containerNames
    };
  }

  async findAll() {
    const rows = this.db.prepare('SELECT * FROM groups ORDER BY created_at DESC').all();
    return rows.map((r) => this.#hydrate(r));
  }

  async findById(id) {
    const row = this.db.prepare('SELECT * FROM groups WHERE id = ?').get(id);
    return this.#hydrate(row);
  }

  async create({ name, description = '', userIds = [], containerNames = [] }) {
    const id = `grp-${crypto.randomBytes(6).toString('hex')}`;
    const createdAt = new Date().toISOString();

    this.db
      .prepare('INSERT INTO groups (id, name, description, created_at) VALUES (?, ?, ?, ?)')
      .run(id, name.trim(), String(description || '').trim(), createdAt);

    this.#syncRelations(id, userIds, containerNames);
    return this.findById(id);
  }

  async update(id, { name, description, userIds, containerNames }) {
    const existing = await this.findById(id);
    if (!existing) return null;

    this.db
      .prepare('UPDATE groups SET name = ?, description = ? WHERE id = ?')
      .run(
        name !== undefined ? name.trim() : existing.name,
        description !== undefined ? String(description).trim() : existing.description,
        id
      );

    if (Array.isArray(userIds) || Array.isArray(containerNames)) {
      this.#syncRelations(
        id,
        Array.isArray(userIds) ? userIds : existing.userIds,
        Array.isArray(containerNames) ? containerNames : existing.containerNames
      );
    }

    return this.findById(id);
  }

  #syncRelations(groupId, userIds, containerNames) {
    this.db.prepare('DELETE FROM user_groups WHERE group_id = ?').run(groupId);
    this.db.prepare('DELETE FROM group_containers WHERE group_id = ?').run(groupId);

    const insertUser = this.db.prepare(
      'INSERT OR IGNORE INTO user_groups (user_id, group_id) VALUES (?, ?)'
    );
    for (const uid of userIds || []) {
      if (uid) insertUser.run(String(uid), groupId);
    }

    const insertContainer = this.db.prepare(
      'INSERT OR IGNORE INTO group_containers (group_id, container_name) VALUES (?, ?)'
    );
    for (const cname of containerNames || []) {
      const clean = String(cname || '').trim();
      if (clean) insertContainer.run(groupId, clean);
    }
  }

  async delete(id) {
    const result = this.db.prepare('DELETE FROM groups WHERE id = ?').run(id);
    return result.changes > 0;
  }

  async getAllowedContainerNamesForUser(userId) {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT gc.container_name
         FROM group_containers gc
         INNER JOIN user_groups ug ON ug.group_id = gc.group_id
         WHERE ug.user_id = ?`
      )
      .all(userId);
    return new Set(rows.map((r) => r.container_name));
  }
}
