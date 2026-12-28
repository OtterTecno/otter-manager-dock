// ESM
export function createHostController(hostService) {
  return {
    async list(_request, reply) {
      const hosts = await hostService.listHosts();
      return reply.code(200).send({ data: hosts });
    },

    async create(request, reply) {
      const host = await hostService.createHost(request.body);
      request.server.auditLogService?.writeAudit({
        level: 'info',
        action: 'HOST_CREATE',
        user: request.user?.email,
        ip: request.ip,
        message: `Host registrado: ${host.name} (${host.protocol}://${host.host})`
      });
      request.server.wsHub?.broadcastHostsState();
      return reply.code(201).send({ data: host });
    },

    async connection(request, reply) {
      const { action } = request.body;
      try {
        const updated = await hostService.toggleConnection(request.params.id, action);
        if (!updated) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        request.server.auditLogService?.writeAudit({
          level: action === 'connect' ? 'info' : 'warn',
          action: action === 'connect' ? 'HOST_CONNECT' : 'HOST_DISCONNECT',
          user: request.user?.email,
          ip: request.ip,
          message:
            action === 'connect'
              ? `Host conectado: ${updated.name} (${updated.protocol}://${updated.host})`
              : `Host desconectado: ${updated.name} (${updated.protocol}://${updated.host})`
        });
        request.server.wsHub?.broadcastHostsState();
        return reply.code(200).send({ data: updated });
      } catch (err) {
        request.server.auditLogService?.writeAudit({
          level: 'error',
          action: 'HOST_CONNECT_ERROR',
          user: request.user?.email,
          ip: request.ip,
          message: `Error al ${action} host ${request.params.id}: ${err.message}`
        });
        return reply.code(502).send({ error: err.message });
      }
    },

    async remove(request, reply) {
      const deleted = await hostService.deleteHost(request.params.id);
      if (!deleted) {
        return reply.code(404).send({ error: 'Host no encontrado' });
      }
      request.server.auditLogService?.writeAudit({
        level: 'warn',
        action: 'HOST_DELETE',
        user: request.user?.email,
        ip: request.ip,
        message: `Host eliminado: ${request.params.id}`
      });
      request.server.wsHub?.broadcastHostsState();
      return reply.code(200).send({ ok: true });
    }
  };
}
