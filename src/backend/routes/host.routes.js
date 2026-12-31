// ESM
import { createHostController } from '../controllers/host.controller.js';

export async function hostRoutes(fastify) {
  const controller = createHostController(fastify.hostService);

  fastify.get('/', { preHandler: [fastify.requireRoles(['admin', 'operator', 'auditor'])] }, controller.list);

  fastify.post(
    '/',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        body: {
          type: 'object',
          required: ['host'],
          additionalProperties: false,
          properties: {
            name: { type: 'string', maxLength: 80 },
            host: { type: 'string', minLength: 2, maxLength: 200 },
            protocol: { type: 'string', enum: ['unix'] },
            port: { type: ['integer', 'null'] },
            environment: { type: 'string', enum: ['local'] }
          }
        }
      }
    },
    controller.create
  );

  fastify.post(
    '/test',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        body: {
          type: 'object',
          required: ['host'],
          additionalProperties: false,
          properties: {
            host: { type: 'string', minLength: 2, maxLength: 200 }
          }
        }
      }
    },
    controller.testConnection
  );

  fastify.post(
    '/:id/connection',
    {
      preHandler: [fastify.requireAdmin],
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
      preHandler: [fastify.requireAdmin],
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
      preHandler: [fastify.requireRoles(['admin', 'operator', 'auditor'])],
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
      preHandler: [fastify.requireRoles(['admin', 'operator'])],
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
      preHandler: [fastify.requireAdmin],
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
      preHandler: [fastify.requireRoles(['admin', 'operator', 'auditor'])],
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
      preHandler: [fastify.requireRoles(['admin', 'operator', 'auditor'])],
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
            tail: { type: 'integer', minimum: 10, maximum: 1000 },
            silent: { type: 'integer', enum: [0, 1] }
          }
        }
      }
    },
    controller.containerLogs
  );

  fastify.get(
    '/:id/containers/:containerId/stats',
    {
      preHandler: [fastify.requireRoles(['admin', 'operator', 'auditor'])],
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
      preHandler: [fastify.requireRoles(['admin', 'operator', 'auditor'])],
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
      preHandler: [fastify.requireRoles(['admin', 'operator'])],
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

  fastify.post(
    '/:id/containers/:containerId/recreate',
    {
      preHandler: [fastify.requireRoles(['admin', 'operator'])],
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
          required: ['name', 'image'],
          additionalProperties: false,
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 120, pattern: '^[a-zA-Z0-9._-]+$' },
            image: { type: 'string', minLength: 1, maxLength: 200 },
            cmd: { type: 'string', maxLength: 500 },
            entrypoint: { type: 'string', maxLength: 300 },
            workingDir: { type: 'string', maxLength: 300 },
            restartPolicy: { type: 'string', enum: ['no', 'always', 'unless-stopped', 'on-failure'] },
            networkMode: { type: 'string', maxLength: 100 },
            pullImage: { type: 'boolean' },
            startAfterUpdate: { type: 'boolean' },
            privileged: { type: 'boolean' },
            memoryMb: { type: ['number', 'null'], minimum: 0 },
            cpus: { type: ['number', 'null'], minimum: 0 },
            ports: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  hostPort: { type: 'string', maxLength: 16 },
                  containerPort: { type: 'string', maxLength: 16 },
                  protocol: { type: 'string', enum: ['tcp', 'udp'] }
                }
              }
            },
            volumes: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  source: { type: 'string', maxLength: 300 },
                  destination: { type: 'string', maxLength: 300 },
                  rw: { type: 'boolean' }
                }
              }
            },
            env: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  key: { type: 'string', maxLength: 120 },
                  value: { type: 'string', maxLength: 1000 }
                }
              }
            },
            labels: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  key: { type: 'string', maxLength: 160 },
                  value: { type: 'string', maxLength: 500 }
                }
              }
            }
          }
        }
      }
    },
    controller.recreateContainer
  );

  fastify.get(
    '/:id/images',
    {
      preHandler: [fastify.requireRoles(['admin', 'operator', 'auditor'])],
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
            search: { type: 'string', maxLength: 100 }
          }
        }
      }
    },
    controller.listImages
  );

  fastify.delete(
    '/:id/images/:imageId',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        params: {
          type: 'object',
          required: ['id', 'imageId'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' },
            imageId: { type: 'string', minLength: 3, maxLength: 128 }
          }
        },
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            force: { type: 'string', enum: ['0', '1', 'true', 'false'] }
          }
        }
      }
    },
    controller.removeImage
  );

  fastify.post(
    '/:id/images/prune',
    {
      preHandler: [fastify.requireAdmin],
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
    controller.pruneImages
  );

  fastify.get(
    '/:id/images/:imageId/inspect',
    {
      preHandler: [fastify.requireRoles(['admin', 'operator', 'auditor'])],
      schema: {
        params: {
          type: 'object',
          required: ['id', 'imageId'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' },
            imageId: { type: 'string', minLength: 3, maxLength: 128 }
          }
        }
      }
    },
    controller.inspectImage
  );

  fastify.get(
    '/:id/system/df',
    {
      preHandler: [fastify.requireRoles(['admin', 'operator', 'auditor'])],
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
    controller.systemDf
  );

  fastify.get(
    '/:id/networks',
    {
      preHandler: [fastify.requireRoles(['admin', 'operator', 'auditor'])],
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
            search: { type: 'string', maxLength: 100 }
          }
        }
      }
    },
    controller.listNetworks
  );

  fastify.get(
    '/:id/networks/:networkId/inspect',
    {
      preHandler: [fastify.requireRoles(['admin', 'operator', 'auditor'])],
      schema: {
        params: {
          type: 'object',
          required: ['id', 'networkId'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' },
            networkId: { type: 'string', minLength: 3, maxLength: 128 }
          }
        }
      }
    },
    controller.inspectNetwork
  );

  fastify.post(
    '/:id/networks',
    {
      preHandler: [fastify.requireAdmin],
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
          required: ['name'],
          additionalProperties: false,
          properties: {
            name: { type: 'string', minLength: 2, maxLength: 80, pattern: '^[a-zA-Z0-9._-]+$' },
            driver: { type: 'string', enum: ['bridge', 'overlay', 'macvlan', 'ipvlan'] },
            subnet: { type: 'string', maxLength: 64 },
            gateway: { type: 'string', maxLength: 64 },
            internal: { type: 'boolean' },
            attachable: { type: 'boolean' }
          }
        }
      }
    },
    controller.createNetwork
  );

  fastify.delete(
    '/:id/networks/:networkId',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        params: {
          type: 'object',
          required: ['id', 'networkId'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' },
            networkId: { type: 'string', minLength: 3, maxLength: 128 }
          }
        }
      }
    },
    controller.removeNetwork
  );

  fastify.post(
    '/:id/networks/prune',
    {
      preHandler: [fastify.requireAdmin],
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
    controller.pruneNetworks
  );

  fastify.post(
    '/:id/networks/:networkId/connect',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        params: {
          type: 'object',
          required: ['id', 'networkId'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' },
            networkId: { type: 'string', minLength: 3, maxLength: 128 }
          }
        },
        body: {
          type: 'object',
          required: ['containerId'],
          additionalProperties: false,
          properties: {
            containerId: { type: 'string', minLength: 2, maxLength: 128 }
          }
        }
      }
    },
    controller.connectNetworkContainer
  );

  fastify.post(
    '/:id/networks/:networkId/disconnect',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        params: {
          type: 'object',
          required: ['id', 'networkId'],
          properties: {
            id: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[a-zA-Z0-9-]+$' },
            networkId: { type: 'string', minLength: 3, maxLength: 128 }
          }
        },
        body: {
          type: 'object',
          required: ['containerId'],
          additionalProperties: false,
          properties: {
            containerId: { type: 'string', minLength: 2, maxLength: 128 }
          }
        }
      }
    },
    controller.disconnectNetworkContainer
  );
}
