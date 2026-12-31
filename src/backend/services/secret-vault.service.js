// ESM
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ALGO = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;

function normalizeNamespace(raw) {
  const cleaned = String(raw || 'global')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-');
  return cleaned || 'global';
}

function normalizeKey(raw) {
  return String(raw || '').trim();
}

export class SecretVaultService {
  /**
   * @param {object} opts
   * @param {import('../repositories/secret.repository.js').SecretRepository} opts.secretRepository
   * @param {string} opts.keyFilePath - Path outside web root for persisted 256-bit vault key (e.g. config/vault.key)
   */
  constructor({ secretRepository, keyFilePath }) {
    this.secretRepository = secretRepository;
    this.keyFilePath = path.resolve(keyFilePath);
    this.masterKey = this.#loadOrCreateMasterKey();
  }

  #loadOrCreateMasterKey() {
    // 1. Prefer explicit VAULT_MASTER_KEY from environment (KMS / Docker secrets / env)
    if (process.env.VAULT_MASTER_KEY && process.env.VAULT_MASTER_KEY.trim().length >= 16) {
      return crypto
        .createHash('sha256')
        .update(process.env.VAULT_MASTER_KEY.trim(), 'utf8')
        .digest();
    }

    // 2. Otherwise persist a cryptographically random 256-bit key in config/vault.key (mode 0600)
    // TODO(security): For multi-node production deployments, inject VAULT_MASTER_KEY via external KMS.
    const dir = path.dirname(this.keyFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    if (fs.existsSync(this.keyFilePath)) {
      const hex = fs.readFileSync(this.keyFilePath, 'utf8').trim();
      const buf = Buffer.from(hex, 'hex');
      if (buf.length === KEY_BYTES) {
        return buf;
      }
    }

    const generated = crypto.randomBytes(KEY_BYTES);
    fs.writeFileSync(this.keyFilePath, `${generated.toString('hex')}\n`, {
      encoding: 'utf8',
      mode: 0o600
    });
    return generated;
  }

  #encrypt(plaintext, namespace, secretKey) {
    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv(ALGO, this.masterKey, iv);
    // Bind ciphertext to its namespace and key via AAD to prevent row swapping
    cipher.setAAD(Buffer.from(`${namespace}:${secretKey}`, 'utf8'));
    const encrypted = Buffer.concat([
      cipher.update(String(plaintext), 'utf8'),
      cipher.final()
    ]);
    const authTag = cipher.getAuthTag();
    return {
      ciphertext: encrypted.toString('base64'),
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64')
    };
  }

  #decrypt({ ciphertext, iv, auth_tag: authTag, namespace, secret_key: secretKey }) {
    const decipher = crypto.createDecipheriv(
      ALGO,
      this.masterKey,
      Buffer.from(iv, 'base64')
    );
    decipher.setAAD(Buffer.from(`${namespace}:${secretKey}`, 'utf8'));
    decipher.setAuthTag(Buffer.from(authTag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64')),
      decipher.final()
    ]);
    return decrypted.toString('utf8');
  }

  #toPublicDto(row) {
    return {
      id: row.id,
      namespace: row.namespace,
      key: row.secret_key,
      description: row.description || '',
      version: Number(row.version || 1),
      maskedValue: '••••••••',
      ref: `{{secret.${row.namespace}.${row.secret_key}}}`,
      createdBy: row.created_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  list({ search = '', namespace = '' } = {}) {
    const rows = this.secretRepository.findAll({
      search: String(search || '').trim(),
      namespace: String(namespace || '').trim()
    });
    return {
      items: rows.map((r) => this.#toPublicDto(r)),
      namespaces: this.secretRepository.listNamespaces()
    };
  }

  save({ namespace = 'global', key, value, description = '', createdBy = 'admin' }) {
    const cleanNs = normalizeNamespace(namespace);
    const cleanKey = normalizeKey(key);
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(cleanKey)) {
      const err = new Error('Nombre de clave inválido (usa letras, números, _, - o .)');
      err.statusCode = 400;
      throw err;
    }
    if (typeof value !== 'string' || value.length === 0 || value.length > 16384) {
      const err = new Error('El valor del secreto debe tener entre 1 y 16384 caracteres');
      err.statusCode = 400;
      throw err;
    }

    const { ciphertext, iv, authTag } = this.#encrypt(value, cleanNs, cleanKey);
    const saved = this.secretRepository.upsert({
      namespace: cleanNs,
      secretKey: cleanKey,
      ciphertext,
      iv,
      authTag,
      description: String(description || '').trim().slice(0, 240),
      createdBy
    });

    return {
      ...this.#toPublicDto(saved),
      updated: saved.updated
    };
  }

  updateById(id, { namespace = 'global', key, value, description = '', changedBy = 'admin' }) {
    const existing = this.secretRepository.findById(id);
    if (!existing) {
      const err = new Error('Secreto no encontrado');
      err.statusCode = 404;
      throw err;
    }

    const cleanNs = normalizeNamespace(namespace);
    const cleanKey = normalizeKey(key);
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(cleanKey)) {
      const err = new Error('Nombre de clave inválido (usa letras, números, _, - o .)');
      err.statusCode = 400;
      throw err;
    }

    const conflict = this.secretRepository.findByNamespaceAndKey(cleanNs, cleanKey);
    if (conflict && conflict.id !== id) {
      const err = new Error(`Ya existe un secreto ${cleanNs}/${cleanKey}`);
      err.statusCode = 409;
      throw err;
    }

    const plaintext =
      typeof value === 'string' && value.length > 0 ? value : this.#decrypt(existing);
    if (plaintext.length > 16384) {
      const err = new Error('El valor del secreto supera el tamaño máximo permitido');
      err.statusCode = 400;
      throw err;
    }

    const { ciphertext, iv, authTag } = this.#encrypt(plaintext, cleanNs, cleanKey);
    const saved = this.secretRepository.updateById(id, {
      namespace: cleanNs,
      secretKey: cleanKey,
      ciphertext,
      iv,
      authTag,
      description: String(description || '').trim().slice(0, 240),
      changedBy
    });

    return {
      ...this.#toPublicDto(saved),
      updated: true
    };
  }

  listVersions(id) {
    const current = this.secretRepository.findById(id);
    if (!current) {
      const err = new Error('Secreto no encontrado');
      err.statusCode = 404;
      throw err;
    }

    const rows = this.secretRepository.findVersionsBySecretId(id);
    if (rows.length === 0) {
      return [
        {
          id: `${current.id}-v${current.version}`,
          secretId: current.id,
          version: Number(current.version || 1),
          namespace: current.namespace,
          key: current.secret_key,
          description: current.description || '',
          changedBy: current.created_by || 'admin',
          validFrom: current.updated_at || current.created_at,
          validUntil: null,
          isCurrent: true,
          maskedValue: '••••••••'
        }
      ];
    }

    return rows.map((r) => ({
      id: r.id,
      secretId: r.secret_id,
      version: Number(r.version),
      namespace: r.namespace,
      key: r.secret_key,
      description: r.description || '',
      changedBy: r.changed_by || 'admin',
      validFrom: r.valid_from,
      validUntil: r.valid_until || null,
      isCurrent: r.valid_until === null,
      maskedValue: '••••••••'
    }));
  }

  revealVersion(id, version) {
    const current = this.secretRepository.findById(id);
    if (!current) {
      const err = new Error('Secreto no encontrado');
      err.statusCode = 404;
      throw err;
    }

    const vRow = this.secretRepository.findVersionRow(id, Number(version));
    if (!vRow) {
      if (Number(version) === Number(current.version)) {
        return {
          secretId: current.id,
          version: Number(current.version),
          namespace: current.namespace,
          key: current.secret_key,
          validFrom: current.updated_at || current.created_at,
          validUntil: null,
          value: this.#decrypt(current)
        };
      }
      const err = new Error('Versión del secreto no encontrada');
      err.statusCode = 404;
      throw err;
    }

    return {
      secretId: vRow.secret_id,
      version: Number(vRow.version),
      namespace: vRow.namespace,
      key: vRow.secret_key,
      validFrom: vRow.valid_from,
      validUntil: vRow.valid_until || null,
      value: this.#decrypt(vRow)
    };
  }

  revealById(id) {
    const row = this.secretRepository.findById(id);
    if (!row) {
      const err = new Error('Secreto no encontrado');
      err.statusCode = 404;
      throw err;
    }
    const value = this.#decrypt(row);
    return {
      ...this.#toPublicDto(row),
      value
    };
  }

  /**
   * Resolves a map of secrets for a given namespace (plus 'global' fallback)
   * for future Stack deployment injection.
   */
  resolveNamespaceMap(namespace = 'global') {
    const cleanNs = normalizeNamespace(namespace);
    const all = this.secretRepository.findAll();
    const map = {};
    for (const meta of all) {
      if (meta.namespace !== 'global' && meta.namespace !== cleanNs) continue;
      const full = this.secretRepository.findById(meta.id);
      if (!full) continue;
      // Namespace-specific keys override global keys
      if (meta.namespace === cleanNs || !(meta.secret_key in map)) {
        map[meta.secret_key] = this.#decrypt(full);
      }
    }
    return map;
  }

  removeById(id) {
    const existing = this.secretRepository.findById(id);
    if (!existing) {
      const err = new Error('Secreto no encontrado');
      err.statusCode = 404;
      throw err;
    }
    this.secretRepository.deleteById(id);
    return this.#toPublicDto(existing);
  }
}
