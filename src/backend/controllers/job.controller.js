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
      return reply.code(200).send({ data: updated });
    },

    async runNow(request, reply) {
      const result = await schedulerService.runJobNow(request.params.id);
      if (!result) {
        return reply.code(404).send({ error: 'Proceso no encontrado' });
      }
      return reply.code(200).send({ data: result });
    }
  };
}
