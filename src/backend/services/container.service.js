// ESM
export class ContainerService {
  constructor(containerRepository) {
    this.containerRepository = containerRepository;
  }

  async listContainers(filters) {
    return this.containerRepository.findAll(filters);
  }

  async getStats() {
    const all = await this.containerRepository.findAll();
    const running = all.filter((c) => c.status === 'running').length;
    const stopped = all.filter((c) => c.status === 'stopped').length;
    return {
      total: all.length,
      running,
      stopped,
      nodeVersion: process.version
    };
  }

  async createContainer(payload) {
    return this.containerRepository.create(payload);
  }

  async setContainerAction(id, action) {
    const existing = await this.containerRepository.findById(id);
    if (!existing) return null;

    if (action === 'start' || action === 'restart') {
      return this.containerRepository.update(id, {
        status: 'running',
        cpu: '1.5%',
        memory: '42 MB'
      });
    }

    if (action === 'stop') {
      return this.containerRepository.update(id, {
        status: 'stopped',
        cpu: '0.0%',
        memory: '0 MB'
      });
    }

    throw new Error('Unsupported container action');
  }

  async removeContainer(id) {
    return this.containerRepository.delete(id);
  }
}
