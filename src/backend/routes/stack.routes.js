// ESM
export async function stackRoutes(fastify) {
  const stackService = fastify.stackService;

  fastify.get(
    '/',
    {
      preHandler: [fastify.requireRoles(['admin', 'operator', 'auditor'])]
    },
    async (_request, reply) => {
      const data = await stackService.listStacks();
      return reply.code(200).send({ data });
    }
  );

  fastify.post(
    '/',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        body: {
          type: 'object',
          required: ['name', 'composeYaml'],
          additionalProperties: false,
          properties: {
            name: { type: 'string', minLength: 2, maxLength: 49, pattern: '^[a-z0-9][a-z0-9_-]*$' },
            hostId: { type: 'string', maxLength: 64 },
            composeYaml: { type: 'string', minLength: 10, maxLength: 131072 },
            envVars: {
              type: 'array',
              maxItems: 200,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['key'],
                properties: {
                  key: { type: 'string', minLength: 1, maxLength: 128 },
                  value: { type: 'string', maxLength: 16384 },
                  isSecret: { type: 'boolean' },
                  secretRef: { type: 'string', maxLength: 130 }
                }
              }
            },
            description: { type: 'string', maxLength: 240 },
            deployNow: { type: 'boolean' }
          }
        }
      }
    },
    async (request, reply) => {
      const {
        name,
        hostId,
        composeYaml,
        envVars = [],
        description = '',
        deployNow = false
      } = request.body;
      try {
        const saved = await stackService.saveStack({
          name,
          hostId,
          composeYaml,
          envVars,
          description,
          createdBy: request.user?.email || 'admin'
        });

        const secretEnvCount = (saved.envVars || []).filter((e) => e.isSecret).length;
        request.server.auditLogService?.writeAudit({
          level: 'info',
          action: saved.updated ? 'STACK_UPDATED' : 'STACK_CREATED',
          user: request.user?.email,
          ip: request.ip,
          message: `Stack ${saved.updated ? 'actualizado' : 'creado'}: ${saved.name} (${(saved.envVars || []).length} env, ${secretEnvCount} secreto(s) Vault)`
        });

        let deployResult = null;
        if (deployNow) {
          deployResult = await stackService.deployStack(saved.id);
          request.server.auditLogService?.writeAudit({
            level: 'info',
            action: 'STACK_DEPLOYED',
            user: request.user?.email,
            ip: request.ip,
            message: `Stack desplegado: ${saved.name} (${deployResult.servicesCount} servicio(s))`
          });
        }

        return reply.code(saved.updated ? 200 : 201).send({
          data: saved,
          deploy: deployResult
        });
      } catch (err) {
        request.server.auditLogService?.writeAudit({
          level: 'error',
          action: 'STACK_SAVE_DEPLOY_ERROR',
          user: request.user?.email,
          ip: request.ip,
          message: `Error en stack "${name}": ${err.message}`
        });
        throw err;
      }
    }
  );

  fastify.post(
    '/:id/deploy',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string', minLength: 5, maxLength: 64, pattern: '^stk-[a-f0-9]+$' }
          }
        }
      }
    },
    async (request, reply) => {
      try {
        const deploy = await stackService.deployStack(request.params.id);
        request.server.auditLogService?.writeAudit({
          level: 'info',
          action: 'STACK_DEPLOYED',
          user: request.user?.email,
          ip: request.ip,
          message: `Stack desplegado: ${deploy.name} (${deploy.servicesCount} servicio(s))`
        });
        return reply.code(200).send({ data: deploy });
      } catch (err) {
        request.server.auditLogService?.writeAudit({
          level: 'error',
          action: 'STACK_DEPLOY_ERROR',
          user: request.user?.email,
          ip: request.ip,
          message: `Error desplegando stack ${request.params.id}: ${err.message}`
        });
        throw err;
      }
    }
  );

  fastify.post(
    '/:id/action',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string', minLength: 5, maxLength: 80, pattern: '^(stk-[a-f0-9]+|ext-[a-zA-Z0-9._-]+)$' }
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
      try {
        const result = await stackService.performStackAction(
          request.params.id,
          request.body.action
        );
        request.server.auditLogService?.writeAudit({
          level: 'info',
          action: `STACK_${request.body.action.toUpperCase()}`,
          user: request.user?.email,
          ip: request.ip,
          message: `Acción "${request.body.action}" en stack ${result.name} (${result.affected} contenedor(es))`
        });
        return reply.code(200).send({ data: result });
      } catch (err) {
        request.server.auditLogService?.writeAudit({
          level: 'error',
          action: `STACK_${request.body.action.toUpperCase()}_ERROR`,
          user: request.user?.email,
          ip: request.ip,
          message: `Error en acción "${request.body.action}" sobre stack ${request.params.id}: ${err.message}`
        });
        throw err;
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
            id: { type: 'string', minLength: 5, maxLength: 80, pattern: '^(stk-[a-f0-9]+|ext-[a-zA-Z0-9._-]+)$' }
          }
        },
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            removeContainers: { type: 'integer', enum: [0, 1] }
          }
        }
      }
    },
    async (request, reply) => {
      const removeContainers = request.query?.removeContainers !== 0;
      try {
        const result = await stackService.deleteStack(request.params.id, { removeContainers });
        request.server.auditLogService?.writeAudit({
          level: 'warn',
          action: 'STACK_DELETED',
          user: request.user?.email,
          ip: request.ip,
          message: `Stack eliminado: ${result.name} (${result.removedContainers} contenedor(es) removidos)`
        });
        return reply.code(200).send({ deleted: true, data: result });
      } catch (err) {
        request.server.auditLogService?.writeAudit({
          level: 'error',
          action: 'STACK_DELETE_ERROR',
          user: request.user?.email,
          ip: request.ip,
          message: `Error eliminando stack ${request.params.id}: ${err.message}`
        });
        throw err;
      }
    }
  );
}
