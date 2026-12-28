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
    },

    async listContainers(request, reply) {
      try {
        const result = await hostService.listHostContainers(request.params.id, request.query);
        if (!result) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        return reply.code(200).send({
          host: result.host,
          data: result.containers,
          stats: result.stats
        });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async containerAction(request, reply) {
      const { id, containerId } = request.params;
      const { action } = request.body;
      try {
        const result = await hostService.containerAction(id, containerId, action);
        if (!result) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        request.server.auditLogService?.writeAudit({
          level: action === 'stop' ? 'warn' : 'info',
          action: `CONTAINER_${action.toUpperCase()}`,
          user: request.user?.email,
          ip: request.ip,
          message: `Host ${result.host.name}: contenedor ${containerId.slice(0, 12)} -> ${action}`
        });
        request.server.wsHub?.broadcastHostsState();
        return reply.code(200).send({ ok: true });
      } catch (err) {
        request.server.auditLogService?.writeAudit({
          level: 'error',
          action: 'CONTAINER_ACTION_ERROR',
          user: request.user?.email,
          ip: request.ip,
          message: `Error en contenedor ${containerId.slice(0, 12)} (${action}): ${err.message}`
        });
        return reply.code(502).send({ error: err.message });
      }
    },

    async removeContainer(request, reply) {
      const { id, containerId } = request.params;
      try {
        const result = await hostService.deleteHostContainer(id, containerId);
        if (!result) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        request.server.auditLogService?.writeAudit({
          level: 'warn',
          action: 'CONTAINER_DELETE',
          user: request.user?.email,
          ip: request.ip,
          message: `Host ${result.host.name}: contenedor eliminado ${containerId.slice(0, 12)}`
        });
        request.server.wsHub?.broadcastHostsState();
        return reply.code(200).send({ ok: true });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async inspectContainer(request, reply) {
      const { id, containerId } = request.params;
      try {
        const result = await hostService.inspectHostContainer(id, containerId);
        if (!result) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        return reply.code(200).send({ data: result.details });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async containerLogs(request, reply) {
      const { id, containerId } = request.params;
      const { tail } = request.query;
      try {
        const result = await hostService.getHostContainerLogs(id, containerId, tail);
        if (!result) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        return reply.code(200).send({ data: result.lines });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    }
  };
}
