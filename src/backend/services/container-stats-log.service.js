// ESM
import path from 'node:path';
import { DailyFileLogger } from './daily-file-logger.js';

/**
 * Daily rotating log for Docker container stats (`config/log/conteiner_log/container-stats-YYYY-MM-DD.log`).
 */
export class ContainerStatsLogService extends DailyFileLogger {
  constructor({ logDir, settingsRepository }) {
    super({
      logDir: path.join(logDir, 'conteiner_log'),
      prefix: 'container-stats',
      getRetentionDays: () => settingsRepository.getRetentionDays()
    });
  }

  writeSnapshot({ hostId, hostName, containerId, containerName, stats }) {
    return this.info({
      hostId,
      hostName,
      containerId: String(containerId || '').slice(0, 12),
      containerName,
      cpuPercent: stats.cpuPercent,
      memoryPercent: stats.memoryPercent,
      memoryUsage: stats.memoryUsage,
      memoryLimit: stats.memoryLimit,
      netRx: stats.netRx,
      netTx: stats.netTx,
      blockRead: stats.blockRead,
      blockWrite: stats.blockWrite,
      pids: stats.pids,
      message: `${containerName} | CPU ${stats.cpuPercent}% | RAM ${stats.memoryPercent}% (${stats.memoryUsage}/${stats.memoryLimit}) | NET ${stats.netRx}/${stats.netTx}`
    });
  }
}
