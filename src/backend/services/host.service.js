// ESM
import { fetchDockerHostInfo } from './docker-client.service.js';

export class HostService {
  constructor(hostRepository) {
    this.hostRepository = hostRepository;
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

    if (action === 'disconnect') {
      const updated = await this.hostRepository.updateStatus(id, 'disconnected');
      return { ...updated, metrics: null };
    }

    // Verify real connection and fetch live resources before marking connected
    const metrics = await fetchDockerHostInfo(existing);
    const updated = await this.hostRepository.updateStatus(id, 'connected');
    return { ...updated, metrics };
  }

  async deleteHost(id) {
    return this.hostRepository.delete(id);
  }
}
