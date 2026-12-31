// ESM
import http2 from 'node:http2';
import {
  fetchDockerHostInfo,
  fetchDockerContainers,
  inspectDockerContainer,
  runDockerContainerAction,
  fetchDockerContainerLogs,
  fetchDockerContainerStats,
  fetchDockerImages,
  fetchDockerNetworks,
  fetchDockerSystemDf
} from '../services/docker-client.service.js';
import {
  timingSafeKeyEquals,
  encodeEncryptedGrpcFrame,
  decodeEncryptedGrpcFrame
} from './grpc-crypto.util.js';

const GRPC_SERVICE_PREFIX = '/otter.agent.v1.OtterAgentService/';
const LOCAL_HOST = { protocol: 'unix', host: '/var/run/docker.sock', port: null };

/**
 * Built-in gRPC over HTTP/2 Agent Server inside the backend.
 * Starts when Agent Mode is enabled and stops cleanly when disabled.
 * All RPC payloads are encrypted end-to-end with AES-256-GCM using the shared key.
 */
export class GrpcAgentServer {
  constructor({ port = 50051, host = '0.0.0.0', getConfig, logger }) {
    this.port = Number(port) || 50051;
    this.host = host;
    this.getConfig = getConfig;
    this.logger = logger;
    this.server = null;
    this.listening = false;
  }

  isRunning() {
    return this.listening && this.server !== null;
  }

  async start() {
    if (this.server) return;

    const server = http2.createServer();
    server.on('stream', (stream, headers) => {
      this.#handleStream(stream, headers).catch((err) => {
        this.logger?.error({ err }, 'gRPC agent stream error');
        if (!stream.closed) {
          stream.respond({ ':status': 200, 'content-type': 'application/grpc+json', 'grpc-status': '13' });
          stream.end();
        }
      });
    });

    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.port, this.host, () => {
        server.off('error', reject);
        this.server = server;
        this.listening = true;
        this.logger?.info(`Otter gRPC Agent listening on h2://${this.host}:${this.port}`);
        resolve();
      });
    });
  }

  async stop() {
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    this.listening = false;
    await new Promise((resolve) => {
      srv.close(() => resolve());
    });
    this.logger?.info('Otter gRPC Agent stopped');
  }

  async #handleStream(stream, headers) {
    const cfg = this.getConfig();
    if (!cfg.agentModeEnabled) {
      stream.respond({
        ':status': 200,
        'content-type': 'application/grpc+json',
        'grpc-status': '7',
        'grpc-message': encodeURIComponent('Modo Agente desactivado')
      });
      stream.end();
      return;
    }

    const providedKey = headers['x-otter-agent-key'] || '';
    if (!timingSafeKeyEquals(providedKey, cfg.agentToken)) {
      stream.respond({
        ':status': 200,
        'content-type': 'application/grpc+json',
        'grpc-status': '16',
        'grpc-message': encodeURIComponent('Llave de canal gRPC inválida')
      });
      stream.end();
      return;
    }

    const reqPath = String(headers[':path'] || '');
    if (!reqPath.startsWith(GRPC_SERVICE_PREFIX)) {
      stream.respond({
        ':status': 200,
        'content-type': 'application/grpc+json',
        'grpc-status': '12',
        'grpc-message': encodeURIComponent('Método gRPC no encontrado')
      });
      stream.end();
      return;
    }

    const method = reqPath.slice(GRPC_SERVICE_PREFIX.length);
    const chunks = [];
    for await (const chunk of stream) {
      chunks.push(chunk);
    }

    let payload = {};
    if (chunks.length > 0) {
      const rawBuf = Buffer.concat(chunks);
      if (rawBuf.length >= 5 + 28) {
        payload = decodeEncryptedGrpcFrame(rawBuf, cfg.agentToken);
      }
    }

    let result;
    try {
      result = await this.#dispatch(method, payload);
    } catch (err) {
      stream.respond({
        ':status': 200,
        'content-type': 'application/grpc+json',
        'grpc-status': '2',
        'grpc-message': encodeURIComponent(err.message || 'Error ejecutando RPC')
      });
      stream.end();
      return;
    }

    const encryptedFrame = encodeEncryptedGrpcFrame(result, cfg.agentToken);
    stream.respond(
      {
        ':status': 200,
        'content-type': 'application/grpc+json'
      },
      { waitForTrailers: true }
    );
    stream.on('wantTrailers', () => {
      stream.sendTrailers({ 'grpc-status': '0' });
    });
    stream.end(encryptedFrame);
  }

  async #dispatch(method, payload) {
    if (method === 'Health') {
      const info = await fetchDockerHostInfo(LOCAL_HOST);
      return {
        ok: true,
        agent: 'otter-dock-grpc-agent',
        ...info,
        timestamp: new Date().toISOString()
      };
    }
    if (method === 'ListContainers') {
      const containers = await fetchDockerContainers(LOCAL_HOST);
      containers.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
      return { containers };
    }
    if (method === 'InspectContainer') {
      const details = await inspectDockerContainer(LOCAL_HOST, payload.containerId);
      return { details };
    }
    if (method === 'ContainerAction') {
      await runDockerContainerAction(LOCAL_HOST, payload.containerId, payload.action);
      return { ok: true };
    }
    if (method === 'GetContainerLogs') {
      const lines = await fetchDockerContainerLogs(LOCAL_HOST, payload.containerId, payload.tail || 150);
      return { lines };
    }
    if (method === 'GetContainerStats') {
      const stats = await fetchDockerContainerStats(LOCAL_HOST, payload.containerId);
      return { stats };
    }
    if (method === 'ListImages') {
      const images = await fetchDockerImages(LOCAL_HOST);
      return { images };
    }
    if (method === 'ListNetworks') {
      const networks = await fetchDockerNetworks(LOCAL_HOST);
      return { networks };
    }
    if (method === 'SystemDf') {
      const df = await fetchDockerSystemDf(LOCAL_HOST);
      return { df };
    }
    throw new Error(`Método gRPC no soportado: ${method}`);
  }
}
