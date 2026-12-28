// ESM
import { fetchDockerHostInfo } from './docker-client.service.js';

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
    const created = await this.hostRepository.create(payload);
    return { ...created, metrics: null };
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
}
