// ESM
import http2 from 'node:http2';
import {
  encodeEncryptedGrpcFrame,
  decodeEncryptedGrpcFrame
} from './grpc-crypto.util.js';

const GRPC_SERVICE_PREFIX = '/otter.agent.v1.OtterAgentService/';

/**
 * Persistent multiplexed HTTP/2 gRPC client for Master -> Agent communication.
 * Reuses a continuous HTTP/2 channel per remote agent and encrypts every RPC with AES-256-GCM.
 */
export class GrpcAgentClientPool {
  constructor() {
    this.sessions = new Map();
  }

  #getSession(agentUrl) {
    const normalized = String(agentUrl || '').replace(/^grpc:\/\//i, 'http://').replace(/\/+$/, '');
    const existing = this.sessions.get(normalized);
    if (existing && !existing.destroyed && !existing.closed) {
      return existing;
    }

    const session = http2.connect(normalized);
    session.on('error', () => {
      this.sessions.delete(normalized);
    });
    session.on('close', () => {
      this.sessions.delete(normalized);
    });
    session.unref?.();
    this.sessions.set(normalized, session);
    return session;
  }

  call({ agentUrl, agentToken, method, payload = {}, timeoutMs = 8000 }) {
    return new Promise((resolve, reject) => {
      let session;
      try {
        session = this.#getSession(agentUrl);
      } catch (err) {
        return reject(new Error(`URL gRPC inválida: ${err.message}`));
      }

      const req = session.request({
        ':method': 'POST',
        ':path': `${GRPC_SERVICE_PREFIX}${method}`,
        'content-type': 'application/grpc+json',
        te: 'trailers',
        'x-otter-agent-key': agentToken
      });

      const chunks = [];
      let grpcStatus = '0';
      let grpcMessage = '';

      req.setTimeout(timeoutMs, () => {
        req.close(http2.constants.NGHTTP2_CANCEL);
        reject(new Error('Tiempo de espera agotado en canal gRPC'));
      });

      req.on('response', (headers) => {
        if (headers['grpc-status']) grpcStatus = String(headers['grpc-status']);
        if (headers['grpc-message']) grpcMessage = decodeURIComponent(String(headers['grpc-message']));
      });

      req.on('trailers', (trailers) => {
        if (trailers['grpc-status']) grpcStatus = String(trailers['grpc-status']);
        if (trailers['grpc-message']) grpcMessage = decodeURIComponent(String(trailers['grpc-message']));
      });

      req.on('data', (chunk) => {
        chunks.push(chunk);
      });

      req.on('error', (err) => {
        reject(new Error(`Error en canal gRPC: ${err.message}`));
      });

      req.on('end', () => {
        if (grpcStatus !== '0') {
          return reject(new Error(grpcMessage || `Error gRPC (código ${grpcStatus})`));
        }
        try {
          const decoded = decodeEncryptedGrpcFrame(Buffer.concat(chunks), agentToken);
          resolve(decoded);
        } catch (err) {
          reject(new Error(`Error descifrando respuesta gRPC (verifica la llave): ${err.message}`));
        }
      });

      const frame = encodeEncryptedGrpcFrame(payload, agentToken);
      req.end(frame);
    });
  }

  closeAll() {
    for (const session of this.sessions.values()) {
      try {
        session.close();
      } catch {
        // ignore
      }
    }
    this.sessions.clear();
  }
}
