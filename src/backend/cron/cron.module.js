// ESM
import {
  HOST_HEALTH_JOB_ID,
  LOG_ROTATION_JOB_ID,
  CONTAINER_STATS_JOB_ID
} from '../repositories/job.repository.js';
import { SchedulerService } from '../services/scheduler.service.js';

/**
 * Centralized Cron Module.
 * Registers and manages all scheduled background jobs in a single module:
 *  1. Host Health Check (`job-host-health-check`) — interval-based
 *  2. Daily Log Rotation & .tar.gz Compression (`job-log-rotation-compress`) — daily at configured HH:MM
 *  3. Docker Container Stats Monitor (`job-container-stats-monitor`) — interval-based, logs to `conteiner_log/`
 */
export function createCronModule({
  jobRepository,
  hostRepository,
  healthLogService,
  cronLogService,
  containerStatsLogService,
  containerNativeLogService,
  loggers = [],
  logger,
  onHostsChecked
}) {
  const scheduler = new SchedulerService({
    jobRepository,
    hostRepository,
    healthLogService,
    cronLogService,
    containerStatsLogService,
    containerNativeLogService,
    loggers,
    logger,
    onHostsChecked
  });

  return {
    jobIds: {
      HOST_HEALTH: HOST_HEALTH_JOB_ID,
      LOG_ROTATION: LOG_ROTATION_JOB_ID,
      CONTAINER_STATS: CONTAINER_STATS_JOB_ID
    },
    scheduler,
    start: () => scheduler.startAllEnabled(),
    stop: () => scheduler.stopAll()
  };
}
