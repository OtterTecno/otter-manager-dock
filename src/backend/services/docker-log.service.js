// ESM
import { DailyFileLogger } from './daily-file-logger.js';

export class DockerLogService extends DailyFileLogger {
  constructor({ logDir, settingsRepository }) {
    super({
      logDir,
      prefix: 'docker',
      getRetentionDays: () => settingsRepository.getRetentionDays()
    });
  }

  writeAction({
    level = 'info',
    action,
    user = 'unknown',
    hostName = '',
    endpoint = '',
    containerId = '',
    message = ''
  }) {
    return this.write(level, {
      action: String(action),
      user: String(user || 'unknown'),
      hostName: String(hostName),
      endpoint: String(endpoint),
      containerId: String(containerId).slice(0, 12),
      message: String(message || ''),
      source: 'docker'
    });
  }
}
