// ESM
export function createHostController(hostService) {
  return {
    async list(_request, reply) {
      const hosts = await hostService.listHosts();
      return reply.code(200).send({ data: hosts });
    },

    async create(request, reply) {
      const host = await hostService.createHost(request.body);
      request.server.wsHub?.broadcastHostsState();
      return reply.code(201).send({ data: host });
    },

    async connection(request, reply) {
      try {
        const updated = await hostService.toggleConnection(request.params.id, request.body.action);
        if (!updated) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        request.server.wsHub?.broadcastHostsState();
        return reply.code(200).send({ data: updated });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async remove(request, reply) {
      const deleted = await hostService.deleteHost(request.params.id);
      if (!deleted) {
        return reply.code(404).send({ error: 'Host no encontrado' });
      }
      request.server.wsHub?.broadcastHostsState();
      return reply.code(200).send({ ok: true });
    }
  };
}
