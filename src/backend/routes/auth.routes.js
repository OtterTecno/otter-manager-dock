// ESM
import { createAuthController } from '../controllers/auth.controller.js';

export async function authRoutes(fastify) {
  const controller = createAuthController(fastify.authService);

  fastify.post(
    '/login',
    {
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password'],
          additionalProperties: false,
          properties: {
            email: { type: 'string', format: 'email', maxLength: 160 },
            password: { type: 'string', minLength: 8, maxLength: 128 }
          }
        }
      }
    },
    controller.login
  );

  fastify.get('/me', controller.me);

  fastify.post('/logout', { preHandler: [fastify.requireAdmin] }, controller.logout);
}
