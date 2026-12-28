// ESM
import { HOST_HEALTH_JOB_ID } from '../repositories/job.repository.js';
import { fetchDockerHostInfo } from './docker-client.service.js';

export class SchedulerService {
  constructor({ jobRepository, hostRepository, healthLogService, cronLogService, logger, onHostsChecked }) {
    this.jobRepository = jobRepository;
    this.hostRepository = hostRepository;
    this.healthLogService = healthLogService;
    this.cronLogService = cronLogService;
    this.logger = logger;
    this.onHostsChecked = onHostsChecked;
    this.timers = new Map();
    this.running = new Set();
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
    }
    this.timers.clear();
  }

  #clearTimer(jobId) {
    const existing = this.timers.get(jobId);
    if (existing) {
      clearInterval(existing);
      this.timers.delete(jobId);
    }
  }

  #scheduleTimer(job) {
    this.#clearTimer(job.id);
    if (!job.enabled) return;

    const intervalMs = Math.max(5, Number(job.intervalSeconds || 30)) * 1000;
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

  async updateJob(id, { enabled, intervalSeconds }) {
    const updated = await this.jobRepository.updateConfig(id, { enabled, intervalSeconds });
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
