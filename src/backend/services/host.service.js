// ESM
export class HostService {
  constructor(hostRepository) {
    this.hostRepository = hostRepository;
  }

  async listHosts() {
    return this.hostRepository.findAll();
  }

  async createHost(payload) {
    return this.hostRepository.create(payload);
  }

  async toggleConnection(id, action) {
    const nextStatus = action === 'connect' ? 'connected' : 'disconnected';
    return this.hostRepository.updateStatus(id, nextStatus);
  }

  async deleteHost(id) {
    return this.hostRepository.delete(id);
  }
}
