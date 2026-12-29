// ESM
import crypto from 'node:crypto';
import net from 'node:net';
import { SESSION_COOKIE_NAME } from './security.plugin.js';
import {
  dockerRequest,
  fetchDockerContainers,
  openDockerContainerStatsStream
} from '../services/docker-client.service.js';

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

function decodeClientFrames(buffer) {
  const messages = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const firstByte = buffer[offset];
    const secondByte = buffer[offset + 1];
    const opcode = firstByte & 0x0f;
    const masked = (secondByte & 0x80) !== 0;
    let payloadLen = secondByte & 0x7f;
    let headerLen = 2;

    if (payloadLen === 126) {
      if (offset + 4 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (payloadLen === 127) {
      if (offset + 10 > buffer.length) break;
      payloadLen = Number(buffer.readBigUInt64BE(offset + 2));
      headerLen = 10;
    }

    const maskLen = masked ? 4 : 0;
    const totalLen = headerLen + maskLen + payloadLen;
    if (offset + totalLen > buffer.length) break;

    let payload = buffer.subarray(offset + headerLen + maskLen, offset + totalLen);
    if (masked) {
      const mask = buffer.subarray(offset + headerLen, offset + headerLen + 4);
      const unmasked = Buffer.alloc(payloadLen);
      for (let i = 0; i < payloadLen; i += 1) {
        unmasked[i] = payload[i] ^ mask[i % 4];
      }
      payload = unmasked;
    }

    messages.push({ opcode, payload });
    offset += totalLen;
  }

  return { messages, remaining: buffer.subarray(offset) };
}

async function handleExecUpgrade(fastify, req, socket, auth) {
  const urlObj = new URL(req.url, 'http://localhost');
  const hostId = urlObj.searchParams.get('hostId') || '';
  const containerId = urlObj.searchParams.get('containerId') || '';
  const shell = urlObj.searchParams.get('shell') === 'bash' ? '/bin/bash' : '/bin/sh';
  const user = urlObj.searchParams.get('user') || 'root';

  if (!hostId || !containerId) {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  const hostRecord = await fastify.hostService.hostRepository.findById(hostId);
  if (!hostRecord || (hostRecord.protocol !== 'unix' && hostRecord.protocol !== 'tcp')) {
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  // Enforce group ownership for operator role on WebSocket console
  if (auth.user.role === 'operator') {
    const allowed = await fastify.groupService.getAllowedContainersForUser(auth.user.id);
    const inspected = await fastify.hostService.inspectHostContainer(hostId, containerId).catch(() => null);
    if (!inspected || !allowed.has(inspected.details.name)) {
      fastify.auditLogService?.writeAudit({
        level: 'warn',
        action: 'ACCESS_DENIED',
        user: auth.user.email,
        message: `Operator sin permiso para abrir consola en contenedor ${containerId.slice(0, 12)}`
      });
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
  }

  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  const execBody = {
    AttachStdin: true,
    AttachStdout: true,
    AttachStderr: true,
    Tty: true,
    Cmd: [shell]
  };
  if (user && user !== 'default') {
    execBody.User = String(user);
  }

  let execId;
  try {
    const createRes = await dockerRequest(hostRecord, {
      method: 'POST',
      path: `/containers/${encodeURIComponent(containerId)}/exec`,
      body: execBody,
      timeoutMs: 5000
    });
    execId = JSON.parse(createRes.body)?.Id;
  } catch {
    socket.write('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  if (!execId) {
    socket.write('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  const accept = crypto.createHash('sha1').update(`${key}${WS_GUID}`).digest('base64');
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

  const endpoint = `${hostRecord.protocol}://${hostRecord.host}${hostRecord.port ? `:${hostRecord.port}` : ''}`;
  fastify.dockerLogService?.writeAction({
    level: 'info',
    action: 'CONTAINER_CONSOLE_OPEN',
    user: auth.user.email,
    hostName: hostRecord.name,
    endpoint,
    containerId,
    message: `Sesión interactiva abierta (${shell}, user=${user})`
  });

  const dockerSocket =
    hostRecord.protocol === 'unix'
      ? net.createConnection({ path: hostRecord.host })
      : net.createConnection({ host: hostRecord.host, port: hostRecord.port || 2375 });

  let dockerHeadersParsed = false;
  let dockerHeaderBuf = Buffer.alloc(0);
  let wsPendingBuf = Buffer.alloc(0);

  dockerSocket.on('connect', () => {
    const startPayload = JSON.stringify({ Detach: false, Tty: true });
    dockerSocket.write(
      [
        `POST /exec/${encodeURIComponent(execId)}/start HTTP/1.1`,
        'Host: localhost',
        'Connection: Upgrade',
        'Upgrade: tcp',
        'Content-Type: application/json',
        `Content-Length: ${Buffer.byteLength(startPayload)}`,
        '',
        startPayload
      ].join('\r\n')
    );
  });

  dockerSocket.on('data', (chunk) => {
    if (!dockerHeadersParsed) {
      dockerHeaderBuf = Buffer.concat([dockerHeaderBuf, chunk]);
      const sepIdx = dockerHeaderBuf.indexOf('\r\n\r\n');
      if (sepIdx === -1) return;
      dockerHeadersParsed = true;
      const initialData = dockerHeaderBuf.subarray(sepIdx + 4);
      dockerHeaderBuf = Buffer.alloc(0);
      if (initialData.length > 0 && socket.writable) {
        socket.write(encodeTextFrame(initialData.toString('utf8')));
      }
      return;
    }

    if (socket.writable) {
      socket.write(encodeTextFrame(chunk.toString('utf8')));
    }
  });

  socket.on('data', (chunk) => {
    wsPendingBuf = Buffer.concat([wsPendingBuf, chunk]);
    const { messages, remaining } = decodeClientFrames(wsPendingBuf);
    wsPendingBuf = remaining;

    for (const msg of messages) {
      if (msg.opcode === 0x08) {
        dockerSocket.destroy();
        socket.end();
        return;
      }
      if (msg.opcode === 0x09) {
        if (socket.writable) socket.write(encodePongFrame());
        continue;
      }
      if ((msg.opcode === 0x01 || msg.opcode === 0x02) && dockerSocket.writable) {
        dockerSocket.write(msg.payload);
      }
    }
  });

  const cleanup = () => {
    if (!dockerSocket.destroyed) dockerSocket.destroy();
    if (!socket.destroyed) socket.destroy();
  };

  dockerSocket.on('close', cleanup);
  dockerSocket.on('error', cleanup);
  socket.on('close', cleanup);
  socket.on('error', cleanup);
}

function getHostTimeSnapshot() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const offsetMin = -now.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMin);
  const gmt = `GMT${sign}${pad(Math.floor(absMin / 60))}:${pad(absMin % 60)}`;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return {
    iso: now.toISOString(),
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
    gmt,
    timezone
  };
}

async function handleStatsUpgrade(fastify, req, socket, auth) {
  const urlObj = new URL(req.url, 'http://localhost');
  const hostId = urlObj.searchParams.get('hostId') || '';
  if (!hostId) {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  const hostRecord = await fastify.hostService.hostRepository.findById(hostId);
  if (!hostRecord || (hostRecord.protocol !== 'unix' && hostRecord.protocol !== 'tcp')) {
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  const accept = crypto.createHash('sha1').update(`${key}${WS_GUID}`).digest('base64');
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

  const closers = [];
  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    for (const closeFn of closers) {
      try {
        closeFn();
      } catch {
        // ignore
      }
    }
    closers.length = 0;
  };

  socket.on('close', cleanup);
  socket.on('error', cleanup);
  socket.on('data', (buf) => {
    if (!buf || buf.length === 0) return;
    const opcode = buf[0] & 0x0f;
    if (opcode === 0x08) {
      cleanup();
      socket.end();
    } else if (opcode === 0x09 && socket.writable) {
      socket.write(encodePongFrame());
    }
  });

  try {
    let containers = await fetchDockerContainers(hostRecord);
    containers = containers.filter((c) => c.status === 'running');

    if (auth.user.role === 'operator') {
      const allowed = await fastify.groupService.getAllowedContainersForUser(auth.user.id);
      containers = containers.filter((c) => allowed.has(c.name));
    }

    if (socket.writable) {
      socket.write(
        encodeTextFrame(
          JSON.stringify({
            type: 'stats:init',
            containers: containers.map((c) => ({
              id: c.id,
              shortId: c.shortId,
              name: c.name,
              image: c.image
            }))
          })
        )
      );
    }

    for (const c of containers) {
      if (closed) break;
      const closeStream = openDockerContainerStatsStream(
        hostRecord,
        c.id,
        (frame) => {
          if (closed || !socket.writable) return;
          socket.write(
            encodeTextFrame(
              JSON.stringify({
                type: 'stats:frame',
                container: {
                  id: c.id,
                  shortId: c.shortId,
                  name: c.name,
                  image: c.image,
                  ...frame,
                  timestamp: new Date().toISOString()
                }
              })
            )
          );
        },
        () => {}
      );
      closers.push(closeStream);
    }
  } catch {
    cleanup();
  }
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
        wsHub.broadcast({
          type: 'hosts:update',
          hosts,
          jobs,
          hostTime: getHostTimeSnapshot(),
          timestamp: new Date().toISOString()
        });
      } catch (err) {
        fastify.log.error({ err }, 'Failed to broadcast hosts state over WebSocket');
      }
    }
  };

  fastify.decorate('wsHub', wsHub);

  fastify.server.on('upgrade', async (req, socket) => {
    const pathname = (req.url || '').split('?')[0];
    if (
      pathname !== '/api/ws/hosts' &&
      pathname !== '/api/ws/exec' &&
      pathname !== '/api/ws/stats'
    ) {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    const auth = await fastify.authService.getSessionUser(token);

    if (!auth) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    if (pathname === '/api/ws/exec') {
      if (auth.user.role !== 'admin' && auth.user.role !== 'operator') {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      await handleExecUpgrade(fastify, req, socket, auth);
      return;
    }

    if (pathname === '/api/ws/stats') {
      await handleStatsUpgrade(fastify, req, socket, auth);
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
              hostTime: getHostTimeSnapshot(),
              timestamp: new Date().toISOString()
            })
          )
        );
      }
    } catch {
      // Ignore initial snapshot errors
    }
  });

  const clockTimer = setInterval(() => {
    if (clients.size > 0) {
      wsHub.broadcast({ type: 'host:time', hostTime: getHostTimeSnapshot() });
    }
  }, 1000);
  clockTimer.unref?.();

  fastify.addHook('onClose', async () => {
    clearInterval(clockTimer);
    for (const socket of clients) {
      socket.destroy();
    }
    clients.clear();
  });
}

websocketPlugin[Symbol.for('skip-override')] = true;
