// ESM
import { createUserController } from '../controllers/user.controller.js';

export async function userRoutes(fastify) {
  const controller = createUserController(fastify.userService);

  fastify.addHook('preHandler', fastify.requireAdmin);

  fastify.get('/', controller.list);

  fastify.post(
    '/',
    {
      schema: {
        body: {
          type: 'object',
          required: ['email', 'name', 'password'],
          additionalProperties: false,
          properties: {
            email: { type: 'string', format: 'email', maxLength: 160 },
            name: { type: 'string', minLength: 2, maxLength: 80 },
            role: { type: 'string', enum: ['admin', 'operator', 'auditor'] },
            password: { type: 'string', minLength: 8, maxLength: 128 }
          }
        }
      }
    },
    controller.create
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
