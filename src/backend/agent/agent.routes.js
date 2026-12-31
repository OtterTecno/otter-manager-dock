// ESM
import crypto from 'node:crypto';
import { fetchDockerHostInfo } from '../services/docker-client.service.js';
import { GrpcAgentServer } from './grpc-agent.server.js';
import { timingSafeKeyEquals } from './grpc-crypto.util.js';

/**
 * Built-in Agent & Master Mode module inside the backend.
 * - Agent Mode: runs an encrypted gRPC over HTTP/2 server (default port 50051) protected by shared key + AES-256-GCM.
 * - Master Mode: enables managing Remote Hosts via the persistent gRPC channel.
 */
export async function agentRoutes(fastify) {
  const settings = fastify.settingsRepository;
  const grpcPort = Number(process.env.AGENT_GRPC_PORT || 50051);

  function getNodeConfig() {
    const masterModeEnabled = settings.get('master_mode_enabled') === '1';
    let agentModeEnabled = settings.get('agent_mode_enabled') === '1';
    if (masterModeEnabled && agentModeEnabled) {
      // Mutually exclusive safeguard
      agentModeEnabled = false;
      settings.set('agent_mode_enabled', '0');
    }
    let agentToken = settings.get('agent_mode_token') || '';
    if (!agentToken || agentToken.length < 100) {
      agentToken = `otter_key_${crypto.randomBytes(64).toString('hex')}`;
      settings.set('agent_mode_token', agentToken);
    }
    return { masterModeEnabled, agentModeEnabled, agentToken, grpcPort };
  }

  const grpcServer = new GrpcAgentServer({
    port: grpcPort,
    host: '0.0.0.0',
    getConfig: getNodeConfig,
    logger: fastify.log
  });

  if (getNodeConfig().agentModeEnabled) {
    await grpcServer.start().catch((err) => {
      fastify.log.error({ err }, 'Failed to start gRPC Agent Server on boot');
    });
  }

  fastify.addHook('onClose', async () => {
    await grpcServer.stop();
  });

  // Admin/Auditor: read Master / Agent mode configuration
  fastify.get(
    '/config',
    { preHandler: [fastify.requireRoles(['admin', 'auditor'])] },
    async (request, reply) => {
      const cfg = getNodeConfig();
      return reply.code(200).send({
        data: {
          masterModeEnabled: cfg.masterModeEnabled,
          agentModeEnabled: cfg.agentModeEnabled,
          grpcPort: cfg.grpcPort,
          grpcRunning: grpcServer.isRunning(),
          agentToken:
            request.user?.role === 'admin'
              ? cfg.agentToken
              : `${cfg.agentToken.slice(0, 8)}••••••••`
        }
      });
    }
  );

  // Admin: update Master / Agent mode configuration (starts/stops gRPC server dynamically)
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

      if (masterModeEnabled === true && agentModeEnabled === true) {
        return reply
          .code(400)
          .send({ error: 'Un nodo no puede ser Master y Agente al mismo tiempo.' });
      }

      if (typeof masterModeEnabled === 'boolean') {
        settings.set('master_mode_enabled', masterModeEnabled ? '1' : '0');
        if (masterModeEnabled) {
          settings.set('agent_mode_enabled', '0');
          await grpcServer.stop();
        }
      }
      if (typeof agentModeEnabled === 'boolean') {
        settings.set('agent_mode_enabled', agentModeEnabled ? '1' : '0');
        if (agentModeEnabled) {
          settings.set('master_mode_enabled', '0');
          await grpcServer.start();
        } else {
          await grpcServer.stop();
        }
      }
      if (regenerateToken) {
        settings.set('agent_mode_token', `otter_key_${crypto.randomBytes(64).toString('hex')}`);
      }

      const cfg = getNodeConfig();
      fastify.auditLogService?.writeAudit({
        level: 'info',
        action: 'NODE_MODE_CONFIG',
        user: request.user?.email,
        ip: request.ip,
        message: `Modo nodo actualizado: Master=${cfg.masterModeEnabled ? 'ON' : 'OFF'}, Agente gRPC=${cfg.agentModeEnabled ? `ON (:${cfg.grpcPort})` : 'OFF'}${regenerateToken ? ' (llave regenerada)' : ''}`
      });

      return reply.code(200).send({
        data: {
          ...cfg,
          grpcRunning: grpcServer.isRunning()
        }
      });
    }
  );

  // HTTP fallback health check (still authenticated by shared key)
  fastify.get('/health', async (request, reply) => {
    const cfg = getNodeConfig();
    if (!cfg.agentModeEnabled) {
      return reply.code(403).send({ ok: false, error: 'Modo Agente desactivado en este nodo' });
    }

    const authHeader = request.headers.authorization || '';
    const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!timingSafeKeyEquals(provided, cfg.agentToken)) {
      return reply.code(401).send({ ok: false, error: 'Llave de agente inválida' });
    }

    try {
      const info = await fetchDockerHostInfo({
        protocol: 'unix',
        host: '/var/run/docker.sock',
        port: null
      });
      return reply.code(200).send({
        ok: true,
        agent: 'otter-dock-grpc-agent',
        grpcPort: cfg.grpcPort,
        ...info,
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      return reply.code(502).send({ ok: false, error: err.message });
    }
  });
}
