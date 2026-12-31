// ESM
import fs from 'node:fs';
import path from 'node:path';
import { buildTarGz, readTarGzTailUtf8 } from './tar-gz.util.js';
import { readTailUtf8 } from './file-tail.util.js';

const ANY_CONTAINER_LOG_PATTERN = /^([a-zA-Z0-9._-]+)-(\d{4}-\d{2}-\d{2})\.log(\.tar\.gz)?$/;
const PLAIN_CONTAINER_LOG_PATTERN = /^([a-zA-Z0-9._-]+)-(\d{4}-\d{2}-\d{2})\.log$/;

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
    .slice(0, 80);
  return cleaned || 'unknown';
}

/**
 * Per-container daily rotating stats logger:
 * writes `config/log/conteiner_log/<containerName>-YYYY-MM-DD.log`.
 */
export class ContainerStatsLogService {
  constructor({ logDir, settingsRepository }) {
    this.logDir = path.resolve(logDir, 'conteiner_log');
    this.prefix = 'container-stats';
    this.settingsRepository = settingsRepository;
    this.getRetentionDaysFn = () => settingsRepository.getRetentionDays();
    this.lastMetricsByContainer = new Map();

    if (!fs.existsSync(this.logDir)) {
      fs.mkdirSync(this.logDir, { recursive: true });
    }
  }

  getTolerances() {
    const cpuPercent = Number(this.settingsRepository?.get('stats_tolerance_cpu_pct', '5'));
    const memoryMb = Number(this.settingsRepository?.get('stats_tolerance_mem_mb', '10'));
    const networkKb = Number(this.settingsRepository?.get('stats_tolerance_net_kb', '100'));
    return {
      cpuPercent: Number.isFinite(cpuPercent) && cpuPercent >= 0 ? cpuPercent : 5,
      memoryMb: Number.isFinite(memoryMb) && memoryMb >= 0 ? memoryMb : 10,
      networkKb: Number.isFinite(networkKb) && networkKb >= 0 ? networkKb : 100
    };
  }

  setTolerances({ cpuPercent, memoryMb, networkKb }) {
    if (typeof cpuPercent === 'number' && Number.isFinite(cpuPercent) && cpuPercent >= 0) {
      this.settingsRepository?.set('stats_tolerance_cpu_pct', String(cpuPercent));
    }
    if (typeof memoryMb === 'number' && Number.isFinite(memoryMb) && memoryMb >= 0) {
      this.settingsRepository?.set('stats_tolerance_mem_mb', String(memoryMb));
    }
    if (typeof networkKb === 'number' && Number.isFinite(networkKb) && networkKb >= 0) {
      this.settingsRepository?.set('stats_tolerance_net_kb', String(networkKb));
    }
    return this.getTolerances();
  }

  getRetentionDays() {
    const days = Number(this.getRetentionDaysFn());
    return Number.isInteger(days) && days >= 1 ? days : 7;
  }

  writeSnapshot({ hostId, hostName, containerId, containerName, stats }) {
    const safeContainer = sanitizeContainerName(containerName);
    const dateKey = formatDateKey(new Date());
    const cpu = Number(stats.cpuPercent || 0);
    const memMb = Number(stats.memoryUsedMb || 0);
    const netKb = Number(stats.networkTotalKb || 0);

    const cacheKey = `${safeContainer}:${dateKey}`;
    if (this.lastMetricsByContainer.size > 200) {
      for (const k of this.lastMetricsByContainer.keys()) {
        if (!k.endsWith(`:${dateKey}`)) this.lastMetricsByContainer.delete(k);
      }
    }
    const prev = this.lastMetricsByContainer.get(cacheKey);
    if (prev) {
      const tol = this.getTolerances();
      const cpuChanged = Math.abs(cpu - prev.cpu) >= tol.cpuPercent;
      const memChanged = Math.abs(memMb - prev.memMb) >= tol.memoryMb;
      const netChanged = Math.abs(netKb - prev.netKb) >= tol.networkKb;
      if (!cpuChanged && !memChanged && !netChanged) {
        return null;
      }
    }
    this.lastMetricsByContainer.set(cacheKey, { cpu, memMb, netKb });

    const auditTime = formatAuditTimestamps(new Date());
    const entry = {
      timestamp: auditTime.timestamp,
      timestampLocal: auditTime.timestampLocal,
      gmt: auditTime.gmt,
      type: 'container-stats',
      level: 'info',
      hostId,
      hostName,
      containerId: String(containerId || '').slice(0, 12),
      containerName: safeContainer,
      cpuPercent: stats.cpuPercent,
      memoryPercent: stats.memoryPercent,
      memoryUsed: stats.memoryUsed,
      memoryLimit: stats.memoryLimit,
      networkRx: stats.networkRx,
      networkTx: stats.networkTx,
      diskRead: stats.diskRead,
      diskWrite: stats.diskWrite,
      pids: stats.pids,
      message: `${safeContainer} | CPU ${stats.cpuPercent}% | RAM ${stats.memoryPercent}% (${stats.memoryUsed}/${stats.memoryLimit}) | NET ${stats.networkRx}/${stats.networkTx}`
    };

    const fileName = `${safeContainer}-${dateKey}.log`;
    const filePath = path.resolve(this.logDir, path.basename(fileName));
    if (!filePath.startsWith(this.logDir + path.sep)) {
      throw new Error('Invalid container stats log path');
    }

    fs.appendFileSync(filePath, `${JSON.stringify(entry)}\n`, 'utf8');
    return entry;
  }

  listFiles() {
    if (!fs.existsSync(this.logDir)) return [];
    const results = [];
    for (const file of fs.readdirSync(this.logDir)) {
      const safeName = path.basename(file);
      const match = ANY_CONTAINER_LOG_PATTERN.exec(safeName);
      if (!match) continue;
      const fullPath = path.resolve(this.logDir, safeName);
      if (!fullPath.startsWith(this.logDir + path.sep)) continue;
      const stat = fs.statSync(fullPath);
      results.push({
        type: 'stats',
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
    if (!ANY_CONTAINER_LOG_PATTERN.test(safeName)) return null;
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
      const match = PLAIN_CONTAINER_LOG_PATTERN.exec(safeName);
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
    const retentionDays = this.getRetentionDays();
    const cutoff = new Date();
    cutoff.setUTCHours(0, 0, 0, 0);
    cutoff.setUTCDate(cutoff.getUTCDate() - (retentionDays - 1));

    for (const file of fs.readdirSync(this.logDir)) {
      const safeName = path.basename(file);
      const match = ANY_CONTAINER_LOG_PATTERN.exec(safeName);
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
