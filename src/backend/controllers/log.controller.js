// ESM
export function createLogController({ healthLogService, loggers = [] }) {
  return {
    async listHealthLogs(request, reply) {
      const { hostId, limit } = request.query;
      const entries = healthLogService.readLogs({ hostId, limit });
      const retentionDays = healthLogService.getRetentionDays();
      return reply.code(200).send({
        data: entries,
        retentionDays
      });
    },

    async listFiles(_request, reply) {
      const allFiles = loggers
        .flatMap((logger) => logger.listFiles())
        .sort((a, b) => b.date.localeCompare(a.date) || a.type.localeCompare(b.type));
      const retentionDays = healthLogService.getRetentionDays();
      return reply.code(200).send({
        data: allFiles,
        retentionDays
      });
    },

    async readFile(request, reply) {
      const { fileName } = request.params;
      const { limit } = request.query;

      for (const logger of loggers) {
        const entries = logger.readFile(fileName, { limit });
        if (entries !== null) {
          return reply.code(200).send({
            fileName,
            data: entries
          });
        }
      }

      return reply.code(404).send({ error: 'Archivo de log no encontrado' });
    },

    async updateSettings(request, reply) {
      const retentionDays = healthLogService.setRetentionDays(request.body.retentionDays);
      for (const logger of loggers) {
        logger.pruneOldLogs();
      }
      request.server.auditLogService?.writeAudit({
        level: 'info',
        action: 'CONFIG_LOG_RETENTION',
        user: request.user?.email,
        ip: request.ip,
        message: `Retención de logs actualizada a ${retentionDays} días`
      });
      return reply.code(200).send({
        data: { retentionDays }
      });
    }
  };
}
