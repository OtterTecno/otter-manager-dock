// ESM
import fs from 'node:fs';
import path from 'node:path';

const BACKUP_FILE_PATTERN = /^backup-[a-zA-Z0-9._-]+\.json$/;
const BACKUP_FORMAT = 'otter-manager-dock-backup';
const BACKUP_VERSION = 1;

export class BackupService {
  constructor({ db, backupDir }) {
    this.db = db;
    this.backupDir = path.resolve(backupDir);
    if (!fs.existsSync(this.backupDir)) {
      fs.mkdirSync(this.backupDir, { recursive: true });
    }
  }

  buildSnapshot(label = '') {
    const safeLabel = String(label || '').trim().slice(0, 60);
    const tables = {
      app_settings: this.db.prepare('SELECT key, value, updated_at FROM app_settings').all(),
      scheduled_jobs: this.db
        .prepare(
          'SELECT id, name, description, enabled, interval_seconds, schedule_time, updated_at FROM scheduled_jobs'
        )
        .all(),
      docker_hosts: this.db
        .prepare('SELECT id, name, host, protocol, port, environment, status, created_at FROM docker_hosts')
        .all(),
      remote_hosts: this.db
        .prepare(
          'SELECT id, name, agent_url, agent_token, status, created_at FROM remote_hosts'
        )
        .all(),
      groups: this.db.prepare('SELECT id, name, description, created_at FROM groups').all(),
      user_groups: this.db.prepare('SELECT user_id, group_id FROM user_groups').all(),
      group_containers: this.db
        .prepare('SELECT group_id, container_name FROM group_containers')
        .all(),
      users: this.db
        .prepare('SELECT id, email, name, role, password_hash, created_at FROM users')
        .all()
    };

    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      label: safeLabel || 'manual',
      createdAt: new Date().toISOString(),
      counts: {
        settings: tables.app_settings.length,
        jobs: tables.scheduled_jobs.length,
        hosts: tables.docker_hosts.length,
        remoteHosts: tables.remote_hosts.length,
        groups: tables.groups.length,
        users: tables.users.length
      },
      data: tables
    };
  }

  createBackupPoint(label = '') {
    const snapshot = this.buildSnapshot(label);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const slug = String(label || 'manual')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'manual';
    const fileName = `backup-${stamp}-${slug}.json`;
    const fullPath = path.resolve(this.backupDir, path.basename(fileName));
    if (!fullPath.startsWith(this.backupDir + path.sep)) {
      throw new Error('Ruta de backup inválida');
    }
    fs.writeFileSync(fullPath, JSON.stringify(snapshot, null, 2), 'utf8');
    const stat = fs.statSync(fullPath);
    return {
      fileName,
      label: snapshot.label,
      createdAt: snapshot.createdAt,
      sizeBytes: stat.size,
      counts: snapshot.counts
    };
  }

  listBackupPoints() {
    if (!fs.existsSync(this.backupDir)) return [];
    const results = [];
    for (const file of fs.readdirSync(this.backupDir)) {
      const safeName = path.basename(file);
      if (!BACKUP_FILE_PATTERN.test(safeName)) continue;
      const fullPath = path.resolve(this.backupDir, safeName);
      if (!fullPath.startsWith(this.backupDir + path.sep)) continue;
      try {
        const stat = fs.statSync(fullPath);
        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        results.push({
          fileName: safeName,
          label: parsed.label || 'manual',
          createdAt: parsed.createdAt || stat.mtime.toISOString(),
          sizeBytes: stat.size,
          counts: parsed.counts || {}
        });
      } catch {
        // Skip corrupt backup files
      }
    }
    return results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  readBackupFile(fileName) {
    const safeName = path.basename(String(fileName || ''));
    if (!BACKUP_FILE_PATTERN.test(safeName)) return null;
    const fullPath = path.resolve(this.backupDir, safeName);
    if (!fullPath.startsWith(this.backupDir + path.sep) || !fs.existsSync(fullPath)) {
      return null;
    }
    return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  }

  deleteBackupPoint(fileName) {
    const safeName = path.basename(String(fileName || ''));
    if (!BACKUP_FILE_PATTERN.test(safeName)) return false;
    const fullPath = path.resolve(this.backupDir, safeName);
    if (!fullPath.startsWith(this.backupDir + path.sep) || !fs.existsSync(fullPath)) {
      return false;
    }
    fs.unlinkSync(fullPath);
    return true;
  }

  restoreSnapshot(snapshot) {
    if (!snapshot || snapshot.format !== BACKUP_FORMAT || typeof snapshot.data !== 'object') {
      const err = new Error('Formato de backup inválido (se requiere JSON de Otter Manager Dock)');
      err.statusCode = 400;
      throw err;
    }

    const d = snapshot.data;
    const now = new Date().toISOString();

    this.db.exec('PRAGMA foreign_keys = OFF;');
    this.db.exec('BEGIN;');
    try {
      if (Array.isArray(d.app_settings)) {
        const stmt = this.db.prepare(
          `INSERT INTO app_settings (key, value, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
        );
        for (const r of d.app_settings) {
          if (r?.key !== undefined) stmt.run(String(r.key), String(r.value ?? ''), r.updated_at || now);
        }
      }

      if (Array.isArray(d.scheduled_jobs)) {
        const stmt = this.db.prepare(
          `INSERT INTO scheduled_jobs (id, name, description, enabled, interval_seconds, schedule_time, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             enabled = excluded.enabled,
             interval_seconds = excluded.interval_seconds,
             schedule_time = excluded.schedule_time,
             updated_at = excluded.updated_at`
        );
        for (const j of d.scheduled_jobs) {
          if (j?.id) {
            stmt.run(
              String(j.id),
              String(j.name || j.id),
              String(j.description || ''),
              j.enabled ? 1 : 0,
              Number(j.interval_seconds || 30),
              String(j.schedule_time || '00:00'),
              j.updated_at || now
            );
          }
        }
      }

      if (Array.isArray(d.docker_hosts)) {
        this.db.prepare('DELETE FROM docker_hosts').run();
        const stmt = this.db.prepare(
          `INSERT INTO docker_hosts (id, name, host, protocol, port, environment, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const h of d.docker_hosts) {
          if (h?.id && h?.host) {
            stmt.run(
              String(h.id),
              String(h.name || 'otter-host'),
              String(h.host),
              String(h.protocol || 'unix'),
              h.port ?? null,
              String(h.environment || 'local'),
              h.status === 'connected' ? 'connected' : 'disconnected',
              h.created_at || now
            );
          }
        }
      }

      if (Array.isArray(d.remote_hosts)) {
        this.db.prepare('DELETE FROM remote_hosts').run();
        const stmt = this.db.prepare(
          `INSERT INTO remote_hosts (id, name, agent_url, agent_token, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        );
        for (const rh of d.remote_hosts) {
          if (rh?.id && rh?.name && rh?.agent_url && rh?.agent_token) {
            stmt.run(
              String(rh.id),
              String(rh.name),
              String(rh.agent_url),
              String(rh.agent_token),
              rh.status === 'connected' ? 'connected' : 'disconnected',
              rh.created_at || now
            );
          }
        }
      }

      if (Array.isArray(d.users) && d.users.length > 0) {
        const stmt = this.db.prepare(
          `INSERT INTO users (id, email, name, role, password_hash, created_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(email) DO UPDATE SET
             name = excluded.name,
             role = excluded.role,
             password_hash = excluded.password_hash`
        );
        for (const u of d.users) {
          if (u?.id && u?.email && u?.password_hash) {
            stmt.run(
              String(u.id),
              String(u.email).toLowerCase(),
              String(u.name || u.email),
              ['admin', 'operator', 'auditor'].includes(u.role) ? u.role : 'operator',
              String(u.password_hash),
              u.created_at || now
            );
          }
        }
      }

      if (Array.isArray(d.groups)) {
        this.db.prepare('DELETE FROM group_containers').run();
        this.db.prepare('DELETE FROM user_groups').run();
        this.db.prepare('DELETE FROM groups').run();

        const gStmt = this.db.prepare(
          'INSERT INTO groups (id, name, description, created_at) VALUES (?, ?, ?, ?)'
        );
        for (const g of d.groups) {
          if (g?.id && g?.name) {
            gStmt.run(String(g.id), String(g.name), String(g.description || ''), g.created_at || now);
          }
        }
        if (Array.isArray(d.user_groups)) {
          const ugStmt = this.db.prepare(
            'INSERT OR IGNORE INTO user_groups (user_id, group_id) VALUES (?, ?)'
          );
          for (const ug of d.user_groups) {
            if (ug?.user_id && ug?.group_id) ugStmt.run(String(ug.user_id), String(ug.group_id));
          }
        }
        if (Array.isArray(d.group_containers)) {
          const gcStmt = this.db.prepare(
            'INSERT OR IGNORE INTO group_containers (group_id, container_name) VALUES (?, ?)'
          );
          for (const gc of d.group_containers) {
            if (gc?.group_id && gc?.container_name) {
              gcStmt.run(String(gc.group_id), String(gc.container_name));
            }
          }
        }
      }

      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    } finally {
      this.db.exec('PRAGMA foreign_keys = ON;');
    }

    return { ok: true, restoredAt: now };
  }
}
