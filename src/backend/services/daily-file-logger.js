// ESM
import fs from 'node:fs';
import path from 'node:path';
import { buildTarGz, readTarGzTailUtf8 } from './tar-gz.util.js';
import { readTailUtf8 } from './file-tail.util.js';

const PREFIX_PATTERN = /^[a-z0-9-]+$/;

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

/**
 * Standardized base class for daily rotating log files (`<prefix>-YYYY-MM-DD.log`).
 * Extend or instantiate this class for any log domain (health, auth, containers, audit, etc.).
 */
export class DailyFileLogger {
  constructor({ logDir, prefix, getRetentionDays, isEnabled }) {
    if (!PREFIX_PATTERN.test(prefix)) {
      throw new Error(`Invalid log prefix: ${prefix}`);
    }

    this.logDir = path.resolve(logDir);
    this.prefix = prefix;
    this.getRetentionDaysFn = getRetentionDays || (() => 7);
    this.isEnabledFn = typeof isEnabled === 'function' ? isEnabled : () => false;
    this.filePattern = new RegExp(`^${prefix}-(\\d{4}-\\d{2}-\\d{2})\\.log(\\.tar\\.gz)?$`);
    this.plainLogPattern = new RegExp(`^${prefix}-(\\d{4}-\\d{2}-\\d{2})\\.log$`);
    this.lastPruneAt = 0;
  }

  isEnabled() {
    try {
      return Boolean(this.isEnabledFn());
    } catch {
      return false;
    }
  }

  getRetentionDays() {
    const days = Number(this.getRetentionDaysFn());
    return Number.isInteger(days) && days >= 1 ? days : 7;
  }

  getDailyFilePath(date = new Date()) {
    const fileName = `${this.prefix}-${formatDateKey(date)}.log`;
    const resolved = path.resolve(this.logDir, path.basename(fileName));
    if (!resolved.startsWith(this.logDir + path.sep)) {
      throw new Error('Invalid log file path');
    }
    return resolved;
  }

  ensureTodayFile() {
    const filePath = this.getDailyFilePath();
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, '', 'utf8');
    }
  }

  write(level, payload = {}) {
    if (!this.isEnabled()) {
      return null;
    }
    if (!fs.existsSync(this.logDir)) {
      fs.mkdirSync(this.logDir, { recursive: true });
    }
    const auditTime = formatAuditTimestamps(new Date());
    const entry = {
      timestamp: auditTime.timestamp,
      timestampLocal: auditTime.timestampLocal,
      gmt: auditTime.gmt,
      type: this.prefix,
      level: String(level || 'info'),
      ...payload
    };

    const filePath = this.getDailyFilePath();
    fs.appendFileSync(filePath, `${JSON.stringify(entry)}\n`, 'utf8');
    const nowMs = Date.now();
    if (nowMs - this.lastPruneAt > 3600000) {
      this.lastPruneAt = nowMs;
      this.pruneOldLogs();
    }
    return entry;
  }

  info(payload) {
    return this.write('info', payload);
  }

  warn(payload) {
    return this.write('warn', payload);
  }

  error(payload) {
    return this.write('error', payload);
  }

  /**
   * Compresses all uncompressed `<prefix>-YYYY-MM-DD.log` files from previous days into `.log.tar.gz`
   * and removes the original `.log` file.
   */
  compressPastLogs() {
    if (!fs.existsSync(this.logDir)) return 0;
    const todayKey = formatDateKey(new Date());
    const files = fs.readdirSync(this.logDir);
    let compressedCount = 0;

    for (const file of files) {
      const safeName = path.basename(file);
      const match = this.plainLogPattern.exec(safeName);
      if (!match) continue;
      if (match[1] >= todayKey) continue;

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
    const retentionDays = this.getRetentionDays();
    const cutoff = new Date();
    cutoff.setUTCHours(0, 0, 0, 0);
    cutoff.setUTCDate(cutoff.getUTCDate() - (retentionDays - 1));

    const files = fs.readdirSync(this.logDir);
    for (const file of files) {
      const safeName = path.basename(file);
      const match = this.filePattern.exec(safeName);
      if (!match) continue;

      const fileDate = new Date(`${match[1]}T00:00:00.000Z`);
      if (fileDate < cutoff) {
        const fullPath = path.resolve(this.logDir, safeName);
        if (fullPath.startsWith(this.logDir + path.sep)) {
          fs.unlinkSync(fullPath);
        }
      }
    }
  }

  read({ filterFn, limit = 50 } = {}) {
    if (!fs.existsSync(this.logDir)) return [];
    const safeLimit = Math.min(Math.max(1, Number(limit) || 50), 200);
    const files = fs
      .readdirSync(this.logDir)
      .map((f) => path.basename(f))
      .filter((f) => this.filePattern.test(f))
      .sort()
      .reverse();

    const entries = [];
    for (const file of files) {
      if (entries.length >= safeLimit) break;
      const fullPath = path.resolve(this.logDir, file);
      if (!fullPath.startsWith(this.logDir + path.sep)) continue;

      const raw = readTailUtf8(fullPath, 256 * 1024);
      const lines = raw.trim().split('\n').filter(Boolean).reverse();
      for (const line of lines) {
        if (entries.length >= safeLimit) break;
        try {
          const parsed = JSON.parse(line);
          if (filterFn && !filterFn(parsed)) continue;
          entries.push(parsed);
        } catch {
          // Skip malformed lines
        }
      }
    }

    return entries;
  }

  listFiles() {
    if (!fs.existsSync(this.logDir)) return [];
    const files = fs
      .readdirSync(this.logDir)
      .map((f) => path.basename(f))
      .filter((f) => this.filePattern.test(f))
      .sort()
      .reverse();

    return files.map((fileName) => {
      const match = this.filePattern.exec(fileName);
      const fullPath = path.resolve(this.logDir, fileName);
      const stat = fs.statSync(fullPath);
      return {
        fileName,
        type: this.prefix,
        date: match ? match[1] : '',
        sizeBytes: stat.size,
        updatedAt: stat.mtime.toISOString()
      };
    });
  }

  readFile(fileName, { limit = 200 } = {}) {
    const safeName = path.basename(String(fileName || ''));
    if (!this.filePattern.test(safeName)) {
      return null;
    }

    const fullPath = path.resolve(this.logDir, safeName);
    if (!fullPath.startsWith(this.logDir + path.sep) || !fs.existsSync(fullPath)) {
      return null;
    }

    const safeLimit = Math.min(Math.max(1, Number(limit) || 200), 500);
    const raw = safeName.endsWith('.tar.gz')
      ? readTarGzTailUtf8(fullPath, 256 * 1024)
      : readTailUtf8(fullPath, 256 * 1024);
    const lines = raw.trim().split('\n').filter(Boolean).reverse();
    const entries = [];

    for (const line of lines) {
      if (entries.length >= safeLimit) break;
      try {
        entries.push(JSON.parse(line));
      } catch {
        // Skip malformed lines
      }
    }

    return entries;
  }
}
