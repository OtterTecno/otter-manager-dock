// ESM
import crypto from 'node:crypto';
import { config } from '../config/env.js';

const cookieSecure = process.env.COOKIE_SECURE === 'true';
export const SESSION_COOKIE_NAME = cookieSecure ? '__Host-otter_session' : 'otter_session';

export function buildCookieOptions(maxAgeMs) {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure,
    maxAge: Math.floor(maxAgeMs / 1000)
  };
}

export async function securityPlugin(fastify) {
  fastify.addHook('onSend', async (_request, reply, payload) => {
    reply.header(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self' ws: wss:; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'"
    );
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    reply.header('Cache-Control', 'no-store');
    return payload;
  });

  async function authenticateRequest(request, reply) {
    const token = request.cookies?.[SESSION_COOKIE_NAME];
    const auth = await fastify.authService.getSessionUser(token);

    if (!auth) {
      reply.code(401).send({ error: 'Authentication required' });
      return null;
    }

    const method = request.method.toUpperCase();
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
      const providedCsrf = String(request.headers['x-csrf-token'] || '');
      const expectedCsrf = auth.session.csrfToken;
      const providedBuf = Buffer.from(providedCsrf);
      const expectedBuf = Buffer.from(expectedCsrf);

      if (
        providedBuf.length !== expectedBuf.length ||
        !crypto.timingSafeEqual(providedBuf, expectedBuf)
      ) {
        reply.code(403).send({ error: 'Invalid CSRF token' });
        return null;
      }
    }

    request.user = auth.user;
    request.session = auth.session;
    return auth;
  }

  fastify.decorate('requireAuth', async function requireAuth(request, reply) {
    await authenticateRequest(request, reply);
  });

  fastify.decorate('requireRoles', function requireRoles(allowedRoles) {
    return async function roleGuard(request, reply) {
      const auth = await authenticateRequest(request, reply);
      if (!auth) return;
      if (!allowedRoles.includes(auth.user.role)) {
        return reply.code(403).send({ error: 'Insufficient permissions' });
      }
    };
  });

  fastify.decorate('requireAdmin', async function requireAdmin(request, reply) {
    const auth = await authenticateRequest(request, reply);
    if (!auth) return;
    if (auth.user.role !== 'admin') {
      return reply.code(403).send({ error: 'Admin role required' });
    }
  });
}

// Expose hooks and decorators to the parent Fastify scope (same as fastify-plugin)
securityPlugin[Symbol.for('skip-override')] = true;
