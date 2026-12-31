// ESM
export async function remoteHostRoutes(fastify) {
  const repo = fastify.remoteHostRepository;
  const grpcClient = fastify.grpcAgentClient;

  fastify.addHook('preHandler', async (_request, reply) => {
    if (fastify.settingsRepository?.get('master_mode_enabled') !== '1') {
      return reply.code(403).send({
        error: 'Modo Master desactivado. Actívalo en Modo de Nodo para gestionar hosts remotos.'
      });
    }
  });

  fastify.get(
    '/',
    { preHandler: [fastify.requireRoles(['admin', 'auditor'])] },
    async (_request, reply) => {
      const items = await repo.findAll();
      return reply.code(200).send({ data: items });
    }
  );

  fastify.post(
    '/',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        body: {
          type: 'object',
          required: ['name', 'agentUrl', 'agentToken'],
          additionalProperties: false,
          properties: {
            name: { type: 'string', minLength: 2, maxLength: 80 },
            agentUrl: { type: 'string', minLength: 8, maxLength: 250, pattern: '^(grpc|https?)://' },
            agentToken: { type: 'string', minLength: 32, maxLength: 512 }
          }
        }
      }
    },
    async (request, reply) => {
      try {
        const created = await repo.create(request.body);
        fastify.auditLogService?.writeAudit({
          level: 'info',
          action: 'REMOTE_HOST_CREATE',
          user: request.user?.email,
          ip: request.ip,
          message: `Host remoto gRPC registrado: ${created.name} (${created.agentUrl})`
        });
        return reply.code(201).send({ data: created });
      } catch (err) {
        if (err.message?.includes('UNIQUE')) {
          return reply.code(409).send({ error: 'Ya existe un host remoto con ese nombre' });
        }
        throw err;
      }
    }
  );

  fastify.post(
    '/:id/test',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' }
          }
        }
      }
    },
    async (request, reply) => {
      const host = await repo.findById(request.params.id, true);
      if (!host) {
        return reply.code(404).send({ error: 'Host remoto no encontrado' });
      }
      try {
        const health = await grpcClient.call({
          agentUrl: host.agentUrl,
          agentToken: host.agentToken,
          method: 'Health'
        });
        const updated = await repo.updateCheck(host.id, { status: 'connected', metrics: health });
        fastify.auditLogService?.writeAudit({
          level: 'info',
          action: 'REMOTE_HOST_GRPC_TEST',
          user: request.user?.email,
          ip: request.ip,
          message: `Canal gRPC cifrado verificado con ${host.name} (${host.agentUrl})`
        });
        return reply.code(200).send({ data: updated });
      } catch (err) {
        await repo.updateCheck(host.id, { status: 'disconnected', metrics: null });
        return reply.code(502).send({ error: err.message });
      }
    }
  );

  fastify.get(
    '/:id/containers',
    { preHandler: [fastify.requireRoles(['admin', 'auditor'])] },
    async (request, reply) => {
      const host = await repo.findById(request.params.id, true);
      if (!host) return reply.code(404).send({ error: 'Host remoto no encontrado' });
      try {
        const res = await grpcClient.call({
          agentUrl: host.agentUrl,
          agentToken: host.agentToken,
          method: 'ListContainers'
        });
        return reply.code(200).send({ data: res.containers || [] });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    }
  );

  fastify.post(
    '/:id/containers/:containerId/action',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        params: {
          type: 'object',
          required: ['id', 'containerId'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' },
            containerId: { type: 'string', minLength: 3, maxLength: 128, pattern: '^[a-zA-Z0-9._-]+$' }
          }
        },
        body: {
          type: 'object',
          required: ['action'],
          additionalProperties: false,
          properties: {
            action: { type: 'string', enum: ['start', 'stop', 'restart'] }
          }
        }
      }
    },
    async (request, reply) => {
      const host = await repo.findById(request.params.id, true);
      if (!host) return reply.code(404).send({ error: 'Host remoto no encontrado' });
      try {
        await grpcClient.call({
          agentUrl: host.agentUrl,
          agentToken: host.agentToken,
          method: 'ContainerAction',
          payload: { containerId: request.params.containerId, action: request.body.action }
        });
        fastify.auditLogService?.writeAudit({
          level: 'info',
          action: 'REMOTE_CONTAINER_ACTION',
          user: request.user?.email,
          ip: request.ip,
          message: `gRPC ${host.name}: ${request.body.action} en contenedor ${request.params.containerId.slice(0, 12)}`
        });
        return reply.code(200).send({ ok: true });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    }
  );

  fastify.get(
    '/:id/images',
    { preHandler: [fastify.requireRoles(['admin', 'auditor'])] },
    async (request, reply) => {
      const host = await repo.findById(request.params.id, true);
      if (!host) return reply.code(404).send({ error: 'Host remoto no encontrado' });
      try {
        const res = await grpcClient.call({
          agentUrl: host.agentUrl,
          agentToken: host.agentToken,
          method: 'ListImages'
        });
        return reply.code(200).send({ data: res.images || [] });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    }
  );

  fastify.get(
    '/:id/networks',
    { preHandler: [fastify.requireRoles(['admin', 'auditor'])] },
    async (request, reply) => {
      const host = await repo.findById(request.params.id, true);
      if (!host) return reply.code(404).send({ error: 'Host remoto no encontrado' });
      try {
        const res = await grpcClient.call({
          agentUrl: host.agentUrl,
          agentToken: host.agentToken,
          method: 'ListNetworks'
        });
        return reply.code(200).send({ data: res.networks || [] });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    }
  );

  fastify.delete(
    '/:id',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' }
          }
        }
      }
    },
    async (request, reply) => {
      const deleted = await repo.delete(request.params.id);
      if (!deleted) {
        return reply.code(404).send({ error: 'Host remoto no encontrado' });
      }
      fastify.auditLogService?.writeAudit({
        level: 'warn',
        action: 'REMOTE_HOST_DELETE',
        user: request.user?.email,
        ip: request.ip,
        message: `Host remoto gRPC eliminado: ${request.params.id}`
      });
      return reply.code(200).send({ ok: true });
    }
  );
}
