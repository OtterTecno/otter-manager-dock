// ESM
export async function backupRoutes(fastify) {
  const backupService = fastify.backupService;

  fastify.addHook('preHandler', fastify.requireAdmin);

  fastify.get('/', async (_request, reply) => {
    const items = backupService.listBackupPoints();
    return reply.code(200).send({ data: items });
  });

  fastify.post(
    '/',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            label: { type: 'string', maxLength: 60 }
          }
        }
      }
    },
    async (request, reply) => {
      const created = backupService.createBackupPoint(request.body?.label || '');
      fastify.auditLogService?.writeAudit({
        level: 'info',
        action: 'BACKUP_CREATE',
        user: request.user?.email,
        ip: request.ip,
        message: `Punto de backup creado: ${created.fileName} (${created.label})`
      });
      return reply.code(201).send({ data: created });
    }
  );

  fastify.get('/export', async (request, reply) => {
    const snapshot = backupService.buildSnapshot('export');
    const dateStr = new Date().toISOString().slice(0, 10);
    const fileName = `otter-dock-config-${dateStr}.json`;
    fastify.auditLogService?.writeAudit({
      level: 'info',
      action: 'BACKUP_EXPORT',
      user: request.user?.email,
      ip: request.ip,
      message: `Configuración exportada: ${fileName}`
    });
    return reply
      .header('Content-Type', 'application/json; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${fileName}"`)
      .code(200)
      .send(JSON.stringify(snapshot, null, 2));
  });

  fastify.post('/import', async (request, reply) => {
    try {
      const res = backupService.restoreSnapshot(request.body);
      fastify.schedulerService?.stopAll();
      await fastify.schedulerService?.startAllEnabled();
      fastify.wsHub?.broadcastHostsState();
      fastify.auditLogService?.writeAudit({
        level: 'warn',
        action: 'BACKUP_IMPORT',
        user: request.user?.email,
        ip: request.ip,
        message: 'Configuración importada desde archivo JSON'
      });
      return reply.code(200).send({ data: res });
    } catch (err) {
      return reply.code(err.statusCode || 400).send({ error: err.message });
    }
  });

  fastify.get(
    '/:fileName/download',
    {
      schema: {
        params: {
          type: 'object',
          required: ['fileName'],
          properties: {
            fileName: { type: 'string', maxLength: 120, pattern: '^backup-[a-zA-Z0-9._-]+\\.json$' }
          }
        }
      }
    },
    async (request, reply) => {
      const data = backupService.readBackupFile(request.params.fileName);
      if (!data) return reply.code(404).send({ error: 'Punto de backup no encontrado' });
      return reply
        .header('Content-Type', 'application/json; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${request.params.fileName}"`)
        .code(200)
        .send(JSON.stringify(data, null, 2));
    }
  );

  fastify.post(
    '/:fileName/restore',
    {
      schema: {
        params: {
          type: 'object',
          required: ['fileName'],
          properties: {
            fileName: { type: 'string', maxLength: 120, pattern: '^backup-[a-zA-Z0-9._-]+\\.json$' }
          }
        }
      }
    },
    async (request, reply) => {
      const snapshot = backupService.readBackupFile(request.params.fileName);
      if (!snapshot) return reply.code(404).send({ error: 'Punto de backup no encontrado' });
      try {
        const res = backupService.restoreSnapshot(snapshot);
        fastify.schedulerService?.stopAll();
        await fastify.schedulerService?.startAllEnabled();
        fastify.wsHub?.broadcastHostsState();
        fastify.auditLogService?.writeAudit({
          level: 'warn',
          action: 'BACKUP_RESTORE',
          user: request.user?.email,
          ip: request.ip,
          message: `Configuración restaurada desde punto de backup: ${request.params.fileName}`
        });
        return reply.code(200).send({ data: res });
      } catch (err) {
        return reply.code(err.statusCode || 400).send({ error: err.message });
      }
    }
  );

  fastify.delete(
    '/:fileName',
    {
      schema: {
        params: {
          type: 'object',
          required: ['fileName'],
          properties: {
            fileName: { type: 'string', maxLength: 120, pattern: '^backup-[a-zA-Z0-9._-]+\\.json$' }
          }
        }
      }
    },
    async (request, reply) => {
      const deleted = backupService.deleteBackupPoint(request.params.fileName);
      if (!deleted) return reply.code(404).send({ error: 'Punto de backup no encontrado' });
      fastify.auditLogService?.writeAudit({
        level: 'warn',
        action: 'BACKUP_DELETE',
        user: request.user?.email,
        ip: request.ip,
        message: `Punto de backup eliminado: ${request.params.fileName}`
      });
      return reply.code(200).send({ ok: true });
    }
  );
}
