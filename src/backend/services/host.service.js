// ESM
import crypto from 'node:crypto';
import {
  fetchDockerHostInfo,
  fetchDockerContainers,
  inspectDockerContainer,
  fetchDockerContainerLogs,
  fetchDockerContainerStats,
  fetchDockerContainerProcesses,
  execDockerContainerCommand,
  recreateDockerContainer,
  runDockerContainerAction,
  removeDockerContainer
} from './docker-client.service.js';

export class HostService {
  constructor(hostRepository, healthLogService) {
    this.hostRepository = hostRepository;
    this.healthLogService = healthLogService;
  }

  async listHosts() {
    const hosts = await this.hostRepository.findAll();

    // Only query metrics for hosts that the user explicitly connected
    const enriched = await Promise.all(
      hosts.map(async (host) => {
        if (host.status !== 'connected') {
          return { ...host, metrics: null };
        }
        try {
          const metrics = await fetchDockerHostInfo(host);
          return { ...host, metrics };
        } catch {
          return { ...host, metrics: null };
        }
      })
    );

    return enriched;
  }

  async createHost(payload) {
    const existingHosts = await this.hostRepository.findAll();
    if (existingHosts.length >= 1) {
      const err = new Error('Modo standalone: ya existe un host local registrado.');
      err.statusCode = 409;
      throw err;
    }

    const generatedName = `otter-host-${crypto.randomBytes(4).toString('hex')}`;
    const created = await this.hostRepository.create({
      name: generatedName,
      host: payload.host || '/var/run/docker.sock',
      protocol: 'unix',
      port: null,
      environment: 'local'
    });
    return { ...created, metrics: null };
  }

  async testConnection(payload) {
    const target = {
      protocol: 'unix',
      host: payload.host || '/var/run/docker.sock',
      port: null
    };
    const metrics = await fetchDockerHostInfo(target);
    return metrics;
  }

  async toggleConnection(id, action) {
    const existing = await this.hostRepository.findById(id);
    if (!existing) return null;

    const endpoint = `${existing.protocol}://${existing.host}${existing.port ? `:${existing.port}` : ''}`;

    if (action === 'disconnect') {
      const updated = await this.hostRepository.updateStatus(id, 'disconnected');
      this.healthLogService?.writeEntry({
        hostId: existing.id,
        hostName: existing.name,
        endpoint,
        status: 'disconnected',
        level: 'warn',
        message: 'Desconectado manualmente',
        source: 'manual'
      });
      return { ...updated, metrics: null };
    }

    // Verify real connection and fetch live resources before marking connected
    try {
      const metrics = await fetchDockerHostInfo(existing);
      const updated = await this.hostRepository.updateStatus(id, 'connected');
      this.healthLogService?.writeEntry({
        hostId: existing.id,
        hostName: existing.name,
        endpoint,
        status: 'connected',
        level: 'info',
        message: `Conectado correctamente (${metrics.cpus} CPU, ${metrics.memTotal})`,
        source: 'manual'
      });
      return { ...updated, metrics };
    } catch (err) {
      const isDisconnect =
        /ECONNREFUSED|ENOENT|EHOSTUNREACH|ETIMEDOUT|Tiempo de espera|No se pudo conectar/i.test(
          err.message || ''
        );
      this.healthLogService?.writeEntry({
        hostId: existing.id,
        hostName: existing.name,
        endpoint,
        status: isDisconnect ? 'disconnected' : 'error',
        level: isDisconnect ? 'warn' : 'error',
        message: err.message || 'Error al conectar',
        source: 'manual'
      });
      throw err;
    }
  }

  async deleteHost(id) {
    return this.hostRepository.delete(id);
  }

  async listHostContainers(hostId, { status = 'all', search = '' } = {}) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;

    let items = await fetchDockerContainers(host);
    const total = items.length;
    const running = items.filter((c) => c.status === 'running').length;
    const stopped = total - running;

    if (status && status !== 'all') {
      items = items.filter((c) => c.status === status);
    }
    if (search) {
      const q = search.toLowerCase();
      items = items.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.image.toLowerCase().includes(q) ||
          c.shortId.toLowerCase().includes(q)
      );
    }

    return {
      host,
      containers: items,
      stats: { total, running, stopped }
    };
  }

  async containerAction(hostId, containerId, action) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    await runDockerContainerAction(host, containerId, action);
    return { host, ok: true };
  }

  async deleteHostContainer(hostId, containerId) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    await removeDockerContainer(host, containerId);
    return { host, ok: true };
  }

  async inspectHostContainer(hostId, containerId) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    const details = await inspectDockerContainer(host, containerId);
    return { host, details };
  }

  async getHostContainerLogs(hostId, containerId, tail = 150) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    const lines = await fetchDockerContainerLogs(host, containerId, tail);
    return { host, lines };
  }

  async getHostContainerStats(hostId, containerId) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    const stats = await fetchDockerContainerStats(host, containerId);
    return { host, stats };
  }

  async getHostContainerProcesses(hostId, containerId) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    const top = await fetchDockerContainerProcesses(host, containerId);
    return { host, top };
  }

  async execHostContainer(hostId, containerId, { command, shell, user }) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    const result = await execDockerContainerCommand(host, containerId, { command, shell, user });
    return { host, result };
  }

  async recreateHostContainer(hostId, containerId, payload) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    const created = await recreateDockerContainer(host, containerId, payload);
    return { host, created };
  }
}
