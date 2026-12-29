// ESM
export async function remoteHostRoutes(fastify) {
  const repo = fastify.remoteHostRepository;

  fastify.addHook('preHandler', async (_request, reply) => {
    if (fastify.settingsRepository?.get('master_mode_enabled') !== '1') {
      return reply.code(403).send({
        error: 'Modo Master desactivado. Actívalo en Configuración para gestionar hosts remotos.'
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
          required: ['name', 'agentUrl'],
          additionalProperties: false,
          properties: {
            name: { type: 'string', minLength: 2, maxLength: 80 },
            agentUrl: { type: 'string', minLength: 8, maxLength: 250, pattern: '^https?://' },
            agentToken: { type: 'string', maxLength: 160 }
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
          message: `Host remoto registrado (agente): ${created.name} (${created.agentUrl})`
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
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 4000);
        const res = await fetch(`${host.agentUrl}/api/agent/health`, {
          headers: { Authorization: `Bearer ${host.agentToken}` },
          signal: controller.signal
        });
        clearTimeout(timeout);
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.ok) {
          await repo.updateCheck(host.id, { status: 'disconnected', metrics: null });
          return reply.code(502).send({ error: body.error || `Agente respondió ${res.status}` });
        }
        const updated = await repo.updateCheck(host.id, { status: 'connected', metrics: body });
        fastify.auditLogService?.writeAudit({
          level: 'info',
          action: 'REMOTE_HOST_TEST',
          user: request.user?.email,
          ip: request.ip,
          message: `Conexión verificada con agente remoto ${host.name} (${host.agentUrl})`
        });
        return reply.code(200).send({ data: updated });
      } catch (err) {
        await repo.updateCheck(host.id, { status: 'disconnected', metrics: null });
        return reply
          .code(502)
          .send({ error: `No se pudo conectar con el agente remoto: ${err.message}` });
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
        message: `Host remoto eliminado: ${request.params.id}`
      });
      return reply.code(200).send({ ok: true });
    }
  );
}
