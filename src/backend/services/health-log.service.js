// ESM
import { DailyFileLogger } from './daily-file-logger.js';

export class HealthLogService extends DailyFileLogger {
  constructor({ logDir, settingsRepository }) {
    super({
      logDir,
      prefix: 'health',
      getRetentionDays: () => settingsRepository.getRetentionDays(),
      isEnabled: () => settingsRepository?.get('log_enabled_health', 'false') === 'true'
    });
    this.settingsRepository = settingsRepository;
  }

  setRetentionDays(days) {
    const updated = this.settingsRepository.setRetentionDays(days);
    this.pruneOldLogs();
    return updated;
  }

  writeEntry({ hostId, hostName, endpoint, status, level, message = '', source = 'scheduler' }) {
    const normalizedStatus =
      status === 'connected' ? 'connected' : status === 'error' ? 'error' : 'disconnected';
    const resolvedLevel =
      level ||
      (normalizedStatus === 'connected'
        ? 'info'
        : normalizedStatus === 'error'
          ? 'error'
          : 'warn');

    return this.write(resolvedLevel, {
      hostId: String(hostId),
      hostName: String(hostName),
      endpoint: String(endpoint),
      status: normalizedStatus,
      message: String(message || ''),
      source: String(source)
    });
  }

  readLogs({ hostId, limit = 50 } = {}) {
    return this.read({
      limit,
      filterFn: hostId ? (entry) => entry.hostId === hostId : undefined
    });
  }
}
