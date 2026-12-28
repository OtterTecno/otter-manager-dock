// ESM
export function createUserController(userService) {
  return {
    async list(_request, reply) {
      const users = await userService.listUsers();
      return reply.code(200).send({ data: users });
    },

    async create(request, reply) {
      try {
        const user = await userService.createUser(request.body);
        request.server.auditLogService?.writeAudit({
          level: 'info',
          action: 'USER_CREATE',
          user: request.user?.email,
          ip: request.ip,
          message: `Usuario creado: ${user.email} (${user.role})`
        });
        return reply.code(201).send({ data: user });
      } catch (err) {
        if (err.statusCode) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },

    async remove(request, reply) {
      try {
        const deleted = await userService.deleteUser(request.params.id, request.user.id);
        if (!deleted) {
          return reply.code(404).send({ error: 'Usuario no encontrado' });
        }
        request.server.auditLogService?.writeAudit({
          level: 'warn',
          action: 'USER_DELETE',
          user: request.user?.email,
          ip: request.ip,
          message: `Usuario eliminado: ${request.params.id}`
        });
        return reply.code(200).send({ ok: true });
      } catch (err) {
        if (err.statusCode) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    }
  };
}
