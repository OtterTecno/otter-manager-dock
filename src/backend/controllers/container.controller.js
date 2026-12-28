// ESM
export function createContainerController(containerService) {
  return {
    async list(request, reply) {
      const { status, search } = request.query;
      const containers = await containerService.listContainers({ status, search });
      return reply.code(200).send({ data: containers });
    },

    async stats(_request, reply) {
      const stats = await containerService.getStats();
      return reply.code(200).send({ data: stats });
    },

    async create(request, reply) {
      const created = await containerService.createContainer(request.body);
      return reply.code(201).send({ data: created });
    },

    async action(request, reply) {
      const { id } = request.params;
      const { action } = request.body;
      const updated = await containerService.setContainerAction(id, action);
      if (!updated) {
        return reply.code(404).send({ error: 'Container not found' });
      }
      return reply.code(200).send({ data: updated });
    },

    async remove(request, reply) {
      const { id } = request.params;
      const deleted = await containerService.removeContainer(id);
      if (!deleted) {
        return reply.code(404).send({ error: 'Container not found' });
      }
      return reply.code(200).send({ ok: true });
    }
  };
}
