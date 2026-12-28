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
      request.server.auditLogService?.writeAudit({
        level: 'info',
        action: 'CONTAINER_CREATE',
        user: request.user?.email,
        ip: request.ip,
        message: `Contenedor creado: ${created.name} (${created.image})`
      });
      return reply.code(201).send({ data: created });
    },

    async action(request, reply) {
      const { id } = request.params;
      const { action } = request.body;
      const updated = await containerService.setContainerAction(id, action);
      if (!updated) {
        return reply.code(404).send({ error: 'Container not found' });
      }
      request.server.auditLogService?.writeAudit({
        level: action === 'stop' ? 'warn' : 'info',
        action: `CONTAINER_${action.toUpperCase()}`,
        user: request.user?.email,
        ip: request.ip,
        message: `Contenedor ${updated.name}: acción ${action} ejecutada`
      });
      return reply.code(200).send({ data: updated });
    },

    async remove(request, reply) {
      const { id } = request.params;
      const deleted = await containerService.removeContainer(id);
      if (!deleted) {
        return reply.code(404).send({ error: 'Container not found' });
      }
      request.server.auditLogService?.writeAudit({
        level: 'warn',
        action: 'CONTAINER_DELETE',
        user: request.user?.email,
        ip: request.ip,
        message: `Contenedor eliminado: ${id}`
      });
      return reply.code(200).send({ ok: true });
    }
  };
}
