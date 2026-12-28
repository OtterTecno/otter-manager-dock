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
  removeDockerContainer,
  fetchDockerImages,
  removeDockerImage,
  pruneDockerImages,
  inspectDockerImage,
  fetchDockerSystemDf,
  fetchDockerNetworks,
  inspectDockerNetwork,
  createDockerNetwork,
  removeDockerNetwork,
  pruneDockerNetworks,
  connectContainerToNetwork,
  disconnectContainerFromNetwork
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

    items.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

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

  async listHostImages(hostId, { search } = {}) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;

    const all = await fetchDockerImages(host);
    const total = all.length;
    const inUse = all.filter((i) => i.inUse).length;
    const unused = total - inUse;
    const totalBytes = all.reduce((acc, i) => acc + (i.sizeBytes || 0), 0);
    const totalSizeLabel =
      totalBytes >= 1024 ** 3
        ? `${(totalBytes / 1024 ** 3).toFixed(2)} GB`
        : `${(totalBytes / 1024 ** 2).toFixed(1)} MB`;

    let items = all;
    if (search) {
      const q = search.toLowerCase();
      items = items.filter(
        (i) =>
          i.repository.toLowerCase().includes(q) ||
          i.tag.toLowerCase().includes(q) ||
          i.shortId.toLowerCase().includes(q)
      );
    }

    items.sort((a, b) => {
      if (a.dangling !== b.dangling) return a.dangling ? 1 : -1;
      const repoCmp = a.repository.localeCompare(b.repository, undefined, { sensitivity: 'base' });
      if (repoCmp !== 0) return repoCmp;
      return a.tag.localeCompare(b.tag, undefined, { sensitivity: 'base' });
    });

    return {
      host,
      images: items,
      stats: { total, inUse, unused, totalSizeLabel }
    };
  }

  async deleteHostImage(hostId, imageId, force = false) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    await removeDockerImage(host, imageId, force);
    return { host, ok: true };
  }

  async pruneHostImages(hostId) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    const result = await pruneDockerImages(host);
    return { host, result };
  }

  async inspectHostImage(hostId, imageId) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    const details = await inspectDockerImage(host, imageId);
    return { host, details };
  }

  async getHostSystemDf(hostId) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    const df = await fetchDockerSystemDf(host);
    return { host, df };
  }

  async listHostNetworks(hostId, { search } = {}) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    const all = await fetchDockerNetworks(host);
    const total = all.length;
    const inUse = all.filter((n) => n.inUse).length;
    const unused = total - inUse;

    let items = all;
    if (search) {
      const q = search.toLowerCase();
      items = items.filter(
        (n) =>
          n.name.toLowerCase().includes(q) ||
          n.driver.toLowerCase().includes(q) ||
          n.subnet.toLowerCase().includes(q) ||
          n.shortId.toLowerCase().includes(q)
      );
    }

    items.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    for (const net of items) {
      if (Array.isArray(net.containers)) {
        net.containers.sort((a, b) =>
          a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
        );
      }
    }

    return { host, networks: items, stats: { total, inUse, unused } };
  }

  async inspectHostNetwork(hostId, networkId) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    const details = await inspectDockerNetwork(host, networkId);
    return { host, details };
  }

  async createHostNetwork(hostId, payload) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    const created = await createDockerNetwork(host, payload);
    return { host, created };
  }

  async deleteHostNetwork(hostId, networkId) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    await removeDockerNetwork(host, networkId);
    return { host, ok: true };
  }

  async pruneHostNetworks(hostId) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    const result = await pruneDockerNetworks(host);
    return { host, result };
  }

  async connectHostNetworkContainer(hostId, networkId, containerId) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    await connectContainerToNetwork(host, networkId, containerId);
    return { host, ok: true };
  }

  async disconnectHostNetworkContainer(hostId, networkId, containerId) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    await disconnectContainerFromNetwork(host, networkId, containerId);
    return { host, ok: true };
  }

  async recreateHostContainer(hostId, containerId, payload) {
    const host = await this.hostRepository.findById(hostId);
    if (!host) return null;
    const created = await recreateDockerContainer(host, containerId, payload);
    return { host, created };
  }
}
