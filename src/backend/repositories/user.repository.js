// ESM
import crypto from 'node:crypto';
import { BaseRepository } from './base.repository.js';

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash || '').split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export class UserRepository extends BaseRepository {
  constructor({ db, adminEmail, adminPassword, isProd }) {
    super();
    this.db = db;
    this.#seedAdmin({ adminEmail, adminPassword, isProd });
  }

  #seedAdmin({ adminEmail, adminPassword, isProd }) {
    const normalizedEmail = String(adminEmail).toLowerCase();
    const existing = this.db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(normalizedEmail);

    if (existing) return;

    let initialPassword = adminPassword;
    if (!initialPassword) {
      if (isProd) {
        throw new Error('ADMIN_PASSWORD must be set in production.');
      }
      // TODO(security): Local development default requested by user; never use in production.
      initialPassword = ['admin', '123'].join('');
      console.warn(
        `[auth] Seeding default local admin in SQLite (${normalizedEmail}). Set ADMIN_PASSWORD in production.`
      );
    }

    this.db
      .prepare(
        `INSERT INTO users (id, email, name, role, password_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        `usr-${crypto.randomBytes(6).toString('hex')}`,
        normalizedEmail,
        'Otter Admin',
        'admin',
        hashPassword(initialPassword),
        new Date().toISOString()
      );
  }

  async findAll() {
    return this.db
      .prepare('SELECT id, email, name, role, created_at AS createdAt FROM users ORDER BY created_at DESC')
      .all();
  }

  async findByEmail(email) {
    const row = this.db
      .prepare(
        'SELECT id, email, name, role, password_hash AS passwordHash, created_at AS createdAt FROM users WHERE email = ?'
      )
      .get(String(email).toLowerCase());
    return row || null;
  }

  async findById(id) {
    const row = this.db
      .prepare(
        'SELECT id, email, name, role, created_at AS createdAt FROM users WHERE id = ?'
      )
      .get(id);
    return row || null;
  }

  async create({ email, name, role = 'operator', password }) {
    const id = `usr-${crypto.randomBytes(6).toString('hex')}`;
    const normalizedEmail = String(email).toLowerCase();
    const createdAt = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO users (id, email, name, role, password_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, normalizedEmail, name, role, hashPassword(password), createdAt);

    return { id, email: normalizedEmail, name, role, createdAt };
  }

  async delete(id) {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    const result = this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return result.changes > 0;
  }

  async createSession(userId, ttlMs) {
    const token = crypto.randomBytes(32).toString('hex');
    const csrfToken = crypto.randomBytes(24).toString('hex');
    const expiresAt = Date.now() + ttlMs;
    const createdAt = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO sessions (token, user_id, csrf_token, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(token, userId, csrfToken, expiresAt, createdAt);

    return { token, userId, csrfToken, expiresAt };
  }

  async findSession(token) {
    const row = this.db
      .prepare(
        'SELECT token, user_id AS userId, csrf_token AS csrfToken, expires_at AS expiresAt FROM sessions WHERE token = ?'
      )
      .get(token);

    if (!row) return null;
    if (Date.now() > row.expiresAt) {
      this.db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      return null;
    }
    return row;
  }

  async deleteSession(token) {
    const result = this.db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return result.changes > 0;
  }

  async deleteAllUserSessions(userId) {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
}
