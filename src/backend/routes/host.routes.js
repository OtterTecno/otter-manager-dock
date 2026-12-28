// ESM
import { createHostController } from '../controllers/host.controller.js';

export async function hostRoutes(fastify) {
  const controller = createHostController(fastify.hostService);

  fastify.addHook('preHandler', fastify.requireAdmin);

  fastify.get('/', controller.list);

  fastify.post(
    '/',
    {
      schema: {
        body: {
          type: 'object',
          required: ['name', 'host'],
          additionalProperties: false,
          properties: {
            name: { type: 'string', minLength: 2, maxLength: 80 },
            host: { type: 'string', minLength: 2, maxLength: 200 },
            protocol: { type: 'string', enum: ['unix', 'tcp', 'tls', 'ssh'] },
            port: { type: ['integer', 'null'], minimum: 1, maximum: 65535 },
            environment: { type: 'string', enum: ['local', 'staging', 'production'] }
          }
        }
      }
    },
    controller.create
  );

  fastify.post(
    '/:id/connection',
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
            action: { type: 'string', enum: ['connect', 'disconnect'] }
          }
        }
      }
    },
    controller.connection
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
