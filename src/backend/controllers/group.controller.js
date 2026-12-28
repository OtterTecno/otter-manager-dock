// ESM
export function createGroupController(groupService) {
  return {
    async list(_request, reply) {
      const groups = await groupService.listGroups();
      return reply.code(200).send({ data: groups });
    },

    async create(request, reply) {
      try {
        const group = await groupService.createGroup(request.body);
        request.server.auditLogService?.writeAudit({
          level: 'info',
          action: 'GROUP_CREATE',
          user: request.user?.email,
          ip: request.ip,
          message: `Grupo creado: ${group.name} (${group.userIds.length} usuarios, ${group.containerNames.length} contenedores)`
        });
        return reply.code(201).send({ data: group });
      } catch (err) {
        if (String(err.message).includes('UNIQUE')) {
          return reply.code(409).send({ error: 'Ya existe un grupo con ese nombre' });
        }
        throw err;
      }
    },

    async update(request, reply) {
      const updated = await groupService.updateGroup(request.params.id, request.body);
      if (!updated) {
        return reply.code(404).send({ error: 'Grupo no encontrado' });
      }
      request.server.auditLogService?.writeAudit({
        level: 'info',
        action: 'GROUP_UPDATE',
        user: request.user?.email,
        ip: request.ip,
        message: `Grupo actualizado: ${updated.name} (${updated.userIds.length} usuarios, ${updated.containerNames.length} contenedores)`
      });
      return reply.code(200).send({ data: updated });
    },

    async remove(request, reply) {
      const deleted = await groupService.deleteGroup(request.params.id);
      if (!deleted) {
        return reply.code(404).send({ error: 'Grupo no encontrado' });
      }
      request.server.auditLogService?.writeAudit({
        level: 'warn',
        action: 'GROUP_DELETE',
        user: request.user?.email,
        ip: request.ip,
        message: `Grupo eliminado: ${request.params.id}`
      });
      return reply.code(200).send({ ok: true });
    }
  };
}
