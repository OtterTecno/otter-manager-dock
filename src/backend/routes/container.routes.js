// ESM
import { createContainerController } from '../controllers/container.controller.js';

export async function containerRoutes(fastify) {
  const controller = createContainerController(fastify.containerService);

  fastify.addHook('preHandler', fastify.requireAdmin);

  fastify.get(
    '/',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            status: { type: 'string', enum: ['all', 'running', 'stopped'] },
            search: { type: 'string', maxLength: 100 }
          }
        }
      }
    },
    controller.list
  );

  fastify.get('/stats', controller.stats);

  fastify.post(
    '/',
    {
      schema: {
        body: {
          type: 'object',
          required: ['name', 'image'],
          additionalProperties: false,
          properties: {
            name: { type: 'string', minLength: 2, maxLength: 64, pattern: '^[a-zA-Z0-9._-]+$' },
            image: { type: 'string', minLength: 2, maxLength: 120, pattern: '^[a-zA-Z0-9._:/-]+$' },
            ports: { type: 'string', maxLength: 32, pattern: '^[0-9:a-zA-Z,-]*$' },
            environment: { type: 'string', enum: ['local', 'production'] },
            status: { type: 'string', enum: ['running', 'stopped'] }
          }
        }
      }
    },
    controller.create
  );

  fastify.post(
    '/:id/action',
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
          required: ['action'],
          additionalProperties: false,
          properties: {
            action: { type: 'string', enum: ['start', 'stop', 'restart'] }
          }
        }
      }
    },
    controller.action
  );

  fastify.delete(
    '/:id',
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
    controller.remove
  );
}
