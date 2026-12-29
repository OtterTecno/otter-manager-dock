// ESM
import crypto from 'node:crypto';
import { fetchDockerHostInfo } from '../services/docker-client.service.js';

function timingSafeEquals(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Built-in Agent & Master Mode module inside the backend.
 * - Agent Mode: exposes `/api/agent/health` protected by Bearer token so a Master node can monitor/manage this host.
 * - Master Mode: enables managing Remote Hosts from this instance.
 */
export async function agentRoutes(fastify) {
  const settings = fastify.settingsRepository;

  function getNodeConfig() {
    const masterModeEnabled = settings.get('master_mode_enabled') === '1';
    const agentModeEnabled = settings.get('agent_mode_enabled') === '1';
    let agentToken = settings.get('agent_mode_token') || '';
    if (!agentToken) {
      agentToken = `otter_agt_${crypto.randomBytes(20).toString('hex')}`;
      settings.set('agent_mode_token', agentToken);
    }
    return { masterModeEnabled, agentModeEnabled, agentToken };
  }

  // Admin: read Master / Agent mode configuration
  fastify.get(
    '/config',
    { preHandler: [fastify.requireRoles(['admin', 'auditor'])] },
    async (request, reply) => {
      const cfg = getNodeConfig();
      return reply.code(200).send({
        data: {
          masterModeEnabled: cfg.masterModeEnabled,
          agentModeEnabled: cfg.agentModeEnabled,
          agentToken: request.user?.role === 'admin' ? cfg.agentToken : `${cfg.agentToken.slice(0, 8)}••••••••`
        }
      });
    }
  );

  // Admin: update Master / Agent mode configuration
  fastify.post(
    '/config',
    {
      preHandler: [fastify.requireAdmin],
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            masterModeEnabled: { type: 'boolean' },
            agentModeEnabled: { type: 'boolean' },
            regenerateToken: { type: 'boolean' }
          }
        }
      }
    },
    async (request, reply) => {
      const { masterModeEnabled, agentModeEnabled, regenerateToken } = request.body || {};

      if (typeof masterModeEnabled === 'boolean') {
        settings.set('master_mode_enabled', masterModeEnabled ? '1' : '0');
      }
      if (typeof agentModeEnabled === 'boolean') {
        settings.set('agent_mode_enabled', agentModeEnabled ? '1' : '0');
      }
      if (regenerateToken) {
        settings.set('agent_mode_token', `otter_agt_${crypto.randomBytes(20).toString('hex')}`);
      }

      const cfg = getNodeConfig();
      fastify.auditLogService?.writeAudit({
        level: 'info',
        action: 'NODE_MODE_CONFIG',
        user: request.user?.email,
        ip: request.ip,
        message: `Modo nodo actualizado: Master=${cfg.masterModeEnabled ? 'ON' : 'OFF'}, Agente=${cfg.agentModeEnabled ? 'ON' : 'OFF'}${regenerateToken ? ' (token regenerado)' : ''}`
      });

      return reply.code(200).send({ data: cfg });
    }
  );

  // External Master -> Agent health endpoint (authenticated by Bearer token, no session cookie needed)
  fastify.get('/health', async (request, reply) => {
    const cfg = getNodeConfig();
    if (!cfg.agentModeEnabled) {
      return reply.code(403).send({ ok: false, error: 'Modo Agente desactivado en este nodo' });
    }

    const authHeader = request.headers.authorization || '';
    const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!timingSafeEquals(provided, cfg.agentToken)) {
      return reply.code(401).send({ ok: false, error: 'Token de agente inválido' });
    }

    try {
      const info = await fetchDockerHostInfo({
        protocol: 'unix',
        host: '/var/run/docker.sock',
        port: null
      });
      return reply.code(200).send({
        ok: true,
        agent: 'otter-dock-agent',
        ...info,
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      return reply.code(502).send({ ok: false, error: err.message });
    }
  });
}
