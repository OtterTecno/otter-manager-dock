// ESM
import http from 'node:http';

function formatBytesToGb(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 GB';
  const gb = bytes / (1024 ** 3);
  return `${gb.toFixed(1)} GB`;
}

/**
 * Queries Docker Engine API GET /info over Unix socket or TCP.
 * Uses Node.js built-in node:http with a strict timeout.
 */
export function fetchDockerHostInfo(hostRecord, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const protocol = hostRecord.protocol;
    if (protocol !== 'unix' && protocol !== 'tcp') {
      return reject(
        new Error(`Protocolo '${protocol}' aún no soportado para consulta directa de métricas (usa unix o tcp).`)
      );
    }

    const requestOptions =
      protocol === 'unix'
        ? {
            socketPath: hostRecord.host,
            path: '/info',
            method: 'GET'
          }
        : {
            hostname: hostRecord.host,
            port: hostRecord.port || 2375,
            path: '/info',
            method: 'GET'
          };

    const req = http.request(requestOptions, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error(`Docker Engine respondió con estado ${res.statusCode}`));
        }
        try {
          const info = JSON.parse(body);
          resolve({
            cpus: Number(info.NCPU || 0),
            memTotalBytes: Number(info.MemTotal || 0),
            memTotal: formatBytesToGb(Number(info.MemTotal || 0)),
            containersTotal: Number(info.Containers || 0),
            containersRunning: Number(info.ContainersRunning || 0),
            containersStopped: Number(info.ContainersStopped || 0),
            containersPaused: Number(info.ContainersPaused || 0),
            dockerVersion: String(info.ServerVersion || ''),
            os: String(info.OperatingSystem || '')
          });
        } catch {
          reject(new Error('Respuesta inválida desde Docker Engine API'));
        }
      });
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('Tiempo de espera agotado al conectar con Docker Engine'));
    });

    req.on('error', (err) => {
      reject(new Error(`No se pudo conectar al host Docker: ${err.message}`));
    });

    req.end();
  });
}
