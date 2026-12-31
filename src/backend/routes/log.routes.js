// ESM
import { createLogController } from '../controllers/log.controller.js';

export async function logRoutes(fastify) {
  const controller = createLogController({
    healthLogService: fastify.healthLogService,
    loggers: fastify.loggers
  });

  fastify.get(
    '/health',
    {
      preHandler: [fastify.requireRoles(['admin', 'auditor'])],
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

  fastify.get('/files', { preHandler: [fastify.requireRoles(['admin', 'auditor'])] }, controller.listFiles);

  fastify.get(
    '/files/:fileName',
    {
      preHandler: [fastify.requireRoles(['admin', 'auditor'])],
      schema: {
        params: {
          type: 'object',
          required: ['fileName'],
          properties: {
            fileName: {
              type: 'string',
              maxLength: 120,
              pattern: '^[a-zA-Z0-9._-]+-\\d{4}-\\d{2}-\\d{2}\\.log(\\.tar\\.gz)?$'
            }
          }
        },
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 500 }
          }
        }
      }
    },
    controller.readFile
  );

  fastify.get(
    '/files/:fileName/download',
    {
      preHandler: [fastify.requireRoles(['admin', 'auditor'])],
      schema: {
        params: {
          type: 'object',
          required: ['fileName'],
          properties: {
            fileName: {
              type: 'string',
              maxLength: 120,
              pattern: '^[a-zA-Z0-9._-]+-\\d{4}-\\d{2}-\\d{2}\\.log(\\.tar\\.gz)?$'
            }
          }
        }
      }
    },
    controller.downloadFile
  );

  fastify.get(
    '/previous-day/download',
    {
      preHandler: [fastify.requireRoles(['admin', 'auditor'])]
    },
    controller.downloadPreviousDay
  );

  fastify.post(
    '/settings',
    {
      preHandler: [fastify.requireAdmin],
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

  fastify.get(
    '/channels',
    { preHandler: [fastify.requireAdmin] },
    controller.getLogChannels
  );

  fastify.post(
    '/channels',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            app: { type: 'boolean' },
            docker: { type: 'boolean' },
            health: { type: 'boolean' },
            cron: { type: 'boolean' }
          }
        }
      }
    },
    controller.updateLogChannels
  );

  fastify.get(
    '/stats-tolerance',
    { preHandler: [fastify.requireAdmin] },
    controller.getStatsTolerance
  );

  fastify.post(
    '/stats-tolerance',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            cpuPercent: { type: 'number', minimum: 0, maximum: 100 },
            memoryMb: { type: 'number', minimum: 0, maximum: 102400 },
            networkKb: { type: 'number', minimum: 0, maximum: 10485760 }
          }
        }
      }
    },
    controller.updateStatsTolerance
  );

  fastify.get(
    '/native-cursors',
    { preHandler: [fastify.requireAdmin] },
    controller.listNativeCursors
  );

  fastify.post(
    '/native-cursors/reset',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            fromDate: { type: 'string', maxLength: 32 }
          }
        }
      }
    },
    controller.resetNativeCursors
  );

  fastify.post(
    '/native-retention',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        body: {
          type: 'object',
          required: ['mode'],
          additionalProperties: false,
          properties: {
            mode: { type: 'string', enum: ['unlimited', 'rotating'] }
          }
        }
      }
    },
    controller.updateNativeRetention
  );
}
