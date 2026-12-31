// ESM
import { DailyFileLogger } from './daily-file-logger.js';

export class CronLogService extends DailyFileLogger {
  constructor({ logDir, settingsRepository }) {
    super({
      logDir,
      prefix: 'cron',
      getRetentionDays: () => settingsRepository.getRetentionDays(),
      isEnabled: () => settingsRepository?.get('log_enabled_cron', 'false') === 'true'
    });
  }

  writeExecution({ jobId, jobName, status, message, durationMs = 0, trigger = 'schedule' }) {
    const isOk = status === 'ok';
    const level = isOk ? 'info' : 'error';
    return this.write(level, {
      task: `${jobName} (${jobId})`,
      jobId: String(jobId),
      jobName: String(jobName),
      status: isOk ? 'ok' : 'error',
      message: isOk ? 'Se ejecutó correctamente' : `Error: ${message || 'Error desconocido'}`,
      durationMs: Number(durationMs),
      source: String(trigger)
    });
  }
}
