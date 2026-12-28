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
    },

    async listImages(request, reply) {
      try {
        const result = await hostService.listHostImages(request.params.id, request.query);
        if (!result) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        let images = result.images;
        if (request.user?.role === 'operator') {
          const allowed = await request.server.groupService.getAllowedContainersForUser(
            request.user.id
          );
          images = images.map((img) => {
            const visibleContainers = (img.containers || []).filter((c) => allowed.has(c.name));
            return {
              ...img,
              containers: visibleContainers,
              containersCount: visibleContainers.length,
              inUse: visibleContainers.length > 0
            };
          });
        }
        return reply.code(200).send({
          host: result.host,
          data: images,
          stats: result.stats
        });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async removeImage(request, reply) {
      if (request.user?.role !== 'admin') {
        return reply.code(403).send({ error: 'Solo el administrador puede eliminar imágenes' });
      }
      const { id, imageId } = request.params;
      const force = request.query?.force === '1' || request.query?.force === 'true';
      try {
        const res = await hostService.deleteHostImage(id, imageId, force);
        if (!res) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        const endpoint = `${res.host.protocol}://${res.host.host}${res.host.port ? `:${res.host.port}` : ''}`;
        request.server.dockerLogService?.writeAction({
          level: 'warn',
          action: 'IMAGE_DELETE',
          user: request.user?.email,
          hostName: res.host.name,
          endpoint,
          message: `Imagen eliminada: ${imageId.slice(0, 19)}`
        });
        request.server.auditLogService?.writeAudit({
          level: 'warn',
          action: 'IMAGE_DELETE',
          user: request.user?.email,
          ip: request.ip,
          message: `Host ${res.host.name}: imagen eliminada ${imageId.slice(0, 19)}`
        });
        return reply.code(200).send({ ok: true });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async pruneImages(request, reply) {
      if (request.user?.role !== 'admin') {
        return reply.code(403).send({ error: 'Solo el administrador puede limpiar imágenes' });
      }
      const { id } = request.params;
      try {
        const res = await hostService.pruneHostImages(id);
        if (!res) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        const endpoint = `${res.host.protocol}://${res.host.host}${res.host.port ? `:${res.host.port}` : ''}`;
        request.server.dockerLogService?.writeAction({
          level: 'warn',
          action: 'IMAGE_PRUNE',
          user: request.user?.email,
          hostName: res.host.name,
          endpoint,
          message: `Limpieza de imágenes sin uso: ${res.result.deleted} eliminadas (${res.result.reclaimedLabel} liberados)`
        });
        request.server.auditLogService?.writeAudit({
          level: 'warn',
          action: 'IMAGE_PRUNE',
          user: request.user?.email,
          ip: request.ip,
          message: `Host ${res.host.name}: prune imágenes (${res.result.deleted} eliminadas, ${res.result.reclaimedLabel})`
        });
        return reply.code(200).send({ data: res.result });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async inspectImage(request, reply) {
      try {
        const res = await hostService.inspectHostImage(request.params.id, request.params.imageId);
        if (!res) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        return reply.code(200).send({ data: res.details });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async systemDf(request, reply) {
      try {
        const res = await hostService.getHostSystemDf(request.params.id);
        if (!res) {
          return reply.code(404).send({ error: 'Host no encontrado' });
        }
        return reply.code(200).send({ data: res.df });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async listNetworks(request, reply) {
      try {
        const result = await hostService.listHostNetworks(request.params.id, request.query);
        if (!result) return reply.code(404).send({ error: 'Host no encontrado' });
        let networks = result.networks;
        if (request.user?.role === 'operator') {
          const allowed = await request.server.groupService.getAllowedContainersForUser(
            request.user.id
          );
          networks = networks.map((net) => {
            const visibleContainers = (net.containers || []).filter((c) => allowed.has(c.name));
            return {
              ...net,
              containers: visibleContainers,
              containersCount: visibleContainers.length,
              inUse: visibleContainers.length > 0
            };
          });
        }
        return reply.code(200).send({
          host: result.host,
          data: networks,
          stats: result.stats
        });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async inspectNetwork(request, reply) {
      try {
        const res = await hostService.inspectHostNetwork(request.params.id, request.params.networkId);
        if (!res) return reply.code(404).send({ error: 'Host no encontrado' });
        let details = res.details;
        if (request.user?.role === 'operator' && details) {
          const allowed = await request.server.groupService.getAllowedContainersForUser(
            request.user.id
          );
          details = {
            ...details,
            containers: (details.containers || []).filter((c) => allowed.has(c.name))
          };
        }
        return reply.code(200).send({ data: details });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async createNetwork(request, reply) {
      if (request.user?.role !== 'admin') {
        return reply.code(403).send({ error: 'Solo el administrador puede crear redes' });
      }
      try {
        const res = await hostService.createHostNetwork(request.params.id, request.body);
        if (!res) return reply.code(404).send({ error: 'Host no encontrado' });
        const endpoint = `${res.host.protocol}://${res.host.host}${res.host.port ? `:${res.host.port}` : ''}`;
        request.server.dockerLogService?.writeAction({
          level: 'info',
          action: 'NETWORK_CREATE',
          user: request.user?.email,
          hostName: res.host.name,
          endpoint,
          message: `Red creada: ${res.created.name} (${request.body.driver || 'bridge'})`
        });
        request.server.auditLogService?.writeAudit({
          level: 'info',
          action: 'NETWORK_CREATE',
          user: request.user?.email,
          ip: request.ip,
          message: `Host ${res.host.name}: red creada ${res.created.name}`
        });
        return reply.code(201).send({ data: res.created });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async removeNetwork(request, reply) {
      if (request.user?.role !== 'admin') {
        return reply.code(403).send({ error: 'Solo el administrador puede eliminar redes' });
      }
      const { id, networkId } = request.params;
      try {
        const res = await hostService.deleteHostNetwork(id, networkId);
        if (!res) return reply.code(404).send({ error: 'Host no encontrado' });
        const endpoint = `${res.host.protocol}://${res.host.host}${res.host.port ? `:${res.host.port}` : ''}`;
        request.server.dockerLogService?.writeAction({
          level: 'warn',
          action: 'NETWORK_DELETE',
          user: request.user?.email,
          hostName: res.host.name,
          endpoint,
          message: `Red eliminada: ${networkId.slice(0, 12)}`
        });
        request.server.auditLogService?.writeAudit({
          level: 'warn',
          action: 'NETWORK_DELETE',
          user: request.user?.email,
          ip: request.ip,
          message: `Host ${res.host.name}: red eliminada ${networkId.slice(0, 12)}`
        });
        return reply.code(200).send({ ok: true });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async pruneNetworks(request, reply) {
      if (request.user?.role !== 'admin') {
        return reply.code(403).send({ error: 'Solo el administrador puede limpiar redes' });
      }
      try {
        const res = await hostService.pruneHostNetworks(request.params.id);
        if (!res) return reply.code(404).send({ error: 'Host no encontrado' });
        const endpoint = `${res.host.protocol}://${res.host.host}${res.host.port ? `:${res.host.port}` : ''}`;
        request.server.dockerLogService?.writeAction({
          level: 'warn',
          action: 'NETWORK_PRUNE',
          user: request.user?.email,
          hostName: res.host.name,
          endpoint,
          message: `Limpieza de redes sin uso: ${res.result.deleted} eliminadas`
        });
        request.server.auditLogService?.writeAudit({
          level: 'warn',
          action: 'NETWORK_PRUNE',
          user: request.user?.email,
          ip: request.ip,
          message: `Host ${res.host.name}: prune redes (${res.result.deleted} eliminadas)`
        });
        return reply.code(200).send({ data: res.result });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async connectNetworkContainer(request, reply) {
      if (request.user?.role !== 'admin') {
        return reply.code(403).send({ error: 'Solo el administrador puede asignar contenedores a redes' });
      }
      const { id, networkId } = request.params;
      const { containerId } = request.body;
      try {
        const res = await hostService.connectHostNetworkContainer(id, networkId, containerId);
        if (!res) return reply.code(404).send({ error: 'Host no encontrado' });
        const endpoint = `${res.host.protocol}://${res.host.host}${res.host.port ? `:${res.host.port}` : ''}`;
        request.server.dockerLogService?.writeAction({
          level: 'info',
          action: 'NETWORK_CONNECT',
          user: request.user?.email,
          hostName: res.host.name,
          endpoint,
          containerId,
          message: `Contenedor ${containerId.slice(0, 12)} conectado a red ${networkId.slice(0, 12)}`
        });
        request.server.auditLogService?.writeAudit({
          level: 'info',
          action: 'NETWORK_CONNECT',
          user: request.user?.email,
          ip: request.ip,
          message: `Host ${res.host.name}: contenedor ${containerId.slice(0, 12)} asignado a red ${networkId.slice(0, 12)}`
        });
        return reply.code(200).send({ ok: true });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    },

    async disconnectNetworkContainer(request, reply) {
      if (request.user?.role !== 'admin') {
        return reply.code(403).send({ error: 'Solo el administrador puede desconectar contenedores de redes' });
      }
      const { id, networkId } = request.params;
      const { containerId } = request.body;
      try {
        const res = await hostService.disconnectHostNetworkContainer(id, networkId, containerId);
        if (!res) return reply.code(404).send({ error: 'Host no encontrado' });
        const endpoint = `${res.host.protocol}://${res.host.host}${res.host.port ? `:${res.host.port}` : ''}`;
        request.server.dockerLogService?.writeAction({
          level: 'warn',
          action: 'NETWORK_DISCONNECT',
          user: request.user?.email,
          hostName: res.host.name,
          endpoint,
          containerId,
          message: `Contenedor ${containerId.slice(0, 12)} desconectado de red ${networkId.slice(0, 12)}`
        });
        request.server.auditLogService?.writeAudit({
          level: 'warn',
          action: 'NETWORK_DISCONNECT',
          user: request.user?.email,
          ip: request.ip,
          message: `Host ${res.host.name}: contenedor ${containerId.slice(0, 12)} desconectado de red ${networkId.slice(0, 12)}`
        });
        return reply.code(200).send({ ok: true });
      } catch (err) {
        return reply.code(502).send({ error: err.message });
      }
    }
  };
}
