// ESM
export function createJobController(schedulerService) {
  return {
    async list(_request, reply) {
      const jobs = await schedulerService.listJobs();
      return reply.code(200).send({ data: jobs });
    },

    async update(request, reply) {
      const updated = await schedulerService.updateJob(request.params.id, request.body);
      if (!updated) {
        return reply.code(404).send({ error: 'Proceso no encontrado' });
      }
      request.server.auditLogService?.writeAudit({
        level: 'info',
        action: 'CONFIG_JOB_UPDATE',
        user: request.user?.email,
        ip: request.ip,
        message: `Configuración actualizada para ${updated.name}: activo=${updated.enabled}, intervalo=${updated.intervalSeconds}s`
      });
      return reply.code(200).send({ data: updated });
    },

    async runNow(request, reply) {
      const result = await schedulerService.runJobNow(request.params.id);
      if (!result) {
        return reply.code(404).send({ error: 'Proceso no encontrado' });
      }
      request.server.auditLogService?.writeAudit({
        level: result.lastStatus === 'ok' ? 'info' : 'error',
        action: 'JOB_RUN_MANUAL',
        user: request.user?.email,
        ip: request.ip,
        message: `Ejecución manual de ${result.name}: ${result.lastStatus}`
      });
      return reply.code(200).send({ data: result });
    }
  };
}
