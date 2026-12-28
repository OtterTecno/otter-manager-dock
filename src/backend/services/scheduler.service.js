// ESM
import { HOST_HEALTH_JOB_ID } from '../repositories/job.repository.js';
import { fetchDockerHostInfo } from './docker-client.service.js';

export class SchedulerService {
  constructor({ jobRepository, hostRepository, logger, onHostsChecked }) {
    this.jobRepository = jobRepository;
    this.hostRepository = hostRepository;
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
      this.runJobNow(job.id).catch((err) => {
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

  async runJobNow(id) {
    const job = await this.jobRepository.findById(id);
    if (!job) return null;

    if (this.running.has(id)) {
      return job;
    }

    this.running.add(id);
    try {
      if (id === HOST_HEALTH_JOB_ID) {
        const message = await this.#runHostHealthCheck();
        const updated = await this.jobRepository.recordRun(id, { status: 'ok', message });
        if (this.onHostsChecked) {
          Promise.resolve(this.onHostsChecked()).catch(() => {});
        }
        return updated;
      }

      return await this.jobRepository.recordRun(id, {
        status: 'error',
        message: `Handler no implementado para ${id}`
      });
    } catch (err) {
      return await this.jobRepository.recordRun(id, {
        status: 'error',
        message: err.message || 'Error ejecutando proceso'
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
        try {
          await fetchDockerHostInfo(host, 2500);
          await this.hostRepository.updateStatus(host.id, 'connected');
          online += 1;
        } catch {
          await this.hostRepository.updateStatus(host.id, 'disconnected');
          offline += 1;
        }
      })
    );

    return `${online}/${hosts.length} conectados (${offline} desconectados)`;
  }
}
