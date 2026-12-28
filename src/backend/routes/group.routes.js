// ESM
import { createGroupController } from '../controllers/group.controller.js';

export async function groupRoutes(fastify) {
  const controller = createGroupController(fastify.groupService);

  fastify.addHook('preHandler', fastify.requireAdmin);

  fastify.get('/', controller.list);

  fastify.post(
    '/',
    {
      schema: {
        body: {
          type: 'object',
          required: ['name'],
          additionalProperties: false,
          properties: {
            name: { type: 'string', minLength: 2, maxLength: 80 },
            description: { type: 'string', maxLength: 200 },
            userIds: { type: 'array', items: { type: 'string', maxLength: 64 } },
            containerNames: { type: 'array', items: { type: 'string', maxLength: 120 } }
          }
        }
      }
    },
    controller.create
  );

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
            name: { type: 'string', minLength: 2, maxLength: 80 },
            description: { type: 'string', maxLength: 200 },
            userIds: { type: 'array', items: { type: 'string', maxLength: 64 } },
            containerNames: { type: 'array', items: { type: 'string', maxLength: 120 } }
          }
        }
      }
    },
    controller.update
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
