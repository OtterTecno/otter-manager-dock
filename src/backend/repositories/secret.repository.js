// ESM
import crypto from 'node:crypto';

export class SecretRepository {
  constructor(db) {
    this.db = db;
  }

  findAll({ search = '', namespace = '' } = {}) {
    const clauses = [];
    const params = [];

    if (namespace && namespace !== 'all') {
      clauses.push('namespace = ?');
      params.push(namespace);
    }
    if (search) {
      clauses.push('(secret_key LIKE ? OR namespace LIKE ? OR description LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db
      .prepare(
        `SELECT id, namespace, secret_key, description, version, created_by, created_at, updated_at
         FROM vault_secrets
         ${where}
         ORDER BY namespace ASC, secret_key ASC`
      )
      .all(...params);
  }

  findById(id) {
    return (
      this.db
        .prepare(
          `SELECT id, namespace, secret_key, ciphertext, iv, auth_tag, description, version, created_by, created_at, updated_at
           FROM vault_secrets
           WHERE id = ?`
        )
        .get(id) || null
    );
  }

  findByNamespaceAndKey(namespace, secretKey) {
    return (
      this.db
        .prepare(
          `SELECT id, namespace, secret_key, ciphertext, iv, auth_tag, description, version, created_by, created_at, updated_at
           FROM vault_secrets
           WHERE namespace = ? AND secret_key = ?`
        )
        .get(namespace, secretKey) || null
    );
  }

  #recordVersion({
    secretId,
    version,
    namespace,
    secretKey,
    ciphertext,
    iv,
    authTag,
    description = '',
    changedBy = 'admin',
    validFrom,
    validUntil = null
  }) {
    const id = `secv-${crypto.randomBytes(8).toString('hex')}`;
    this.db
      .prepare(
        `INSERT OR IGNORE INTO vault_secret_versions
         (id, secret_id, version, namespace, secret_key, ciphertext, iv, auth_tag, description, changed_by, valid_from, valid_until)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        secretId,
        version,
        namespace,
        secretKey,
        ciphertext,
        iv,
        authTag,
        description,
        changedBy,
        validFrom,
        validUntil
      );
  }

  #closeCurrentVersion(existing, now) {
    const hasHistory = this.db
      .prepare('SELECT 1 FROM vault_secret_versions WHERE secret_id = ? LIMIT 1')
      .get(existing.id);

    if (!hasHistory) {
      // Backfill pre-existing version before closing it so full validity range is preserved
      this.#recordVersion({
        secretId: existing.id,
        version: Number(existing.version || 1),
        namespace: existing.namespace,
        secretKey: existing.secret_key,
        ciphertext: existing.ciphertext,
        iv: existing.iv,
        authTag: existing.auth_tag,
        description: existing.description || '',
        changedBy: existing.created_by || 'admin',
        validFrom: existing.updated_at || existing.created_at,
        validUntil: now
      });
    } else {
      this.db
        .prepare(
          'UPDATE vault_secret_versions SET valid_until = ? WHERE secret_id = ? AND valid_until IS NULL'
        )
        .run(now, existing.id);
    }
  }

  upsert({ namespace, secretKey, ciphertext, iv, authTag, description = '', createdBy = 'admin' }) {
    const now = new Date().toISOString();
    const existing = this.findByNamespaceAndKey(namespace, secretKey);

    if (existing) {
      const nextVersion = Number(existing.version || 1) + 1;
      this.#closeCurrentVersion(existing, now);
      this.db
        .prepare(
          `UPDATE vault_secrets
           SET ciphertext = ?, iv = ?, auth_tag = ?, description = ?, version = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(ciphertext, iv, authTag, description, nextVersion, now, existing.id);
      this.#recordVersion({
        secretId: existing.id,
        version: nextVersion,
        namespace,
        secretKey,
        ciphertext,
        iv,
        authTag,
        description,
        changedBy: createdBy,
        validFrom: now,
        validUntil: null
      });
      return {
        id: existing.id,
        namespace,
        secret_key: secretKey,
        description,
        version: nextVersion,
        created_by: existing.created_by,
        created_at: existing.created_at,
        updated_at: now,
        updated: true
      };
    }

    const id = `sec-${crypto.randomBytes(8).toString('hex')}`;
    this.db
      .prepare(
        `INSERT INTO vault_secrets
         (id, namespace, secret_key, ciphertext, iv, auth_tag, description, version, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      )
      .run(id, namespace, secretKey, ciphertext, iv, authTag, description, createdBy, now, now);

    this.#recordVersion({
      secretId: id,
      version: 1,
      namespace,
      secretKey,
      ciphertext,
      iv,
      authTag,
      description,
      changedBy: createdBy,
      validFrom: now,
      validUntil: null
    });

    return {
      id,
      namespace,
      secret_key: secretKey,
      description,
      version: 1,
      created_by: createdBy,
      created_at: now,
      updated_at: now,
      updated: false
    };
  }

  updateById(id, { namespace, secretKey, ciphertext, iv, authTag, description = '', changedBy = 'admin' }) {
    const existing = this.findById(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    const nextVersion = Number(existing.version || 1) + 1;
    this.#closeCurrentVersion(existing, now);
    this.db
      .prepare(
        `UPDATE vault_secrets
         SET namespace = ?, secret_key = ?, ciphertext = ?, iv = ?, auth_tag = ?, description = ?, version = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(namespace, secretKey, ciphertext, iv, authTag, description, nextVersion, now, id);
    this.#recordVersion({
      secretId: id,
      version: nextVersion,
      namespace,
      secretKey,
      ciphertext,
      iv,
      authTag,
      description,
      changedBy,
      validFrom: now,
      validUntil: null
    });
    return {
      id,
      namespace,
      secret_key: secretKey,
      description,
      version: nextVersion,
      created_by: existing.created_by,
      created_at: existing.created_at,
      updated_at: now,
      updated: true
    };
  }

  findVersionsBySecretId(secretId) {
    return this.db
      .prepare(
        `SELECT id, secret_id, version, namespace, secret_key, description, changed_by, valid_from, valid_until
         FROM vault_secret_versions
         WHERE secret_id = ?
         ORDER BY version DESC`
      )
      .all(secretId);
  }

  findVersionRow(secretId, version) {
    return (
      this.db
        .prepare(
          `SELECT id, secret_id, version, namespace, secret_key, ciphertext, iv, auth_tag, description, changed_by, valid_from, valid_until
           FROM vault_secret_versions
           WHERE secret_id = ? AND version = ?`
        )
        .get(secretId, version) || null
    );
  }

  deleteById(id) {
    const res = this.db.prepare('DELETE FROM vault_secrets WHERE id = ?').run(id);
    return res.changes > 0;
  }

  listNamespaces() {
    const rows = this.db
      .prepare('SELECT DISTINCT namespace FROM vault_secrets ORDER BY namespace ASC')
      .all();
    return rows.map((r) => r.namespace);
  }
}
