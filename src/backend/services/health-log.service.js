// ESM
import fs from 'node:fs';
import path from 'node:path';

const LOG_FILE_PATTERN = /^host-health-(\d{4}-\d{2}-\d{2})\.jsonl$/;

function formatDateKey(date = new Date()) {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export class HealthLogService {
  constructor({ logDir, settingsRepository }) {
    this.logDir = path.resolve(logDir);
    this.settingsRepository = settingsRepository;
    if (!fs.existsSync(this.logDir)) {
      fs.mkdirSync(this.logDir, { recursive: true });
    }
  }

  getRetentionDays() {
    return this.settingsRepository.getRetentionDays();
  }

  setRetentionDays(days) {
    const updated = this.settingsRepository.setRetentionDays(days);
    this.pruneOldLogs();
    return updated;
  }

  #getDailyFilePath(date = new Date()) {
    const fileName = `host-health-${formatDateKey(date)}.jsonl`;
    const resolved = path.resolve(this.logDir, path.basename(fileName));
    if (!resolved.startsWith(this.logDir + path.sep)) {
      throw new Error('Invalid log file path');
    }
    return resolved;
  }

  writeEntry({ hostId, hostName, endpoint, status, message = '', source = 'scheduler' }) {
    const entry = {
      timestamp: new Date().toISOString(),
      hostId: String(hostId),
      hostName: String(hostName),
      endpoint: String(endpoint),
      status: status === 'connected' ? 'connected' : 'disconnected',
      message: String(message || ''),
      source: String(source)
    };

    const filePath = this.#getDailyFilePath();
    fs.appendFileSync(filePath, `${JSON.stringify(entry)}\n`, 'utf8');
    this.pruneOldLogs();
    return entry;
  }

  pruneOldLogs() {
    const retentionDays = this.getRetentionDays();
    const cutoff = new Date();
    cutoff.setUTCHours(0, 0, 0, 0);
    cutoff.setUTCDate(cutoff.getUTCDate() - (retentionDays - 1));

    const files = fs.readdirSync(this.logDir);
    for (const file of files) {
      const safeName = path.basename(file);
      const match = LOG_FILE_PATTERN.exec(safeName);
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

  readLogs({ hostId, limit = 50 } = {}) {
    const safeLimit = Math.min(Math.max(1, Number(limit) || 50), 200);
    const files = fs
      .readdirSync(this.logDir)
      .map((f) => path.basename(f))
      .filter((f) => LOG_FILE_PATTERN.test(f))
      .sort()
      .reverse(); // Newest day first

    const entries = [];
    for (const file of files) {
      if (entries.length >= safeLimit) break;
      const fullPath = path.resolve(this.logDir, file);
      if (!fullPath.startsWith(this.logDir + path.sep)) continue;

      const raw = fs.readFileSync(fullPath, 'utf8');
      const lines = raw.trim().split('\n').filter(Boolean).reverse();
      for (const line of lines) {
        if (entries.length >= safeLimit) break;
        try {
          const parsed = JSON.parse(line);
          if (hostId && parsed.hostId !== hostId) continue;
          entries.push(parsed);
        } catch {
          // Skip malformed log lines
        }
      }
    }

    return entries;
  }
}
