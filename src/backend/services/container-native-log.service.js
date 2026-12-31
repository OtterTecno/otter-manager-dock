// ESM
import fs from 'node:fs';
import path from 'node:path';
import { buildTarGz, readTarGzTailUtf8 } from './tar-gz.util.js';
import { readTailUtf8 } from './file-tail.util.js';

const ANY_NATIVE_LOG_PATTERN = /^docker-log-nativo-([a-zA-Z0-9._-]+)-(\d{4}-\d{2}-\d{2})\.log(\.tar\.gz)?$/;
const PLAIN_NATIVE_LOG_PATTERN = /^docker-log-nativo-([a-zA-Z0-9._-]+)-(\d{4}-\d{2}-\d{2})\.log$/;

function formatDateKey(date = new Date()) {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatAuditTimestamps(date = new Date()) {
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const offHours = String(Math.floor(abs / 60)).padStart(2, '0');
  const offMins = String(abs % 60).padStart(2, '0');
  const offset = `${sign}${offHours}:${offMins}`;

  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  const ms = String(date.getMilliseconds()).padStart(3, '0');

  return {
    timestamp: date.toISOString(),
    timestampLocal: `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}.${ms}${offset}`,
    gmt: `GMT${offset}`
  };
}

function sanitizeContainerName(name) {
  const cleaned = String(name || 'unknown')
    .replace(/^\//, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 70);
  return cleaned || 'unknown';
}

/**
 * Per-container native `docker logs` harvester & daily rotating logger:
 * writes `config/log/docker_log_nativo/docker-log-nativo-<containerName>-YYYY-MM-DD.log`
 * and tracks per-container checkpoints in SQLite (`container_log_cursors`).
 */
export class ContainerNativeLogService {
  constructor({ logDir, db, settingsRepository }) {
    this.logDir = path.resolve(logDir, 'docker_log_nativo');
    this.db = db;
    this.settingsRepository = settingsRepository;
    this.prefix = 'docker-log-nativo';
    this.getRetentionDaysFn = () => settingsRepository.getRetentionDays();
    this.#ensureSchema();
  }

  #ensureSchema() {
    const cols = this.db.prepare('PRAGMA table_info(container_log_cursors)').all();
    if (!cols.some((c) => c.name === 'created_unix')) {
      this.db.exec('ALTER TABLE container_log_cursors ADD COLUMN created_unix INTEGER DEFAULT 0');
    }
    if (!cols.some((c) => c.name === 'container_created_unix')) {
      this.db.exec(
        'ALTER TABLE container_log_cursors ADD COLUMN container_created_unix INTEGER DEFAULT 0'
      );
    }
    if (!cols.some((c) => c.name === 'removed')) {
      this.db.exec('ALTER TABLE container_log_cursors ADD COLUMN removed INTEGER DEFAULT 0');
    }
  }

  getRetentionMode() {
    const mode = this.settingsRepository?.get('native_logs_retention_mode', 'unlimited');
    return mode === 'rotating' ? 'rotating' : 'unlimited';
  }

  getStartFromUnix() {
    const val = Number(this.settingsRepository?.get('native_logs_start_from_unix', '0'));
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
  }

  /**
   * Checks existing files on disk in `config/log/docker_log_nativo/` for this container
   * and returns the latest `windowUntil` Unix timestamp already harvested so we never duplicate logs.
   */
  getLatestLoggedUnix(containerName) {
    if (!fs.existsSync(this.logDir)) return 0;
    const safeContainer = sanitizeContainerName(containerName);
    const prefix = `docker-log-nativo-${safeContainer}-`;
    const matching = fs
      .readdirSync(this.logDir)
      .filter((f) => f.startsWith(prefix) && (f.endsWith('.log') || f.endsWith('.log.tar.gz')))
      .sort()
      .reverse();

    if (matching.length === 0) return 0;

    for (const file of matching) {
      const safeName = path.basename(file);
      const match = ANY_NATIVE_LOG_PATTERN.exec(safeName);
      if (!match) continue;
      if (safeName.endsWith('.log')) {
        try {
          const fullPath = path.resolve(this.logDir, safeName);
          const raw = readTailUtf8(fullPath, 8192).trim();
          if (raw) {
            const lastLine = raw.slice(raw.lastIndexOf('\n') + 1);
            const parsed = JSON.parse(lastLine);
            if (parsed?.windowUntil) {
              const ts = Math.floor(Date.parse(parsed.windowUntil) / 1000);
              if (Number.isFinite(ts) && ts > 0) return ts;
            }
          }
        } catch {
          // fallback to end of file's date
        }
      }
      const endOfDay = Math.floor(Date.parse(`${match[2]}T23:59:59.000Z`) / 1000);
      if (Number.isFinite(endOfDay) && endOfDay > 0) return endOfDay;
    }

    return 0;
  }

  isHistoricalComplete() {
    const activeCursors = this.listCursors().filter((c) => !c.removed);
    return activeCursors.length > 0 && activeCursors.every((c) => c.lagSeconds <= 60);
  }

  setRetentionMode(mode) {
    if (mode !== 'unlimited' && mode !== 'rotating') {
      const err = new Error('Modo de retención inválido');
      err.statusCode = 400;
      throw err;
    }
    if (mode === 'rotating' && !this.isHistoricalComplete()) {
      const err = new Error(
        'Solo puedes activar el modo rotativo cuando los logs históricos estén completados al 100%.'
      );
      err.statusCode = 409;
      throw err;
    }
    this.settingsRepository?.set('native_logs_retention_mode', mode);
    return this.getRetentionMode();
  }

  getRetentionDays() {
    const days = Number(this.getRetentionDaysFn());
    return Number.isInteger(days) && days >= 1 ? days : 7;
  }

  getCursor(containerName) {
    const safeName = sanitizeContainerName(containerName);
    const row = this.db
      .prepare('SELECT last_log_unix FROM container_log_cursors WHERE container_name = ?')
      .get(safeName);
    return row ? Number(row.last_log_unix) : null;
  }

  setCursor(containerName, containerId, lastLogUnix, startUnix = 0, containerCreatedUnix = 0) {
    const safeName = sanitizeContainerName(containerName);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO container_log_cursors (container_name, container_id, last_log_unix, created_unix, container_created_unix, removed, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?)
         ON CONFLICT(container_name) DO UPDATE SET
           container_id = excluded.container_id,
           last_log_unix = excluded.last_log_unix,
           created_unix = CASE WHEN excluded.created_unix > 0 THEN excluded.created_unix ELSE container_log_cursors.created_unix END,
           container_created_unix = CASE WHEN excluded.container_created_unix > 0 THEN excluded.container_created_unix ELSE container_log_cursors.container_created_unix END,
           removed = 0,
           updated_at = excluded.updated_at`
      )
      .run(
        safeName,
        String(containerId || '').slice(0, 12),
        Math.floor(lastLogUnix),
        Math.floor(startUnix || 0),
        Math.floor(containerCreatedUnix || 0),
        now
      );
  }

  hasDayFile(containerName, dateKey) {
    if (!fs.existsSync(this.logDir)) return false;
    const safeContainer = sanitizeContainerName(containerName);
    const plain = path.resolve(this.logDir, `docker-log-nativo-${safeContainer}-${dateKey}.log`);
    const gz = path.resolve(this.logDir, `docker-log-nativo-${safeContainer}-${dateKey}.log.tar.gz`);
    return fs.existsSync(plain) || fs.existsSync(gz);
  }

  /**
   * Marks containers that no longer exist in Docker as `removed = 1`
   * so admins can see logs can no longer be extracted without blocking 100% completion.
   * Preserves all harvested .log / .tar.gz audit files on disk.
   */
  pruneRemovedContainers(existingNames = []) {
    const valid = new Set(
      Array.from(existingNames || []).map((name) => sanitizeContainerName(name))
    );
    const rows = this.db.prepare('SELECT container_name, removed FROM container_log_cursors').all();
    const updateStmt = this.db.prepare(
      'UPDATE container_log_cursors SET removed = ? WHERE container_name = ?'
    );
    let markedRemoved = 0;
    for (const row of rows) {
      const shouldBeRemoved = valid.has(row.container_name) ? 0 : 1;
      if (Number(row.removed || 0) !== shouldBeRemoved) {
        updateStmt.run(shouldBeRemoved, row.container_name);
        if (shouldBeRemoved === 1) markedRemoved += 1;
      }
    }
    return markedRemoved;
  }

  resetCursors(fromDate = '') {
    if (fromDate && typeof fromDate === 'string') {
      const parsed = Date.parse(fromDate.includes('T') ? fromDate : `${fromDate}T00:00:00.000Z`);
      if (!Number.isNaN(parsed) && parsed > 0) {
        const fromUnix = Math.floor(parsed / 1000);
        const prevStart = this.getStartFromUnix();
        this.settingsRepository?.set('native_logs_start_from_unix', String(fromUnix));
        const nowIso = new Date().toISOString();
        if (prevStart === 0 || fromUnix < prevStart) {
          // Earlier date chosen: rewind cursor to fromUnix so missing days are backfilled (existing day files are skipped)
          this.db
            .prepare(
              `UPDATE container_log_cursors
               SET last_log_unix = ?,
                   created_unix = ?,
                   updated_at = ?`
            )
            .run(fromUnix, fromUnix, nowIso);
        } else {
          // Later date chosen: only advance containers still behind fromUnix
          this.db
            .prepare(
              `UPDATE container_log_cursors
               SET last_log_unix = CASE WHEN last_log_unix < ? THEN ? ELSE last_log_unix END,
                   created_unix = CASE WHEN created_unix < ? THEN ? ELSE created_unix END,
                   updated_at = ?`
            )
            .run(fromUnix, fromUnix, fromUnix, fromUnix, nowIso);
        }
        return;
      }
    }
    this.settingsRepository?.set('native_logs_start_from_unix', '0');
  }

  listCursors() {
    const rows = this.db
      .prepare(
        'SELECT container_name, container_id, last_log_unix, created_unix, container_created_unix, removed, updated_at FROM container_log_cursors ORDER BY removed ASC, container_name ASC'
      )
      .all();
    const nowUnix = Math.floor(Date.now() / 1000);
    const nowIso = new Date(nowUnix * 1000).toISOString();

    return rows.map((r) => {
      const removed = Boolean(r.removed);
      const lastUnix = Number(r.last_log_unix || 0);
      const startUnix = Number(r.created_unix || 0);
      const containerCreatedUnix = Number(r.container_created_unix || 0);
      const lagSeconds = Math.max(0, nowUnix - lastUnix);
      let lagLabel = removed ? 'No existe' : 'Al día';
      if (!removed) {
        const totalDays = Math.floor(lagSeconds / 86400);
        if (totalDays >= 365) {
          const y = Math.floor(totalDays / 365);
          const remDays = totalDays % 365;
          const mo = Math.floor(remDays / 30);
          const d = remDays % 30;
          lagLabel = `${y}a ${mo}mes ${d}d atrás`;
        } else if (totalDays >= 30) {
          const mo = Math.floor(totalDays / 30);
          const d = totalDays % 30;
          lagLabel = `${mo}mes ${d}d atrás`;
        } else if (totalDays >= 1) {
          const h = Math.floor((lagSeconds % 86400) / 3600);
          lagLabel = `${totalDays}d ${h}h atrás`;
        } else if (lagSeconds >= 3600) {
          const h = Math.floor(lagSeconds / 3600);
          const m = Math.floor((lagSeconds % 3600) / 60);
          lagLabel = `${h}h ${m}m atrás`;
        } else if (lagSeconds >= 60) {
          const m = Math.floor(lagSeconds / 60);
          const s = lagSeconds % 60;
          lagLabel = `${m}m ${s}s atrás`;
        } else if (lagSeconds > 10) {
          lagLabel = `${lagSeconds}s atrás`;
        }
      }

      let progressPercent = 100;
      if (startUnix > 0 && nowUnix > startUnix) {
        const rawPct = ((lastUnix - startUnix) / (nowUnix - startUnix)) * 100;
        progressPercent = Number(Math.max(0, Math.min(100, rawPct)).toFixed(1));
      } else if (lagSeconds > 60) {
        progressPercent = 0;
      }

      return {
        containerName: r.container_name,
        containerId: r.container_id,
        removed,
        containerCreatedUnix,
        containerCreatedIso:
          containerCreatedUnix > 0 ? new Date(containerCreatedUnix * 1000).toISOString() : null,
        createdUnix: startUnix,
        createdIso: startUnix > 0 ? new Date(startUnix * 1000).toISOString() : null,
        lastLogUnix: lastUnix,
        lastLogIso: lastUnix > 0 ? new Date(lastUnix * 1000).toISOString() : null,
        nowIso,
        lagSeconds,
        lagLabel,
        progressPercent,
        caughtUp: !removed && lagSeconds <= 60,
        updatedAt: r.updated_at
      };
    });
  }

  writeLines({ hostId, hostName, containerId, containerName, sinceUnix, untilUnix, lines = [] }) {
    if (!Array.isArray(lines) || lines.length === 0) return 0;
    const safeContainer = sanitizeContainerName(containerName);
    const defaultDateKey = formatDateKey(new Date(untilUnix * 1000));
    const auditTime = formatAuditTimestamps(new Date());

    // Group lines by their actual Docker timestamp day (YYYY-MM-DD) so historical backfill creates one file per day
    const byDate = new Map();
    for (const rawLine of lines) {
      const tsMatch = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}/.exec(rawLine);
      const dateKey = tsMatch ? tsMatch[1] : defaultDateKey;
      if (!byDate.has(dateKey)) byDate.set(dateKey, []);
      byDate.get(dateKey).push(
        JSON.stringify({
          timestamp: auditTime.timestamp,
          timestampLocal: auditTime.timestampLocal,
          gmt: auditTime.gmt,
          type: 'docker-log-nativo',
          level: 'info',
          hostId,
          hostName,
          containerId: String(containerId || '').slice(0, 12),
          containerName: safeContainer,
          windowSince: new Date(sinceUnix * 1000).toISOString(),
          windowUntil: new Date(untilUnix * 1000).toISOString(),
          message: rawLine
        })
      );
    }

    for (const [dateKey, serializedLines] of byDate.entries()) {
      const fileName = `docker-log-nativo-${safeContainer}-${dateKey}.log`;
      const filePath = path.resolve(this.logDir, path.basename(fileName));
      if (!filePath.startsWith(this.logDir + path.sep)) {
        continue;
      }
      if (!fs.existsSync(this.logDir)) {
        fs.mkdirSync(this.logDir, { recursive: true });
      }
      fs.appendFileSync(filePath, `${serializedLines.join('\n')}\n`, 'utf8');
    }

    return lines.length;
  }

  listFiles() {
    if (!fs.existsSync(this.logDir)) return [];
    const results = [];
    for (const file of fs.readdirSync(this.logDir)) {
      const safeName = path.basename(file);
      const match = ANY_NATIVE_LOG_PATTERN.exec(safeName);
      if (!match) continue;
      const fullPath = path.resolve(this.logDir, safeName);
      if (!fullPath.startsWith(this.logDir + path.sep)) continue;
      const stat = fs.statSync(fullPath);
      results.push({
        type: 'nativo',
        fileName: safeName,
        date: match[2],
        sizeBytes: stat.size,
        updatedAt: stat.mtime.toISOString()
      });
    }
    return results.sort((a, b) => b.date.localeCompare(a.date) || a.fileName.localeCompare(b.fileName));
  }

  readFile(fileName, { limit = 200 } = {}) {
    const safeName = path.basename(String(fileName || ''));
    if (!ANY_NATIVE_LOG_PATTERN.test(safeName)) return null;
    const fullPath = path.resolve(this.logDir, safeName);
    if (!fullPath.startsWith(this.logDir + path.sep) || !fs.existsSync(fullPath)) {
      return null;
    }
    const raw = safeName.endsWith('.tar.gz')
      ? readTarGzTailUtf8(fullPath, 256 * 1024)
      : readTailUtf8(fullPath, 256 * 1024);
    const lines = raw.split('\n').filter(Boolean);
    const parsed = [];
    for (const line of lines) {
      try {
        parsed.push(JSON.parse(line));
      } catch {
        // ignore malformed line
      }
    }
    return parsed.slice(-Math.max(1, Math.min(500, Number(limit) || 200))).reverse();
  }

  compressPastLogs() {
    if (!fs.existsSync(this.logDir)) return 0;
    const todayKey = formatDateKey(new Date());
    let compressedCount = 0;

    for (const file of fs.readdirSync(this.logDir)) {
      const safeName = path.basename(file);
      const match = PLAIN_NATIVE_LOG_PATTERN.exec(safeName);
      if (!match || match[2] >= todayKey) continue;

      const srcPath = path.resolve(this.logDir, safeName);
      const dstPath = path.resolve(this.logDir, `${safeName}.tar.gz`);
      if (!srcPath.startsWith(this.logDir + path.sep) || !dstPath.startsWith(this.logDir + path.sep)) {
        continue;
      }

      const content = fs.readFileSync(srcPath);
      const archive = buildTarGz([{ name: safeName, content }]);
      fs.writeFileSync(dstPath, archive);
      fs.unlinkSync(srcPath);
      compressedCount += 1;
    }

    this.pruneOldLogs();
    return compressedCount;
  }

  pruneOldLogs() {
    if (!fs.existsSync(this.logDir)) return;
    if (this.getRetentionMode() !== 'rotating' || !this.isHistoricalComplete()) {
      return;
    }
    const retentionDays = this.getRetentionDays();
    const cutoff = new Date();
    cutoff.setUTCHours(0, 0, 0, 0);
    cutoff.setUTCDate(cutoff.getUTCDate() - (retentionDays - 1));

    for (const file of fs.readdirSync(this.logDir)) {
      const safeName = path.basename(file);
      const match = ANY_NATIVE_LOG_PATTERN.exec(safeName);
      if (!match) continue;
      const fileDate = new Date(`${match[2]}T00:00:00.000Z`);
      if (fileDate < cutoff) {
        const fullPath = path.resolve(this.logDir, safeName);
        if (fullPath.startsWith(this.logDir + path.sep) && fs.existsSync(fullPath)) {
          fs.unlinkSync(fullPath);
        }
      }
    }
  }
}
