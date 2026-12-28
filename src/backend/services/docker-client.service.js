// ESM
import http from 'node:http';

function formatBytesToGb(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 GB';
  const gb = bytes / (1024 ** 3);
  return `${gb.toFixed(1)} GB`;
}

function formatPorts(ports = []) {
  if (!Array.isArray(ports) || ports.length === 0) return '—';
  const unique = new Set();
  for (const p of ports) {
    if (p.PublicPort) {
      unique.add(`${p.PublicPort}:${p.PrivatePort}/${p.Type || 'tcp'}`);
    } else if (p.PrivatePort) {
      unique.add(`${p.PrivatePort}/${p.Type || 'tcp'}`);
    }
  }
  return Array.from(unique).join(', ') || '—';
}

function dockerRequest(hostRecord, { method = 'GET', path, timeoutMs = 4000 }) {
  return new Promise((resolve, reject) => {
    const protocol = hostRecord.protocol;
    if (protocol !== 'unix' && protocol !== 'tcp') {
      return reject(
        new Error(
          `Protocolo '${protocol}' aún no soportado para consulta directa (usa unix o tcp).`
        )
      );
    }

    const requestOptions =
      protocol === 'unix'
        ? { socketPath: hostRecord.host, path, method }
        : { hostname: hostRecord.host, port: hostRecord.port || 2375, path, method };

    const req = http.request(requestOptions, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          let detail = `Docker Engine respondió con estado ${res.statusCode}`;
          try {
            const parsed = JSON.parse(body);
            if (parsed?.message) detail = parsed.message;
          } catch {
            // Keep default detail
          }
          return reject(new Error(detail));
        }
        resolve({ statusCode: res.statusCode, body });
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

export async function fetchDockerHostInfo(hostRecord, timeoutMs = 3000) {
  const { body } = await dockerRequest(hostRecord, {
    method: 'GET',
    path: '/info',
    timeoutMs
  });

  const info = JSON.parse(body);
  return {
    cpus: Number(info.NCPU || 0),
    memTotalBytes: Number(info.MemTotal || 0),
    memTotal: formatBytesToGb(Number(info.MemTotal || 0)),
    containersTotal: Number(info.Containers || 0),
    containersRunning: Number(info.ContainersRunning || 0),
    containersStopped: Number(info.ContainersStopped || 0),
    containersPaused: Number(info.ContainersPaused || 0),
    dockerVersion: String(info.ServerVersion || ''),
    os: String(info.OperatingSystem || '')
  };
}

function extractPrimaryIp(networkSettings) {
  const networks = networkSettings?.Networks;
  if (!networks || typeof networks !== 'object') return '—';
  for (const net of Object.values(networks)) {
    if (net?.IPAddress) return net.IPAddress;
  }
  return '—';
}

function maskEnvList(envList = []) {
  if (!Array.isArray(envList)) return [];
  return envList.map((item) => {
    const idx = String(item).indexOf('=');
    if (idx === -1) return item;
    const key = item.slice(0, idx);
    const val = item.slice(idx + 1);
    if (/pass|secret|token|key|auth|pwd/i.test(key)) {
      return `${key}=••••••••`;
    }
    return `${key}=${val}`;
  });
}

export async function fetchDockerContainers(hostRecord, timeoutMs = 5000) {
  const { body } = await dockerRequest(hostRecord, {
    method: 'GET',
    path: '/containers/json?all=1',
    timeoutMs
  });

  const rawList = JSON.parse(body);
  return rawList.map((c) => {
    const rawName = Array.isArray(c.Names) && c.Names[0] ? c.Names[0] : c.Id.slice(0, 12);
    const state = String(c.State || '').toLowerCase();
    const labels = c.Labels || {};
    const stack =
      labels['com.docker.compose.project'] ||
      labels['com.docker.stack.namespace'] ||
      null;

    return {
      id: c.Id,
      shortId: c.Id.slice(0, 12),
      name: rawName.replace(/^\//, ''),
      image: c.Image || 'unknown',
      status: state === 'running' ? 'running' : 'stopped',
      state,
      uptime: c.Status || state,
      statusText: c.Status || state,
      ip: extractPrimaryIp(c.NetworkSettings),
      stack,
      ports: formatPorts(c.Ports),
      createdAt: c.Created ? new Date(c.Created * 1000).toISOString() : ''
    };
  });
}

export async function inspectDockerContainer(hostRecord, containerId, timeoutMs = 5000) {
  const safeId = encodeURIComponent(containerId);
  const { body } = await dockerRequest(hostRecord, {
    method: 'GET',
    path: `/containers/${safeId}/json`,
    timeoutMs
  });

  const data = JSON.parse(body);
  const labels = data.Config?.Labels || {};
  const stack =
    labels['com.docker.compose.project'] ||
    labels['com.docker.stack.namespace'] ||
    null;

  const networks = Object.entries(data.NetworkSettings?.Networks || {}).map(([name, net]) => ({
    name,
    ip: net?.IPAddress || '—',
    gateway: net?.Gateway || '—',
    mac: net?.MacAddress || '—'
  }));

  const mounts = (data.Mounts || []).map((m) => ({
    type: m.Type || 'bind',
    source: m.Source || m.Name || '—',
    destination: m.Destination || '—',
    rw: Boolean(m.RW)
  }));

  const hostConfig = data.HostConfig || {};
  const healthConfig = data.Config?.Healthcheck || null;
  const healthState = data.State?.Health || null;
  const maskedEnv = maskEnvList(data.Config?.Env || []);

  const formatMemLimit = (bytes) => {
    if (!bytes || bytes <= 0) return 'unlimited';
    if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
    return `${Math.round(bytes / 1024 ** 2)} MB`;
  };

  return {
    id: data.Id,
    shortId: String(data.Id || '').slice(0, 12),
    name: String(data.Name || '').replace(/^\//, ''),
    image: data.Config?.Image || 'unknown',
    created: data.Created || '',
    hostname: data.Config?.Hostname || '—',
    workingDir: data.Config?.WorkingDir || '/',
    user: data.Config?.User || 'default',
    stack,
    state: {
      status: data.State?.Status || 'unknown',
      running: Boolean(data.State?.Running),
      pid: Number(data.State?.Pid || 0),
      startedAt: data.State?.StartedAt || '',
      finishedAt: data.State?.FinishedAt || '',
      restartCount: Number(data.RestartCount || 0),
      oomKilled: Boolean(data.State?.OOMKilled)
    },
    restartPolicy: hostConfig.RestartPolicy?.Name || 'no',
    cmd: Array.isArray(data.Config?.Cmd) ? data.Config.Cmd.join(' ') : '',
    entrypoint: Array.isArray(data.Config?.Entrypoint)
      ? data.Config.Entrypoint.join(' ')
      : String(data.Config?.Entrypoint || ''),
    networkMode: hostConfig.NetworkMode || 'default',
    networks,
    mounts,
    env: maskedEnv,
    labels,
    security: {
      privileged: Boolean(hostConfig.Privileged),
      readonlyRootfs: Boolean(hostConfig.ReadonlyRootfs),
      user: data.Config?.User || 'default',
      capAdd: hostConfig.CapAdd || [],
      capDrop: hostConfig.CapDrop || [],
      securityOpt: hostConfig.SecurityOpt || []
    },
    resources: {
      cpuShares: hostConfig.CpuShares ? String(hostConfig.CpuShares) : 'default',
      cpus: hostConfig.NanoCpus ? `${(hostConfig.NanoCpus / 1e9).toFixed(2)}` : 'unlimited',
      memory: formatMemLimit(hostConfig.Memory),
      memorySwap:
        hostConfig.MemorySwap && hostConfig.MemorySwap > 0
          ? formatMemLimit(hostConfig.MemorySwap)
          : 'unlimited',
      memoryReservation: formatMemLimit(hostConfig.MemoryReservation),
      pidsLimit:
        hostConfig.PidsLimit && hostConfig.PidsLimit > 0
          ? String(hostConfig.PidsLimit)
          : 'unlimited',
      oomKillDisabled: Boolean(hostConfig.OomKillDisable),
      cpuPeriodQuota: `${hostConfig.CpuPeriod || 0}/${hostConfig.CpuQuota || 0}`,
      cgroup: hostConfig.Cgroup || 'default',
      cgroupParent: hostConfig.CgroupParent || 'default',
      cgroupnsMode: hostConfig.CgroupnsMode || 'private'
    },
    health: {
      configured: Boolean(healthConfig || healthState),
      status: healthState?.Status || 'none',
      failingStreak: Number(healthState?.FailingStreak || 0),
      test: Array.isArray(healthConfig?.Test) ? healthConfig.Test.join(' ') : '—',
      log: (healthState?.Log || []).slice(-5).reverse()
    }
  };
}

export async function runDockerContainerAction(hostRecord, containerId, action) {
  const safeId = encodeURIComponent(containerId);
  if (!['start', 'stop', 'restart'].includes(action)) {
    throw new Error('Acción de contenedor no soportada');
  }
  await dockerRequest(hostRecord, {
    method: 'POST',
    path: `/containers/${safeId}/${action}`,
    timeoutMs: 15000
  });
  return { ok: true };
}

export async function removeDockerContainer(hostRecord, containerId) {
  const safeId = encodeURIComponent(containerId);
  await dockerRequest(hostRecord, {
    method: 'DELETE',
    path: `/containers/${safeId}?force=1`,
    timeoutMs: 10000
  });
  return { ok: true };
}

function demuxDockerLogBuffer(buf) {
  // Docker non-TTY streams use 8-byte headers: [streamType(1), 0, 0, 0, payloadSize(4 BE)]
  if (buf.length < 8 || (buf[0] !== 1 && buf[0] !== 2) || buf[1] !== 0 || buf[2] !== 0 || buf[3] !== 0) {
    return buf.toString('utf8');
  }

  const chunks = [];
  let offset = 0;
  while (offset + 8 <= buf.length) {
    const streamType = buf[offset];
    if (streamType !== 1 && streamType !== 2 && streamType !== 0) {
      return buf.toString('utf8');
    }
    const size = buf.readUInt32BE(offset + 4);
    offset += 8;
    if (offset + size > buf.length) {
      chunks.push(buf.subarray(offset).toString('utf8'));
      break;
    }
    chunks.push(buf.subarray(offset, offset + size).toString('utf8'));
    offset += size;
  }
  return chunks.join('');
}

export function fetchDockerContainerLogs(hostRecord, containerId, tail = 150, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const protocol = hostRecord.protocol;
    if (protocol !== 'unix' && protocol !== 'tcp') {
      return reject(new Error(`Protocolo '${protocol}' no soportado para logs.`));
    }

    const safeId = encodeURIComponent(containerId);
    const safeTail = Math.min(Math.max(10, Number(tail) || 150), 1000);
    const reqPath = `/containers/${safeId}/logs?stdout=1&stderr=1&timestamps=1&tail=${safeTail}`;

    const requestOptions =
      protocol === 'unix'
        ? { socketPath: hostRecord.host, path: reqPath, method: 'GET' }
        : { hostname: hostRecord.host, port: hostRecord.port || 2375, path: reqPath, method: 'GET' };

    const req = http.request(requestOptions, (res) => {
      const buffers = [];
      res.on('data', (chunk) => buffers.push(chunk));
      res.on('end', () => {
        const full = Buffer.concat(buffers);
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error(`Docker Engine respondió ${res.statusCode} al leer logs`));
        }
        const text = demuxDockerLogBuffer(full);
        const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
        resolve(lines);
      });
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('Tiempo de espera agotado al leer logs del contenedor'));
    });

    req.on('error', (err) => {
      reject(new Error(`No se pudieron leer los logs: ${err.message}`));
    });

    req.end();
  });
}
