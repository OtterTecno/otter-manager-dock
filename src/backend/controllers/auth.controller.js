// ESM
import { config } from '../config/env.js';
import { SESSION_COOKIE_NAME, buildCookieOptions } from '../plugins/security.plugin.js';

export function createAuthController(authService) {
  return {
    async login(request, reply) {
      const { email, password } = request.body;
      const result = await authService.login(email, password);
      if (!result) {
        return reply.code(401).send({ error: 'Invalid credentials' });
      }

      reply.setCookie(
        SESSION_COOKIE_NAME,
        result.session.token,
        buildCookieOptions(config.sessionTtlMs)
      );

      return reply.code(200).send({
        user: result.user,
        csrfToken: result.session.csrfToken
      });
    },

    async me(request, reply) {
      const token = request.cookies?.[SESSION_COOKIE_NAME];
      const auth = await authService.getSessionUser(token);
      if (!auth) {
        return reply.code(401).send({ error: 'Not authenticated' });
      }
      return reply.code(200).send({
        user: auth.user,
        csrfToken: auth.session.csrfToken
      });
    },

    async logout(request, reply) {
      const token = request.cookies?.[SESSION_COOKIE_NAME];
      if (token) {
        await authService.logout(token);
      }
      reply.clearCookie(SESSION_COOKIE_NAME, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: config.isProd
      });
      return reply.code(200).send({ ok: true });
    }
  };
}
