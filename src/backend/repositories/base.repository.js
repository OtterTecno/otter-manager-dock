// ESM
/**
 * Base Repository interface following the Repository Pattern.
 * Concrete repositories can be backed by in-memory storage, PostgreSQL, or Docker Engine API.
 */
export class BaseRepository {
  async findAll() {
    throw new Error('Method findAll() must be implemented');
  }

  async findById(_id) {
    throw new Error('Method findById() must be implemented');
  }

  async create(_entity) {
    throw new Error('Method create() must be implemented');
  }

  async update(_id, _partial) {
    throw new Error('Method update() must be implemented');
  }

  async delete(_id) {
    throw new Error('Method delete() must be implemented');
  }
}
