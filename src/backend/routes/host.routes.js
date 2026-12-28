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

  fastify.get(
    '/:id/containers',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' }
          }
        },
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
    controller.listContainers
  );

  fastify.post(
    '/:id/containers/:containerId/action',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id', 'containerId'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' },
            containerId: { type: 'string', minLength: 3, maxLength: 128, pattern: '^[a-zA-Z0-9._-]+$' }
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
    controller.containerAction
  );

  fastify.delete(
    '/:id/containers/:containerId',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id', 'containerId'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' },
            containerId: { type: 'string', minLength: 3, maxLength: 128, pattern: '^[a-zA-Z0-9._-]+$' }
          }
        }
      }
    },
    controller.removeContainer
  );

  fastify.get(
    '/:id/containers/:containerId/inspect',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id', 'containerId'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' },
            containerId: { type: 'string', minLength: 3, maxLength: 128, pattern: '^[a-zA-Z0-9._-]+$' }
          }
        }
      }
    },
    controller.inspectContainer
  );

  fastify.get(
    '/:id/containers/:containerId/logs',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id', 'containerId'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' },
            containerId: { type: 'string', minLength: 3, maxLength: 128, pattern: '^[a-zA-Z0-9._-]+$' }
          }
        },
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            tail: { type: 'integer', minimum: 10, maximum: 1000 }
          }
        }
      }
    },
    controller.containerLogs
  );

  fastify.get(
    '/:id/containers/:containerId/stats',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id', 'containerId'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' },
            containerId: { type: 'string', minLength: 3, maxLength: 128, pattern: '^[a-zA-Z0-9._-]+$' }
          }
        }
      }
    },
    controller.containerStats
  );

  fastify.get(
    '/:id/containers/:containerId/top',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id', 'containerId'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' },
            containerId: { type: 'string', minLength: 3, maxLength: 128, pattern: '^[a-zA-Z0-9._-]+$' }
          }
        }
      }
    },
    controller.containerProcesses
  );

  fastify.post(
    '/:id/containers/:containerId/exec',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id', 'containerId'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' },
            containerId: { type: 'string', minLength: 3, maxLength: 128, pattern: '^[a-zA-Z0-9._-]+$' }
          }
        },
        body: {
          type: 'object',
          required: ['command'],
          additionalProperties: false,
          properties: {
            command: { type: 'string', minLength: 1, maxLength: 500 },
            shell: { type: 'string', enum: ['sh', 'bash'] },
            user: { type: 'string', maxLength: 64, pattern: '^[a-zA-Z0-9._:-]*$' }
          }
        }
      }
    },
    controller.execContainer
  );
}
