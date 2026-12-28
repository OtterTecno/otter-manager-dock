// ESM
import { createLogController } from '../controllers/log.controller.js';

export async function logRoutes(fastify) {
  const controller = createLogController(fastify.healthLogService);

  fastify.addHook('preHandler', fastify.requireAdmin);

  fastify.get(
    '/health',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            hostId: { type: 'string', maxLength: 64, pattern: '^[a-zA-Z0-9-]*$' },
            limit: { type: 'integer', minimum: 1, maximum: 200 }
          }
        }
      }
    },
    controller.listHealthLogs
  );

  fastify.post(
    '/settings',
    {
      schema: {
        body: {
          type: 'object',
          required: ['retentionDays'],
          additionalProperties: false,
          properties: {
            retentionDays: { type: 'integer', minimum: 1, maximum: 365 }
          }
        }
      }
    },
    controller.updateSettings
  );
}
