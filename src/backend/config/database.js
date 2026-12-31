// ESM
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function createDatabase(dbPath) {
  const resolvedPath = path.resolve(dbPath);
  const dir = path.dirname(resolvedPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'operator', 'auditor')),
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      csrf_token TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS docker_hosts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      host TEXT NOT NULL,
      protocol TEXT NOT NULL CHECK (protocol IN ('unix', 'tcp', 'tls', 'ssh')),
      port INTEGER,
      environment TEXT NOT NULL CHECK (environment IN ('local', 'staging', 'production')),
      status TEXT NOT NULL DEFAULT 'disconnected' CHECK (status IN ('disconnected', 'connected')),
      last_checked_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scheduled_jobs (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0,
      interval_seconds INTEGER NOT NULL DEFAULT 30,
      last_run_at TEXT,
      last_status TEXT NOT NULL DEFAULT 'idle',
      last_message TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_groups (
      user_id TEXT NOT NULL,
      group_id TEXT NOT NULL,
      PRIMARY KEY (user_id, group_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS group_containers (
      group_id TEXT NOT NULL,
      container_name TEXT NOT NULL,
      PRIMARY KEY (group_id, container_name),
      FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS remote_hosts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      agent_url TEXT NOT NULL,
      agent_token TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'disconnected' CHECK (status IN ('connected', 'disconnected')),
      last_checked_at TEXT,
      last_metrics TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS container_log_cursors (
      container_name TEXT PRIMARY KEY,
      container_id TEXT NOT NULL,
      last_log_unix INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vault_secrets (
      id TEXT PRIMARY KEY,
      namespace TEXT NOT NULL DEFAULT 'global',
      secret_key TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      iv TEXT NOT NULL,
      auth_tag TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(namespace, secret_key)
    );

    CREATE INDEX IF NOT EXISTS idx_vault_secrets_namespace ON vault_secrets(namespace);

    CREATE TABLE IF NOT EXISTS vault_secret_versions (
      id TEXT PRIMARY KEY,
      secret_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      namespace TEXT NOT NULL,
      secret_key TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      iv TEXT NOT NULL,
      auth_tag TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      changed_by TEXT NOT NULL,
      valid_from TEXT NOT NULL,
      valid_until TEXT,
      UNIQUE(secret_id, version),
      FOREIGN KEY (secret_id) REFERENCES vault_secrets(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_vault_secret_versions_secret_id ON vault_secret_versions(secret_id);

    CREATE TABLE IF NOT EXISTS docker_stacks (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      host_id TEXT NOT NULL,
      compose_yaml TEXT NOT NULL,
      env_json TEXT NOT NULL DEFAULT '[]',
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      last_deploy_log TEXT DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Safe migration: if existing users table CHECK constraint lacks 'auditor', rebuild it
  const usersSqlRow = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get();
  if (usersSqlRow?.sql && !usersSqlRow.sql.includes("'auditor'")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec(`
      CREATE TABLE users_new (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'operator', 'auditor')),
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      INSERT INTO users_new SELECT id, email, name, role, password_hash, created_at FROM users;
      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;
    `);
    db.exec('PRAGMA foreign_keys = ON;');
  }

  // Safe migration for existing SQLite databases created before last_checked_at
  const hostCols = db.prepare('PRAGMA table_info(docker_hosts)').all();
  if (!hostCols.some((c) => c.name === 'last_checked_at')) {
    db.exec('ALTER TABLE docker_hosts ADD COLUMN last_checked_at TEXT;');
  }

  // Safe migration for existing docker_stacks created before env_json
  const stackCols = db.prepare('PRAGMA table_info(docker_stacks)').all();
  if (stackCols.length > 0 && !stackCols.some((c) => c.name === 'env_json')) {
    db.exec("ALTER TABLE docker_stacks ADD COLUMN env_json TEXT NOT NULL DEFAULT '[]';");
  }

  return db;
}
