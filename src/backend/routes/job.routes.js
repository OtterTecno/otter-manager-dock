// ESM
import { createJobController } from '../controllers/job.controller.js';

export async function jobRoutes(fastify) {
  const controller = createJobController(fastify.schedulerService);

  fastify.addHook('preHandler', fastify.requireAdmin);

  fastify.get('/', controller.list);

  fastify.post(
    '/:id',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' }
          }
        },
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            enabled: { type: 'boolean' },
            intervalSeconds: { type: 'integer', minimum: 1, maximum: 86400 },
            scheduleTime: { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }
          }
        }
      }
    },
    controller.update
  );

  fastify.post(
    '/:id/run',
    {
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
    controller.runNow
  );
}
