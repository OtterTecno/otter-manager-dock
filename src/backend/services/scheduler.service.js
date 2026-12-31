// ESM
import {
  HOST_HEALTH_JOB_ID,
  LOG_ROTATION_JOB_ID,
  CONTAINER_STATS_JOB_ID,
  CONTAINER_STATS_STREAM_JOB_ID,
  CONTAINER_NATIVE_LOGS_JOB_ID
} from '../repositories/job.repository.js';
import {
  fetchDockerHostInfo,
  fetchDockerContainers,
  fetchDockerContainerStats,
  fetchDockerContainerLogsRange,
  openDockerContainerStatsStream
} from './docker-client.service.js';

export class SchedulerService {
  constructor({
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
    this.jobRepository = jobRepository;
    this.hostRepository = hostRepository;
    this.healthLogService = healthLogService;
    this.cronLogService = cronLogService;
    this.containerStatsLogService = containerStatsLogService;
    this.containerNativeLogService = containerNativeLogService;
    this.loggers = loggers;
    this.logger = logger;
    this.onHostsChecked = onHostsChecked;
    this.masterTimer = null;
    this.jobsCache = new Map();
    this.nextRunAt = new Map();
    this.running = new Set();
    this.statsStreamClosers = [];
  }

  async listJobs() {
    const jobs = await this.jobRepository.findAll();
    return jobs.map((j) => ({
      ...j,
      nextRunAt: this.nextRunAt.has(j.id) ? new Date(this.nextRunAt.get(j.id)).toISOString() : null
    }));
  }

  async startAllEnabled() {
    // Immediately compress any leftover past-day plain .log files so only today's logs stay uncompressed
    for (const l of this.loggers) {
      if (typeof l.compressPastLogs === 'function') {
        try {
          l.compressPastLogs();
        } catch {
          // ignore startup compression errors
        }
      }
    }

    const jobs = await this.jobRepository.findAll();
    for (const job of jobs) {
      this.jobsCache.set(job.id, job);
      if (job.enabled) {
        this.#registerJob(job);
      }
    }
    this.#ensureMasterLoop();
  }

  stopAll() {
    if (this.masterTimer) {
      clearInterval(this.masterTimer);
      this.masterTimer = null;
    }
    this.nextRunAt.clear();
    this.jobsCache.clear();
    this.#stopStatsStream();
  }

  #ensureMasterLoop() {
    if (this.masterTimer) return;
    // Single unified cron tick loop (checks all enabled jobs via conditions)
    this.masterTimer = setInterval(() => {
      const now = Date.now();
      for (const job of this.jobsCache.values()) {
        if (!job.enabled || job.id === CONTAINER_STATS_STREAM_JOB_ID) continue;
        if (this.running.has(job.id)) continue;
        const dueAt = this.nextRunAt.get(job.id);
        if (!dueAt || now < dueAt) continue;

        this.#computeNextRun(job);
        this.runJobNow(job.id, 'schedule').catch((err) => {
          this.logger?.error({ err, jobId: job.id }, 'Scheduled job execution failed');
        });
      }
    }, 1000);
    this.masterTimer.unref?.();
  }

  #computeNextRun(job) {
    if (job.id === LOG_ROTATION_JOB_ID) {
      const [hhStr, mmStr] = String(job.scheduleTime || '00:00').split(':');
      const targetH = Number.isInteger(Number(hhStr)) ? Number(hhStr) : 0;
      const targetM = Number.isInteger(Number(mmStr)) ? Number(mmStr) : 0;
      const now = new Date();
      const nextRun = new Date(now);
      nextRun.setHours(targetH, targetM, 0, 0);
      if (nextRun.getTime() <= now.getTime()) {
        nextRun.setDate(nextRun.getDate() + 1);
      }
      this.nextRunAt.set(job.id, nextRun.getTime());
      return;
    }

    const intervalMs = Math.max(1, Number(job.intervalSeconds || 30)) * 1000;
    this.nextRunAt.set(job.id, Date.now() + intervalMs);
  }

  #registerJob(job) {
    this.jobsCache.set(job.id, job);
    if (!job.enabled) {
      this.#clearJob(job.id);
      return;
    }
    if (job.id === CONTAINER_STATS_STREAM_JOB_ID) {
      this.#startStatsStream(job).catch(() => {});
      return;
    }
    this.#computeNextRun(job);
    this.#ensureMasterLoop();
  }

  #clearJob(jobId) {
    if (jobId === CONTAINER_STATS_STREAM_JOB_ID) {
      this.#stopStatsStream();
    }
    this.nextRunAt.delete(jobId);
  }

  #stopStatsStream() {
    for (const closeFn of this.statsStreamClosers) {
      try {
        closeFn();
      } catch {
        // ignore
      }
    }
    this.statsStreamClosers = [];
  }

  async #startStatsStream(job) {
    this.#stopStatsStream();
    if (!job.enabled) return;

    try {
      const hosts = await this.hostRepository.findAll();
      const connectedHosts = hosts.filter((h) => h.status === 'connected');
      let count = 0;

      for (const host of connectedHosts) {
        const containers = await fetchDockerContainers(host);
        const running = containers.filter((c) => c.status === 'running');
        for (const c of running) {
          const closeFn = openDockerContainerStatsStream(
            host,
            c.id,
            (frame) => {
              this.containerStatsLogService?.writeSnapshot({
                hostId: host.id,
                hostName: host.name,
                containerId: c.id,
                containerName: c.name,
                stats: frame
              });
            },
            () => {}
          );
          this.statsStreamClosers.push(closeFn);
          count += 1;
        }
      }

      const msg = `Stream activo en ${count} contenedor(es) → config/log/conteiner_log/`;
      await this.jobRepository.recordRun(job.id, { status: 'ok', message: msg });
      this.cronLogService?.writeExecution({
        jobId: job.id,
        jobName: job.name,
        status: 'ok',
        message: msg,
        durationMs: 0,
        trigger: 'stream'
      });
    } catch (err) {
      await this.jobRepository.recordRun(job.id, {
        status: 'error',
        message: err.message || 'Error iniciando stream'
      });
    }
  }

  async updateJob(id, { enabled, intervalSeconds, scheduleTime }) {
    const updated = await this.jobRepository.updateConfig(id, {
      enabled,
      intervalSeconds,
      scheduleTime
    });
    if (!updated) return null;

    if (updated.enabled) {
      this.#registerJob(updated);
    } else {
      this.jobsCache.set(updated.id, updated);
      this.#clearJob(updated.id);
    }

    return updated;
  }

  async runJobNow(id, trigger = 'manual') {
    const job = await this.jobRepository.findById(id);
    if (!job) return null;

    if (this.running.has(id)) {
      return job;
    }

    this.running.add(id);
    const startedAt = Date.now();
    try {
      if (id === HOST_HEALTH_JOB_ID) {
        const message = await this.#runHostHealthCheck();
        const updated = await this.jobRepository.recordRun(id, { status: 'ok', message });
        this.cronLogService?.writeExecution({
          jobId: job.id,
          jobName: job.name,
          status: 'ok',
          message,
          durationMs: Date.now() - startedAt,
          trigger
        });
        if (this.onHostsChecked) {
          Promise.resolve(this.onHostsChecked()).catch(() => { });
        }
        return updated;
      }

      if (id === LOG_ROTATION_JOB_ID) {
        let compressedTotal = 0;
        for (const l of this.loggers) {
          if (typeof l.compressPastLogs === 'function') {
            compressedTotal += l.compressPastLogs();
          }
        }
        const message =
          compressedTotal > 0
            ? `${compressedTotal} archivo(s) de log comprimidos a .tar.gz`
            : 'Sin logs pendientes de compresión';
        const updated = await this.jobRepository.recordRun(id, { status: 'ok', message });
        this.cronLogService?.writeExecution({
          jobId: job.id,
          jobName: job.name,
          status: 'ok',
          message,
          durationMs: Date.now() - startedAt,
          trigger
        });
        return updated;
      }

      if (id === CONTAINER_STATS_JOB_ID) {
        const message = await this.#runContainerStatsMonitor();
        const updated = await this.jobRepository.recordRun(id, { status: 'ok', message });
        this.cronLogService?.writeExecution({
          jobId: job.id,
          jobName: job.name,
          status: 'ok',
          message,
          durationMs: Date.now() - startedAt,
          trigger
        });
        return updated;
      }

      if (id === CONTAINER_NATIVE_LOGS_JOB_ID) {
        const { message, needsCatchup } = await this.#runContainerNativeLogsHarvester(job);
        const updated = await this.jobRepository.recordRun(id, { status: 'ok', message });
        this.cronLogService?.writeExecution({
          jobId: job.id,
          jobName: job.name,
          status: 'ok',
          message,
          durationMs: Date.now() - startedAt,
          trigger
        });
        if (needsCatchup && updated?.enabled) {
          this.nextRunAt.set(CONTAINER_NATIVE_LOGS_JOB_ID, Date.now() + 20000);
        }
        if (this.onHostsChecked) {
          Promise.resolve(this.onHostsChecked()).catch(() => {});
        }
        return updated;
      }

      const errorMsg = `Handler no implementado para ${id}`;
      this.cronLogService?.writeExecution({
        jobId: job.id,
        jobName: job.name,
        status: 'error',
        message: errorMsg,
        durationMs: Date.now() - startedAt,
        trigger
      });
      return await this.jobRepository.recordRun(id, {
        status: 'error',
        message: errorMsg
      });
    } catch (err) {
      const errorMsg = err.message || 'Error ejecutando proceso';
      this.cronLogService?.writeExecution({
        jobId: job.id,
        jobName: job.name,
        status: 'error',
        message: errorMsg,
        durationMs: Date.now() - startedAt,
        trigger
      });
      return await this.jobRepository.recordRun(id, {
        status: 'error',
        message: errorMsg
      });
    } finally {
      this.running.delete(id);
    }
  }

  async #runContainerNativeLogsHarvester(job) {
    const hosts = await this.hostRepository.findAll();
    const connectedHosts = hosts.filter((h) => h.status === 'connected');
    if (connectedHosts.length === 0) {
      return { message: 'Sin hosts conectados para extraer docker logs', needsCatchup: false };
    }

    const windowSec = Math.max(60, Number(job.intervalSeconds || 300));
    const nowUnix = Math.floor(Date.now() / 1000);
    let totalLines = 0;
    let processedContainers = 0;
    let needsCatchup = false;
    const existingContainerNames = new Set();
    let queriedAnyHost = false;

    for (const host of connectedHosts) {
      const containers = await fetchDockerContainers(host);
      queriedAnyHost = true;
      for (const c of containers) {
        existingContainerNames.add(c.name);
        try {
          let sinceUnix = this.containerNativeLogService?.getCursor(c.name);
          const startFromUnix = this.containerNativeLogService?.getStartFromUnix() || 0;
          const baselineUnix = Math.max(c.createdUnix || 0, startFromUnix);
          if (sinceUnix === null || sinceUnix === undefined) {
            // Check existing logs on disk so we never re-extract already harvested ranges
            const existingOnDiskUnix = this.containerNativeLogService?.getLatestLoggedUnix(c.name) || 0;
            const effectiveStart = Math.max(baselineUnix, existingOnDiskUnix);
            sinceUnix = effectiveStart > 0 ? effectiveStart : nowUnix - windowSec;
          }

          if (sinceUnix >= nowUnix) continue;

          // Fast-forward immediately past any full past days that already have a log file on disk
          const todayDay = new Date(nowUnix * 1000).toISOString().slice(0, 10);
          while (nowUnix - sinceUnix > 86400) {
            const sliceDay = new Date(sinceUnix * 1000).toISOString().slice(0, 10);
            if (sliceDay >= todayDay || !this.containerNativeLogService?.hasDayFile(c.name, sliceDay)) {
              break;
            }
            sinceUnix = Math.min(nowUnix, sinceUnix + 86400);
          }

          if (sinceUnix >= nowUnix) {
            this.containerNativeLogService?.setCursor(
              c.name,
              c.id,
              nowUnix,
              baselineUnix || c.createdUnix || 0,
              c.createdUnix || 0
            );
            processedContainers += 1;
            continue;
          }

          // Adaptive catch-up window: 1 day/tick when >1d behind, 1 hour/tick when >1h behind, normal window when near real-time
          const lagSec = nowUnix - sinceUnix;
          const stepSec = lagSec > 86400 ? 86400 : lagSec > 3600 ? 3600 : windowSec;
          const untilUnix = Math.min(nowUnix, sinceUnix + stepSec);
          if (untilUnix < nowUnix) {
            needsCatchup = true;
          }

          const lines = await fetchDockerContainerLogsRange(host, c.id, {
            since: sinceUnix,
            until: untilUnix
          });

          const written = this.containerNativeLogService?.writeLines({
            hostId: host.id,
            hostName: host.name,
            containerId: c.id,
            containerName: c.name,
            sinceUnix,
            untilUnix,
            lines
          }) || 0;

          this.containerNativeLogService?.setCursor(c.name, c.id, untilUnix, baselineUnix || c.createdUnix || 0, c.createdUnix || 0);
          totalLines += written;
          processedContainers += 1;
        } catch {
          // Skip transient container log errors
        }
      }
    }

    // Remove stale cursors for containers that no longer exist in Docker (keeps disk logs intact)
    if (queriedAnyHost) {
      try {
        this.containerNativeLogService?.pruneRemovedContainers(existingContainerNames);
      } catch {
        // ignore
      }
    }

    // Immediately compress any past-day native logs so only today's active file stays in plain text
    try {
      this.containerNativeLogService?.compressPastLogs();
    } catch {
      // ignore
    }

    const suffix = needsCatchup ? ' (catch-up automático en 20s)' : ' (al día)';
    return {
      message: `${processedContainers} contenedor(es), ${totalLines} línea(s) guardadas${suffix}`,
      needsCatchup
    };
  }

  async #runContainerStatsMonitor() {
    const hosts = await this.hostRepository.findAll();
    const connectedHosts = hosts.filter((h) => h.status === 'connected');
    if (connectedHosts.length === 0) {
      return 'Sin hosts conectados para monitorear';
    }

    let monitored = 0;
    for (const host of connectedHosts) {
      const containers = await fetchDockerContainers(host);
      const running = containers.filter((c) => c.status === 'running');
      for (const c of running) {
        try {
          const stats = await fetchDockerContainerStats(host, c.id);
          this.containerStatsLogService?.writeSnapshot({
            hostId: host.id,
            hostName: host.name,
            containerId: c.id,
            containerName: c.name,
            stats
          });
          monitored += 1;
        } catch {
          // Skip transient container stat errors
        }
      }
    }

    return `${monitored} contenedor(es) monitoreados (docker stats)`;
  }

  async #runHostHealthCheck() {
    const hosts = await this.hostRepository.findAll();
    if (hosts.length === 0) {
      return '0 hosts registrados';
    }

    let online = 0;
    let offline = 0;

    await Promise.all(
      hosts.map(async (host) => {
        const endpoint = `${host.protocol}://${host.host}${host.port ? `:${host.port}` : ''}`;
        try {
          const info = await fetchDockerHostInfo(host, 2500);
          await this.hostRepository.updateStatus(host.id, 'connected');
          this.healthLogService?.writeEntry({
            hostId: host.id,
            hostName: host.name,
            endpoint,
            status: 'connected',
            level: 'info',
            message: `Conectado correctamente (${info.cpus} CPU, ${info.memTotal})`,
            source: 'scheduler'
          });
          online += 1;
        } catch (err) {
          const isDisconnect =
            /ECONNREFUSED|ENOENT|EHOSTUNREACH|ETIMEDOUT|Tiempo de espera|No se pudo conectar/i.test(
              err.message || ''
            );
          await this.hostRepository.updateStatus(host.id, 'disconnected');
          this.healthLogService?.writeEntry({
            hostId: host.id,
            hostName: host.name,
            endpoint,
            status: isDisconnect ? 'disconnected' : 'error',
            level: isDisconnect ? 'warn' : 'error',
            message: err.message || 'Sin respuesta',
            source: 'scheduler'
          });
          offline += 1;
        }
      })
    );

    return `${online}/${hosts.length} conectados (${offline} desconectados)`;
  }
}
