// ESM
export async function secretRoutes(fastify) {
  const vault = fastify.secretVaultService;

  fastify.get(
    '/',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            search: { type: 'string', maxLength: 100 },
            namespace: { type: 'string', maxLength: 64 }
          }
        }
      }
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const result = vault.list(request.query || {});
      request.server.auditLogService?.writeAudit({
        level: 'info',
        action: 'SECRET_LIST',
        user: request.user?.email,
        ip: request.ip,
        message: `Consulta de secretos del Vault (${result.items.length} secreto(s), namespace=${request.query?.namespace || 'all'})`
      });
      return reply.code(200).send({
        data: result.items,
        namespaces: result.namespaces
      });
    }
  );

  fastify.post(
    '/',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        body: {
          type: 'object',
          required: ['key', 'value'],
          additionalProperties: false,
          properties: {
            namespace: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-zA-Z0-9_-]+$' },
            key: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-zA-Z0-9_.-]+$' },
            value: { type: 'string', minLength: 1, maxLength: 16384 },
            description: { type: 'string', maxLength: 240 }
          }
        }
      }
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { namespace = 'global', key, value, description = '' } = request.body;
      try {
        const saved = vault.save({
          namespace,
          key,
          value,
          description,
          createdBy: request.user?.email || 'admin'
        });

        request.server.auditLogService?.writeAudit({
          level: 'info',
          action: saved.updated ? 'SECRET_UPDATED' : 'SECRET_CREATED',
          user: request.user?.email,
          ip: request.ip,
          message: `${saved.updated ? 'Secreto actualizado' : 'Secreto creado'}: ${saved.namespace}/${saved.key} (v${saved.version})`
        });

        return reply.code(saved.updated ? 200 : 201).send({ data: saved });
      } catch (err) {
        request.server.auditLogService?.writeAudit({
          level: 'error',
          action: 'SECRET_SAVE_ERROR',
          user: request.user?.email,
          ip: request.ip,
          message: `Error guardando secreto ${namespace}/${key}: ${err.message}`
        });
        throw err;
      }
    }
  );

  fastify.post(
    '/:id',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string', minLength: 5, maxLength: 64, pattern: '^sec-[a-f0-9]+$' }
          }
        },
        body: {
          type: 'object',
          required: ['key'],
          additionalProperties: false,
          properties: {
            namespace: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-zA-Z0-9_-]+$' },
            key: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-zA-Z0-9_.-]+$' },
            value: { type: 'string', maxLength: 16384 },
            description: { type: 'string', maxLength: 240 }
          }
        }
      }
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { namespace = 'global', key, value = '', description = '' } = request.body;
      try {
        const updated = vault.updateById(request.params.id, {
          namespace,
          key,
          value,
          description,
          changedBy: request.user?.email || 'admin'
        });

        request.server.auditLogService?.writeAudit({
          level: 'info',
          action: 'SECRET_UPDATED',
          user: request.user?.email,
          ip: request.ip,
          message: `Secreto actualizado: ${updated.namespace}/${updated.key} (v${updated.version})`
        });

        return reply.code(200).send({ data: updated });
      } catch (err) {
        request.server.auditLogService?.writeAudit({
          level: 'error',
          action: 'SECRET_UPDATE_ERROR',
          user: request.user?.email,
          ip: request.ip,
          message: `Error actualizando secreto ${request.params.id}: ${err.message}`
        });
        throw err;
      }
    }
  );

  fastify.get(
    '/:id/versions',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string', minLength: 5, maxLength: 64, pattern: '^sec-[a-f0-9]+$' }
          }
        }
      }
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const versions = vault.listVersions(request.params.id);
      request.server.auditLogService?.writeAudit({
        level: 'info',
        action: 'SECRET_VERSIONS_VIEW',
        user: request.user?.email,
        ip: request.ip,
        message: `Consulta de historial de versiones para secreto ${request.params.id} (${versions.length} versión(es))`
      });
      return reply.code(200).send({ data: versions });
    }
  );

  fastify.post(
    '/:id/versions/:version/reveal',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        params: {
          type: 'object',
          required: ['id', 'version'],
          properties: {
            id: { type: 'string', minLength: 5, maxLength: 64, pattern: '^sec-[a-f0-9]+$' },
            version: { type: 'integer', minimum: 1, maximum: 100000 }
          }
        }
      }
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      reply.header('Pragma', 'no-cache');
      const revealed = vault.revealVersion(request.params.id, request.params.version);

      request.server.auditLogService?.writeAudit({
        level: 'warn',
        action: 'SECRET_VERSION_REVEALED',
        user: request.user?.email,
        ip: request.ip,
        message: `Versión histórica revelada: ${revealed.namespace}/${revealed.key} (v${revealed.version})`
      });

      return reply.code(200).send({ data: revealed });
    }
  );

  fastify.post(
    '/:id/reveal',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string', minLength: 5, maxLength: 64, pattern: '^sec-[a-f0-9]+$' }
          }
        }
      }
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      reply.header('Pragma', 'no-cache');
      const revealed = vault.revealById(request.params.id);

      request.server.auditLogService?.writeAudit({
        level: 'warn',
        action: 'SECRET_REVEALED',
        user: request.user?.email,
        ip: request.ip,
        message: `Secreto revelado en texto plano: ${revealed.namespace}/${revealed.key} (v${revealed.version})`
      });

      return reply.code(200).send({ data: revealed });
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
            id: { type: 'string', minLength: 5, maxLength: 64, pattern: '^sec-[a-f0-9]+$' }
          }
        }
      }
    },
    async (request, reply) => {
      const removed = vault.removeById(request.params.id);

      request.server.auditLogService?.writeAudit({
        level: 'warn',
        action: 'SECRET_DELETED',
        user: request.user?.email,
        ip: request.ip,
        message: `Secreto eliminado: ${removed.namespace}/${removed.key}`
      });

      return reply.code(200).send({ deleted: true, data: removed });
    }
  );
}
