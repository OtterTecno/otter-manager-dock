// ESM
import { DailyFileLogger } from './daily-file-logger.js';

export class AuditLogService extends DailyFileLogger {
  constructor({ logDir, settingsRepository }) {
    super({
      logDir,
      prefix: 'app',
      getRetentionDays: () => settingsRepository.getRetentionDays(),
      isEnabled: () => settingsRepository?.get('log_enabled_app', 'false') === 'true'
    });
  }

  writeAudit({ level = 'info', action, user = 'anonymous', ip = '', message = '' }) {
    return this.write(level, {
      action: String(action),
      user: String(user || 'anonymous'),
      ip: String(ip || ''),
      message: String(message || ''),
      source: 'audit'
    });
  }
}
