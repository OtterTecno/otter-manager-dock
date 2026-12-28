// ESM
import crypto from 'node:crypto';
import { BaseRepository } from './base.repository.js';

export class ContainerRepository extends BaseRepository {
  constructor() {
    super();
    this.store = new Map();
    this.#seed();
  }

  #seed() {
    const initial = [
      {
        id: 'ctr-otter-api',
        name: 'otter-backend-v5',
        image: 'node:24-alpine',
        status: 'running',
        ports: '4002:4002',
        cpu: '2.4%',
        memory: '64 MB',
        environment: 'production',
        createdAt: new Date(Date.now() - 86400000 * 3).toISOString()
      },
      {
        id: 'ctr-otter-web',
        name: 'otter-admin-ui',
        image: 'nginx:alpine',
        status: 'running',
        ports: '4001:80',
        cpu: '0.8%',
        memory: '18 MB',
        environment: 'production',
        createdAt: new Date(Date.now() - 86400000 * 3).toISOString()
      },
      {
        id: 'ctr-redis-cache',
        name: 'otter-redis',
        image: 'redis:7-alpine',
        status: 'stopped',
        ports: '6379:6379',
        cpu: '0.0%',
        memory: '0 MB',
        environment: 'local',
        createdAt: new Date(Date.now() - 86400000).toISOString()
      }
    ];

    for (const item of initial) {
      this.store.set(item.id, item);
    }
  }

  async findAll({ status, search } = {}) {
    let items = Array.from(this.store.values());
    if (status && status !== 'all') {
      items = items.filter((item) => item.status === status);
    }
    if (search) {
      const q = search.toLowerCase();
      items = items.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.image.toLowerCase().includes(q)
      );
    }
    return items;
  }

  async findById(id) {
    return this.store.get(id) || null;
  }

  async create(data) {
    const id = `ctr-${crypto.randomBytes(6).toString('hex')}`;
    const record = {
      id,
      name: data.name,
      image: data.image,
      status: data.status || 'stopped',
      ports: data.ports || 'none',
      cpu: data.status === 'running' ? '1.1%' : '0.0%',
      memory: data.status === 'running' ? '32 MB' : '0 MB',
      environment: data.environment || 'local',
      createdAt: new Date().toISOString()
    };
    this.store.set(id, record);
    return record;
  }

  async update(id, partial) {
    const existing = this.store.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...partial };
    this.store.set(id, updated);
    return updated;
  }

  async delete(id) {
    return this.store.delete(id);
  }
}
