// ESM
export function createHostController(hostService) {
  async function assertContainerAccess(request, reply, hostId, containerId) {
    if (request.user?.role !== 'operator') return true;
    const allowed = await request.server.groupService.getAllowedContainersForUser(request.user.id);
    const inspected = await hostService.inspectHostContainer(hostId, containerId);
    if (!inspected || !allowed.has(inspected.details.name)) {
      request.server.auditLogService?.writeAudit({
        level: 'warn',
        action: 'ACCESS_DENIED',
        user: request.user?.email,
        ip: request.ip,
        message: `Operator sin permiso para acceder al contenedor ${containerId.slice(0, 12)}`
      });
      reply.code(403).send({ error: 'No tienes permiso para acceder a este contenedor' });
      return false;
    }
    return true;
  }

  return {
    async list(_request, reply) {
      const hosts = await hostService.listHosts();
      return reply.code(200).send({ data: hosts });
    },

    async create(request, reply) {
      try {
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
      } catch (err) {
        if (err.statusCode) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },

    async testConnection(request, reply) {
      try {
        const metrics = await hostService.testConnection(request.body || {});
        return reply.code(200).send({ ok: true, data: metrics });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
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

        let containers = result.containers;
        let stats = result.stats;

        if (request.user?.role === 'operator') {
          const allowed = await request.server.groupService.getAllowedContainersForUser(
            request.user.id
          );
          containers = containers.filter((c) => allowed.has(c.name));
          const running = containers.filter((c) => c.status === 'running').length;
          stats = {
            total: containers.length,
            running,
            stopped: containers.length - running
          };
        }

        return reply.code(200).send({
          host: result.host,
          data: containers,
          stats
        });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async containerAction(request, reply) {
      const { id, containerId } = request.params;
      const { action } = request.body;
      try {
        if (!(await assertContainerAccess(request, reply, id, containerId))) return;
        const result = await hostService.containerAction(id, containerId, action);
        if (!result) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        const endpoint = `${result.host.protocol}://${result.host.host}${result.host.port ? `:${result.host.port}` : ''}`;
        request.server.dockerLogService?.writeAction({
          level: action === 'stop' ? 'warn' : 'info',
          action: `CONTAINER_${action.toUpperCase()}`,
          user: request.user?.email,
          hostName: result.host.name,
          endpoint,
          containerId,
          message: `Acción ${action} en contenedor ${containerId.slice(0, 12)} (${endpoint})`
        });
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
        request.server.dockerLogService?.writeAction({
          level: 'error',
          action: 'CONTAINER_ACTION_ERROR',
          user: request.user?.email,
          containerId,
          message: `Error en acción ${action} de contenedor ${containerId.slice(0, 12)}: ${err.message}`
        });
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
        if (!(await assertContainerAccess(request, reply, id, containerId))) return;
        const result = await hostService.deleteHostContainer(id, containerId);
        if (!result) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        const endpoint = `${result.host.protocol}://${result.host.host}${result.host.port ? `:${result.host.port}` : ''}`;
        request.server.dockerLogService?.writeAction({
          level: 'warn',
          action: 'CONTAINER_DELETE',
          user: request.user?.email,
          hostName: result.host.name,
          endpoint,
          containerId,
          message: `Contenedor eliminado ${containerId.slice(0, 12)} (${endpoint})`
        });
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
        request.server.dockerLogService?.writeAction({
          level: 'error',
          action: 'CONTAINER_DELETE_ERROR',
          user: request.user?.email,
          containerId,
          message: `Error eliminando contenedor ${containerId.slice(0, 12)}: ${err.message}`
        });
        return reply.code(502).send({ error: err.message });
      }
    },

    async inspectContainer(request, reply) {
      const { id, containerId } = request.params;
      try {
        if (!(await assertContainerAccess(request, reply, id, containerId))) return;
        const result = await hostService.inspectHostContainer(id, containerId);
        if (!result) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        const endpoint = `${result.host.protocol}://${result.host.host}${result.host.port ? `:${result.host.port}` : ''}`;
        request.server.dockerLogService?.writeAction({
          level: 'info',
          action: 'CONTAINER_INSPECT',
          user: request.user?.email,
          hostName: result.host.name,
          endpoint,
          containerId,
          message: `Inspección de contenedor ${result.details.name} (${endpoint})`
        });
        return reply.code(200).send({ data: result.details });
      } catch (err) {
        request.server.dockerLogService?.writeAction({
          level: 'error',
          action: 'CONTAINER_INSPECT_ERROR',
          user: request.user?.email,
          containerId,
          message: `Error inspeccionando contenedor ${containerId.slice(0, 12)}: ${err.message}`
        });
        return reply.code(502).send({ error: err.message });
      }
    },

    async containerLogs(request, reply) {
      const { id, containerId } = request.params;
      const { tail, silent } = request.query;
      try {
        if (!(await assertContainerAccess(request, reply, id, containerId))) return;
        const result = await hostService.getHostContainerLogs(id, containerId, tail);
        if (!result) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        if (!silent) {
          const endpoint = `${result.host.protocol}://${result.host.host}${result.host.port ? `:${result.host.port}` : ''}`;
          request.server.dockerLogService?.writeAction({
            level: 'info',
            action: 'CONTAINER_LOGS',
            user: request.user?.email,
            hostName: result.host.name,
            endpoint,
            containerId,
            message: `Abrió logs del contenedor ${containerId.slice(0, 12)} (tail=${tail || 150}) desde ${request.ip}`
          });
        }
        return reply.code(200).send({ data: result.lines });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async containerStats(request, reply) {
      const { id, containerId } = request.params;
      try {
        if (!(await assertContainerAccess(request, reply, id, containerId))) return;
        const result = await hostService.getHostContainerStats(id, containerId);
        if (!result) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        return reply.code(200).send({ data: result.stats });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async containerProcesses(request, reply) {
      const { id, containerId } = request.params;
      try {
        if (!(await assertContainerAccess(request, reply, id, containerId))) return;
        const result = await hostService.getHostContainerProcesses(id, containerId);
        if (!result) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        return reply.code(200).send({ data: result.top });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async execContainer(request, reply) {
      const { id, containerId } = request.params;
      const { command, shell, user } = request.body;
      try {
        if (!(await assertContainerAccess(request, reply, id, containerId))) return;
        const res = await hostService.execHostContainer(id, containerId, { command, shell, user });
        if (!res) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        const endpoint = `${res.host.protocol}://${res.host.host}${res.host.port ? `:${res.host.port}` : ''}`;
        request.server.dockerLogService?.writeAction({
          level: res.result.exitCode === 0 ? 'info' : 'warn',
          action: 'CONTAINER_EXEC',
          user: request.user?.email,
          hostName: res.host.name,
          endpoint,
          containerId,
          message: `Consola (${shell || 'sh'}, user=${user || 'root'}): "${command}" -> exit ${res.result.exitCode}`
        });
        return reply.code(200).send({ data: res.result });
      } catch (err) {
        request.server.dockerLogService?.writeAction({
          level: 'error',
          action: 'CONTAINER_EXEC_ERROR',
          user: request.user?.email,
          containerId,
          message: `Error consola en ${containerId.slice(0, 12)}: ${err.message}`
        });
        return reply.code(502).send({ error: err.message });
      }
    },

    async recreateContainer(request, reply) {
      const { id, containerId } = request.params;
      try {
        if (!(await assertContainerAccess(request, reply, id, containerId))) return;
        const res = await hostService.recreateHostContainer(id, containerId, request.body);
        if (!res) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        const endpoint = `${res.host.protocol}://${res.host.host}${res.host.port ? `:${res.host.port}` : ''}`;
        request.server.dockerLogService?.writeAction({
          level: 'info',
          action: 'CONTAINER_RECREATE',
          user: request.user?.email,
          hostName: res.host.name,
          endpoint,
          containerId: res.created.id,
          message: `Contenedor editado/recreado: ${res.created.name} (${request.body.image})`
        });
        request.server.auditLogService?.writeAudit({
          level: 'info',
          action: 'CONTAINER_RECREATE',
          user: request.user?.email,
          ip: request.ip,
          message: `Host ${res.host.name}: contenedor editado ${res.created.name}`
        });
        request.server.wsHub?.broadcastHostsState();
        return reply.code(200).send({ data: res.created });
      } catch (err) {
        request.server.dockerLogService?.writeAction({
          level: 'error',
          action: 'CONTAINER_RECREATE_ERROR',
          user: request.user?.email,
          containerId,
          message: `Error editando contenedor ${containerId.slice(0, 12)}: ${err.message}`
        });
        return reply.code(502).send({ error: err.message });
      }
    }
  };
}
