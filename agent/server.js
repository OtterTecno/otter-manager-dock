// ESM — Otter Dock Remote Agent (zero external dependencies, Node.js 24 LTS)
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.AGENT_PORT || 4002);
const HOST = process.env.AGENT_HOST || '0.0.0.0';
const DOCKER_SOCKET = process.env.DOCKER_SOCKET || '/var/run/docker.sock';
const AGENT_TOKEN = process.env.OTTER_AGENT_TOKEN || '';

if (!AGENT_TOKEN || AGENT_TOKEN.length < 16) {
  console.error('FATAL: OTTER_AGENT_TOKEN must be set (min 16 characters).');
  process.exit(1);
}

function timingSafeEquals(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function dockerGet(path) {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath: DOCKER_SOCKET, path, method: 'GET' }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => {
        body += c;
      });
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error(`Docker Engine status ${res.statusCode}`));
        }
        resolve(JSON.parse(body || '{}'));
      });
    });
    req.setTimeout(4000, () => req.destroy(new Error('Docker socket timeout')));
    req.on('error', reject);
    req.end();
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json');

  const authHeader = req.headers.authorization || '';
  const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!timingSafeEquals(provided, AGENT_TOKEN)) {
    res.writeHead(401);
    res.end(JSON.stringify({ error: 'Unauthorized' }));
    return;
  }

  if (req.method === 'GET' && req.url === '/health') {
    try {
      const info = await dockerGet('/info');
      const memGb = info.MemTotal ? `${(info.MemTotal / 1024 ** 3).toFixed(1)} GB` : '0 GB';
      res.writeHead(200);
      res.end(
        JSON.stringify({
          ok: true,
          agent: 'otter-dock-agent',
          dockerVersion: info.ServerVersion || '',
          os: info.OperatingSystem || '',
          cpus: Number(info.NCPU || 0),
          memTotal: memGb,
          containersTotal: Number(info.Containers || 0),
          containersRunning: Number(info.ContainersRunning || 0),
          containersStopped: Number(info.ContainersStopped || 0),
          timestamp: new Date().toISOString()
        })
      );
    } catch (err) {
      res.writeHead(502);
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }

  res.writeHead(404);
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, HOST, () => {
  console.log(`Otter Dock Agent listening on http://${HOST}:${PORT} (socket: ${DOCKER_SOCKET})`);
});
