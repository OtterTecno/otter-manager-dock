// ESM
export class GroupService {
  constructor(groupRepository) {
    this.groupRepository = groupRepository;
  }

  async listGroups() {
    return this.groupRepository.findAll();
  }

  async createGroup(payload) {
    return this.groupRepository.create(payload);
  }

  async updateGroup(id, payload) {
    return this.groupRepository.update(id, payload);
  }

  async deleteGroup(id) {
    return this.groupRepository.delete(id);
  }

  async getAllowedContainersForUser(userId) {
    return this.groupRepository.getAllowedContainerNamesForUser(userId);
  }
}
