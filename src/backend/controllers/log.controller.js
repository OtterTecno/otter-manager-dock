// ESM
export function createLogController(healthLogService) {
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

    async updateSettings(request, reply) {
      const retentionDays = healthLogService.setRetentionDays(request.body.retentionDays);
      return reply.code(200).send({
        data: { retentionDays }
      });
    }
  };
}
