// ESM
import crypto from 'node:crypto';
import { SESSION_COOKIE_NAME } from './security.plugin.js';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function parseCookies(cookieHeader = '') {
  const result = {};
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

function encodeTextFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;

  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81; // FIN + text opcode
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  return Buffer.concat([header, payload]);
}

function encodePongFrame() {
  return Buffer.from([0x8a, 0x00]);
}

export async function websocketPlugin(fastify) {
  const clients = new Set();

  const wsHub = {
    broadcast(event) {
      if (clients.size === 0) return;
      const frame = encodeTextFrame(JSON.stringify(event));
      for (const socket of clients) {
        if (!socket.destroyed && socket.writable) {
          socket.write(frame);
        } else {
          clients.delete(socket);
        }
      }
    },
    async broadcastHostsState() {
      if (clients.size === 0) return;
      try {
        const [hosts, jobs] = await Promise.all([
          fastify.hostService.listHosts(),
          fastify.schedulerService.listJobs()
        ]);
        wsHub.broadcast({ type: 'hosts:update', hosts, jobs, timestamp: new Date().toISOString() });
      } catch (err) {
        fastify.log.error({ err }, 'Failed to broadcast hosts state over WebSocket');
      }
    }
  };

  fastify.decorate('wsHub', wsHub);

  fastify.server.on('upgrade', async (req, socket) => {
    const pathname = (req.url || '').split('?')[0];
    if (pathname !== '/api/ws/hosts') {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    const auth = await fastify.authService.getSessionUser(token);

    if (!auth || auth.user.role !== 'admin') {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto
      .createHash('sha1')
      .update(`${key}${WS_GUID}`)
      .digest('base64');

    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '',
        ''
      ].join('\r\n')
    );

    clients.add(socket);

    socket.on('data', (buf) => {
      if (!buf || buf.length === 0) return;
      const opcode = buf[0] & 0x0f;
      if (opcode === 0x08) {
        // Close frame
        clients.delete(socket);
        socket.end();
      } else if (opcode === 0x09) {
        // Ping frame -> reply with Pong
        if (socket.writable) socket.write(encodePongFrame());
      }
    });

    socket.on('close', () => clients.delete(socket));
    socket.on('error', () => clients.delete(socket));

    // Send initial snapshot immediately
    try {
      const [hosts, jobs] = await Promise.all([
        fastify.hostService.listHosts(),
        fastify.schedulerService.listJobs()
      ]);
      if (socket.writable) {
        socket.write(
          encodeTextFrame(
            JSON.stringify({
              type: 'hosts:update',
              hosts,
              jobs,
              timestamp: new Date().toISOString()
            })
          )
        );
      }
    } catch {
      // Ignore initial snapshot errors
    }
  });

  fastify.addHook('onClose', async () => {
    for (const socket of clients) {
      socket.destroy();
    }
    clients.clear();
  });
}

websocketPlugin[Symbol.for('skip-override')] = true;
