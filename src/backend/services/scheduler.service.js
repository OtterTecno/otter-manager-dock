// ESM
import {
  HOST_HEALTH_JOB_ID,
  LOG_ROTATION_JOB_ID,
  CONTAINER_STATS_JOB_ID,
  CONTAINER_STATS_STREAM_JOB_ID
} from '../repositories/job.repository.js';
import {
  fetchDockerHostInfo,
  fetchDockerContainers,
  fetchDockerContainerStats,
  openDockerContainerStatsStream
} from './docker-client.service.js';

export class SchedulerService {
  constructor({
    jobRepository,
    hostRepository,
    healthLogService,
    cronLogService,
    containerStatsLogService,
    loggers = [],
    logger,
    onHostsChecked
  }) {
    this.jobRepository = jobRepository;
    this.hostRepository = hostRepository;
    this.healthLogService = healthLogService;
    this.cronLogService = cronLogService;
    this.containerStatsLogService = containerStatsLogService;
    this.loggers = loggers;
    this.logger = logger;
    this.onHostsChecked = onHostsChecked;
    this.timers = new Map();
    this.running = new Set();
    this.statsStreamClosers = [];
  }

  async listJobs() {
    return this.jobRepository.findAll();
  }

  async startAllEnabled() {
    const jobs = await this.jobRepository.findAll();
    for (const job of jobs) {
      if (job.enabled) {
        this.#scheduleTimer(job);
      }
    }
  }

  stopAll() {
    for (const timer of this.timers.values()) {
      clearInterval(timer);
      clearTimeout(timer);
    }
    this.timers.clear();
    this.#stopStatsStream();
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

  #clearTimer(jobId) {
    if (jobId === CONTAINER_STATS_STREAM_JOB_ID) {
      this.#stopStatsStream();
    }
    const existing = this.timers.get(jobId);
    if (existing) {
      clearInterval(existing);
      clearTimeout(existing);
      this.timers.delete(jobId);
    }
  }

  #scheduleMidnightTimer(job) {
    this.#clearTimer(job.id);
    if (!job.enabled) return;

    const [hhStr, mmStr] = String(job.scheduleTime || '00:00').split(':');
    const targetH = Number.isInteger(Number(hhStr)) ? Number(hhStr) : 0;
    const targetM = Number.isInteger(Number(mmStr)) ? Number(mmStr) : 0;

    const now = new Date();
    const nextRun = new Date(now);
    nextRun.setHours(targetH, targetM, 0, 0);
    if (nextRun.getTime() <= now.getTime()) {
      nextRun.setDate(nextRun.getDate() + 1);
    }
    const delayMs = Math.max(1000, nextRun.getTime() - now.getTime());

    const timer = setTimeout(() => {
      this.runJobNow(job.id, 'schedule')
        .catch((err) => {
          this.logger?.error({ err, jobId: job.id }, 'Midnight log rotation job failed');
        })
        .finally(async () => {
          const latest = await this.jobRepository.findById(job.id);
          if (latest?.enabled) {
            this.#scheduleMidnightTimer(latest);
          }
        });
    }, delayMs);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }

    this.timers.set(job.id, timer);
  }

  #scheduleTimer(job) {
    this.#clearTimer(job.id);
    if (!job.enabled) return;

    if (job.id === LOG_ROTATION_JOB_ID) {
      this.#scheduleMidnightTimer(job);
      return;
    }

    if (job.id === CONTAINER_STATS_STREAM_JOB_ID) {
      this.#startStatsStream(job).catch(() => {});
      return;
    }

    const intervalMs = Math.max(1, Number(job.intervalSeconds || 30)) * 1000;
    const timer = setInterval(() => {
      this.runJobNow(job.id, 'schedule').catch((err) => {
        this.logger?.error({ err, jobId: job.id }, 'Scheduled job execution failed');
      });
    }, intervalMs);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }

    this.timers.set(job.id, timer);
  }

  async updateJob(id, { enabled, intervalSeconds, scheduleTime }) {
    const updated = await this.jobRepository.updateConfig(id, {
      enabled,
      intervalSeconds,
      scheduleTime
    });
    if (!updated) return null;

    if (updated.enabled) {
      this.#scheduleTimer(updated);
    } else {
      this.#clearTimer(updated.id);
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
