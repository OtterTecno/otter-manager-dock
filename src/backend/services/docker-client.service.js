// ESM
import http from 'node:http';
import os from 'node:os';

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

export function dockerRequest(
  hostRecord,
  { method = 'GET', path, body = null, timeoutMs = 4000, maxResponseBytes = 8 * 1024 * 1024 }
) {
  return new Promise((resolve, reject) => {
    const protocol = hostRecord.protocol;
    if (protocol !== 'unix' && protocol !== 'tcp') {
      return reject(
        new Error(
          `Protocolo '${protocol}' aún no soportado para consulta directa (usa unix o tcp).`
        )
      );
    }

    const payload = body !== null ? JSON.stringify(body) : null;
    const headers = payload
      ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
      : {};

    const requestOptions =
      protocol === 'unix'
        ? { socketPath: hostRecord.host, path, method, headers }
        : { hostname: hostRecord.host, port: hostRecord.port || 2375, path, method, headers };

    const req = http.request(requestOptions, (res) => {
      const chunks = [];
      let totalBytes = 0;
      let truncated = false;
      res.on('data', (chunk) => {
        if (truncated) return;
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        if (totalBytes + buf.length > maxResponseBytes) {
          const allowed = Math.max(0, maxResponseBytes - totalBytes);
          if (allowed > 0) chunks.push(buf.subarray(0, allowed));
          truncated = true;
          return;
        }
        chunks.push(buf);
        totalBytes += buf.length;
      });
      res.on('end', () => {
        const resBody = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode < 200 || res.statusCode >= 300) {
          let detail = `Docker Engine respondió con estado ${res.statusCode}`;
          try {
            const parsed = JSON.parse(resBody);
            if (parsed?.message) detail = parsed.message;
          } catch {
            // Keep default detail
          }
          return reject(new Error(detail));
        }
        resolve({ statusCode: res.statusCode, body: resBody });
      });
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('Tiempo de espera agotado al conectar con Docker Engine'));
    });

    req.on('error', (err) => {
      reject(new Error(`No se pudo conectar al host Docker: ${err.message}`));
    });

    if (payload) {
      req.write(payload);
    }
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
    const composeWorkingDir = labels['com.docker.compose.project.working_dir'] || '';
    const composeConfigFiles = labels['com.docker.compose.project.config_files'] || '';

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
      composeWorkingDir,
      composeConfigFiles,
      ports: formatPorts(c.Ports),
      createdUnix: Number(c.Created || 0),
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
    rw: Boolean(m.RW),
    propagation: m.Propagation || 'rprivate'
  }));

  const portSet = new Set();
  for (const [containerPort, bindings] of Object.entries(data.NetworkSettings?.Ports || {})) {
    if (Array.isArray(bindings) && bindings.length > 0) {
      for (const b of bindings) {
        portSet.add(`${b.HostPort} → ${containerPort}`);
      }
    } else {
      portSet.add(containerPort);
    }
  }
  const ports = Array.from(portSet);

  const hostConfig = data.HostConfig || {};
  const healthConfig = data.Config?.Healthcheck || null;
  const healthState = data.State?.Health || null;
  const maskedEnv = maskEnvList(data.Config?.Env || []);

  const formatMemLimit = (bytes) => {
    if (!bytes || bytes <= 0) return 'unlimited';
    if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
    return `${Math.round(bytes / 1024 ** 2)} MB`;
  };

function parseDockerInstruction(createdBy = '') {
  const cleaned = String(createdBy || '')
    .replace(/^\/bin\/sh -c #\(nop\)\s*/i, '')
    .replace(/^\/bin\/sh -c\s*/i, 'RUN ')
    .trim();

  const match = /^(ADD|COPY|RUN|ENV|WORKDIR|CMD|ENTRYPOINT|EXPOSE|USER|LABEL|ARG|VOLUME|HEALTHCHECK|STOPSIGNAL)\b/i.exec(
    cleaned
  );
  return {
    instruction: match ? match[1].toUpperCase() : 'LAYER',
    command: cleaned || '—'
  };
}

  let imageDetails = null;
  if (data.Image) {
    try {
      const [imgRes, histRes] = await Promise.all([
        dockerRequest(hostRecord, {
          method: 'GET',
          path: `/images/${encodeURIComponent(data.Image)}/json`,
          timeoutMs: 3000
        }),
        dockerRequest(hostRecord, {
          method: 'GET',
          path: `/images/${encodeURIComponent(data.Image)}/history`,
          timeoutMs: 3000
        }).catch(() => ({ body: '[]' }))
      ]);

      const img = JSON.parse(imgRes.body);
      const rawHistory = JSON.parse(histRes.body || '[]');
      const history = Array.isArray(rawHistory)
        ? rawHistory.map((item, idx) => {
            const { instruction, command } = parseDockerInstruction(item.CreatedBy);
            const sizeBytes = Number(item.Size || 0);
            return {
              index: rawHistory.length - idx,
              instruction,
              command,
              sizeBytes,
              size: formatBytesHuman(sizeBytes),
              isLarge: sizeBytes >= 50 * 1024 * 1024,
              created: item.Created ? new Date(item.Created * 1000).toISOString() : ''
            };
          })
        : [];

      imageDetails = {
        id: String(img.Id || data.Image),
        shortId: String(img.Id || data.Image).replace(/^sha256:/, '').slice(0, 12),
        repoTags: Array.isArray(img.RepoTags) ? img.RepoTags : [],
        repoDigests: Array.isArray(img.RepoDigests) ? img.RepoDigests : [],
        os: img.Os || 'linux',
        architecture: img.Architecture || 'amd64',
        size: formatBytesHuman(Number(img.Size || 0)),
        sizeBytes: Number(img.Size || 0),
        created: img.Created || '',
        dockerVersion: img.DockerVersion || '—',
        author: img.Author || '—',
        layers: Array.isArray(img.RootFS?.Layers) ? img.RootFS.Layers : [],
        history
      };
    } catch {
      imageDetails = {
        id: String(data.Image),
        shortId: String(data.Image).replace(/^sha256:/, '').slice(0, 12),
        repoTags: [data.Config?.Image || 'unknown'],
        repoDigests: [],
        os: 'linux',
        architecture: '—',
        size: '—',
        sizeBytes: 0,
        created: '',
        dockerVersion: '—',
        author: '—',
        layers: [],
        history: []
      };
    }
  }

  return {
    id: data.Id,
    shortId: String(data.Id || '').slice(0, 12),
    name: String(data.Name || '').replace(/^\//, ''),
    image: data.Config?.Image || 'unknown',
    imageDetails,
    created: data.Created || '',
    hostname: data.Config?.Hostname || '—',
    workingDir: data.Config?.WorkingDir || '/',
    user: data.Config?.User || 'default',
    stack,
    composeWorkingDir: labels['com.docker.compose.project.working_dir'] || '',
    composeConfigFiles: labels['com.docker.compose.project.config_files'] || '',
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
    ports,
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

function formatBytesHuman(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${Math.round(bytes)} B`;
}

export async function fetchDockerContainerStats(hostRecord, containerId, timeoutMs = 6000) {
  const safeId = encodeURIComponent(containerId);
  const { body } = await dockerRequest(hostRecord, {
    method: 'GET',
    path: `/containers/${safeId}/stats?stream=false`,
    timeoutMs
  });

  const stats = JSON.parse(body);

  // CPU %
  const cpuDelta =
    (stats.cpu_stats?.cpu_usage?.total_usage || 0) -
    (stats.precpu_stats?.cpu_usage?.total_usage || 0);
  const systemDelta =
    (stats.cpu_stats?.system_cpu_usage || 0) -
    (stats.precpu_stats?.system_cpu_usage || 0);
  const onlineCpus =
    stats.cpu_stats?.online_cpus ||
    stats.cpu_stats?.cpu_usage?.percpu_usage?.length ||
    1;
  const cpuPercent =
    systemDelta > 0 && cpuDelta > 0 ? Number(((cpuDelta / systemDelta) * onlineCpus * 100).toFixed(1)) : 0;

  // Memory
  const memUsage =
    (stats.memory_stats?.usage || 0) - (stats.memory_stats?.stats?.cache || 0);
  const memLimit = stats.memory_stats?.limit || 0;
  const memPercent = memLimit > 0 ? Number(((memUsage / memLimit) * 100).toFixed(1)) : 0;

  // Network I/O
  let rxBytes = 0;
  let txBytes = 0;
  for (const net of Object.values(stats.networks || {})) {
    rxBytes += Number(net?.rx_bytes || 0);
    txBytes += Number(net?.tx_bytes || 0);
  }

  // Disk I/O
  let readBytes = 0;
  let writeBytes = 0;
  for (const entry of stats.blkio_stats?.io_service_bytes_recursive || []) {
    const op = String(entry?.op || '').toLowerCase();
    if (op === 'read') readBytes += Number(entry?.value || 0);
    if (op === 'write') writeBytes += Number(entry?.value || 0);
  }

  return {
    cpuPercent,
    memoryPercent: memPercent,
    memoryUsedMb: Number((Math.max(0, memUsage) / (1024 ** 2)).toFixed(2)),
    memoryUsed: formatBytesHuman(Math.max(0, memUsage)),
    memoryLimit: formatBytesHuman(memLimit),
    networkTotalKb: Number(((rxBytes + txBytes) / 1024).toFixed(2)),
    networkRx: formatBytesHuman(rxBytes),
    networkTx: formatBytesHuman(txBytes),
    diskRead: formatBytesHuman(readBytes),
    diskWrite: formatBytesHuman(writeBytes),
    pids: Number(stats.pids_stats?.current || 0)
  };
}

/**
 * Fetches native `docker logs --timestamps --since <since> --until <until>` for a container.
 */
export async function fetchDockerContainerLogsRange(
  hostRecord,
  containerId,
  { since = 0, until = 0 } = {},
  timeoutMs = 10000
) {
  const safeId = encodeURIComponent(containerId);
  const qs = new URLSearchParams({
    stdout: '1',
    stderr: '1',
    timestamps: '1'
  });
  if (since > 0) qs.set('since', String(Math.floor(since)));
  if (until > 0) qs.set('until', String(Math.floor(until)));

  const { body } = await dockerRequest(hostRecord, {
    method: 'GET',
    path: `/containers/${safeId}/logs?${qs.toString()}`,
    timeoutMs
  });

  return String(body || '')
    .split('\n')
    .map((line) => line.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim())
    .filter(Boolean);
}

function parseDockerStatsFrame(stats) {
  const cpuDelta =
    (stats.cpu_stats?.cpu_usage?.total_usage || 0) -
    (stats.precpu_stats?.cpu_usage?.total_usage || 0);
  const systemDelta =
    (stats.cpu_stats?.system_cpu_usage || 0) -
    (stats.precpu_stats?.system_cpu_usage || 0);
  const onlineCpus =
    stats.cpu_stats?.online_cpus ||
    stats.cpu_stats?.cpu_usage?.percpu_usage?.length ||
    1;
  const cpuPercent =
    systemDelta > 0 && cpuDelta > 0
      ? Number(((cpuDelta / systemDelta) * onlineCpus * 100).toFixed(2))
      : 0;

  const memUsage =
    (stats.memory_stats?.usage || 0) - (stats.memory_stats?.stats?.cache || 0);
  const memLimit = stats.memory_stats?.limit || 0;
  const memPercent = memLimit > 0 ? Number(((memUsage / memLimit) * 100).toFixed(2)) : 0;

  let rxBytes = 0;
  let txBytes = 0;
  for (const net of Object.values(stats.networks || {})) {
    rxBytes += Number(net?.rx_bytes || 0);
    txBytes += Number(net?.tx_bytes || 0);
  }

  let readBytes = 0;
  let writeBytes = 0;
  for (const entry of stats.blkio_stats?.io_service_bytes_recursive || []) {
    const op = String(entry?.op || '').toLowerCase();
    if (op === 'read') readBytes += Number(entry?.value || 0);
    if (op === 'write') writeBytes += Number(entry?.value || 0);
  }

  return {
    cpuPercent,
    memoryPercent: memPercent,
    memoryUsedMb: Number((Math.max(0, memUsage) / (1024 ** 2)).toFixed(2)),
    memoryUsed: formatBytesHuman(Math.max(0, memUsage)),
    memoryLimit: formatBytesHuman(memLimit),
    networkTotalKb: Number(((rxBytes + txBytes) / 1024).toFixed(2)),
    networkRx: formatBytesHuman(rxBytes),
    networkTx: formatBytesHuman(txBytes),
    diskRead: formatBytesHuman(readBytes),
    diskWrite: formatBytesHuman(writeBytes),
    pids: Number(stats.pids_stats?.current || 0)
  };
}

/**
 * Opens a real Docker Engine `GET /containers/:id/stats?stream=true` stream.
 * Returns a `close()` function to abort the stream cleanly.
 */
export function openDockerContainerStatsStream(hostRecord, containerId, onFrame, onError) {
  const safeId = encodeURIComponent(containerId);
  const requestOptions =
    hostRecord.protocol === 'unix'
      ? { socketPath: hostRecord.host, path: `/containers/${safeId}/stats?stream=true`, method: 'GET' }
      : {
          hostname: hostRecord.host,
          port: hostRecord.port || 2375,
          path: `/containers/${safeId}/stats?stream=true`,
          method: 'GET'
        };

  let closed = false;
  let buffer = '';
  const req = http.request(requestOptions, (res) => {
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      if (closed) return;
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed);
          onFrame(parseDockerStatsFrame(parsed));
        } catch {
          // Ignore partial JSON frame
        }
      }
    });
    res.on('error', (err) => {
      if (!closed) onError?.(err);
    });
  });

  req.on('error', (err) => {
    if (!closed) onError?.(err);
  });
  req.end();

  return () => {
    closed = true;
    req.destroy();
  };
}

export async function fetchDockerContainerProcesses(hostRecord, containerId, timeoutMs = 5000) {
  const safeId = encodeURIComponent(containerId);
  const { body } = await dockerRequest(hostRecord, {
    method: 'GET',
    path: `/containers/${safeId}/top`,
    timeoutMs
  });

  const data = JSON.parse(body);
  return {
    titles: Array.isArray(data.Titles) ? data.Titles : [],
    processes: Array.isArray(data.Processes) ? data.Processes : []
  };
}

export async function execDockerContainerCommand(
  hostRecord,
  containerId,
  { command, shell = 'sh', user = 'root' }
) {
  const safeId = encodeURIComponent(containerId);
  const safeShell = shell === 'bash' ? '/bin/bash' : '/bin/sh';

  // Convert interactive `top` into a single batch snapshot so one-shot exec does not hang
  let effectiveCommand = String(command || '').trim();
  if (/^top(\s|$)/.test(effectiveCommand) && !/\s-(b|n)\b/.test(effectiveCommand)) {
    effectiveCommand = 'top -b -n 1';
  }

  const execBody = {
    AttachStdout: true,
    AttachStderr: true,
    Tty: true,
    Cmd: [safeShell, '-c', effectiveCommand]
  };
  if (user && user !== 'default') {
    execBody.User = String(user);
  }

  const createRes = await dockerRequest(hostRecord, {
    method: 'POST',
    path: `/containers/${safeId}/exec`,
    body: execBody,
    timeoutMs: 5000
  });

  const { Id: execId } = JSON.parse(createRes.body);
  if (!execId) {
    throw new Error('No se pudo crear la sesión exec en Docker');
  }

  const startRes = await dockerRequest(hostRecord, {
    method: 'POST',
    path: `/exec/${encodeURIComponent(execId)}/start`,
    body: { Detach: false, Tty: true },
    timeoutMs: 15000
  });

  let exitCode = 0;
  try {
    const inspectRes = await dockerRequest(hostRecord, {
      method: 'GET',
      path: `/exec/${encodeURIComponent(execId)}/json`,
      timeoutMs: 3000
    });
    const inspectData = JSON.parse(inspectRes.body);
    exitCode = Number(inspectData.ExitCode ?? 0);
  } catch {
    // Ignore inspect error
  }

  return {
    output: startRes.body || '',
    exitCode
  };
}

export async function recreateDockerContainer(hostRecord, containerId, payload) {
  const selfShortId = os.hostname();
  if (selfShortId && String(containerId).startsWith(selfShortId)) {
    throw new Error(
      'No puedes recrear el propio contenedor de otter-manager-dock desde sí mismo (se detendría a mitad del proceso). Usa docker compose up -d en el host.'
    );
  }

  const safeOldId = encodeURIComponent(containerId);

  // Enforce that the container must be stopped before editing
  const currentRes = await dockerRequest(hostRecord, {
    method: 'GET',
    path: `/containers/${safeOldId}/json`,
    timeoutMs: 5000
  });
  const currentData = JSON.parse(currentRes.body);
  if (currentData?.State?.Running) {
    throw new Error('El contenedor debe estar detenido antes de editarlo.');
  }

  if (payload.pullImage && payload.image) {
    await dockerRequest(hostRecord, {
      method: 'POST',
      path: `/images/create?fromImage=${encodeURIComponent(payload.image)}`,
      timeoutMs: 60000
    });
  }

  await dockerRequest(hostRecord, {
    method: 'DELETE',
    path: `/containers/${safeOldId}?force=1`,
    timeoutMs: 10000
  });

  // Build ExposedPorts & PortBindings
  const exposedPorts = {};
  const portBindings = {};
  for (const p of payload.ports || []) {
    if (!p.containerPort) continue;
    const proto = p.protocol === 'udp' ? 'udp' : 'tcp';
    const key = `${p.containerPort}/${proto}`;
    exposedPorts[key] = {};
    if (p.hostPort) {
      portBindings[key] = [{ HostIp: '0.0.0.0', HostPort: String(p.hostPort) }];
    }
  }

  // Build Binds
  const binds = (payload.volumes || [])
    .filter((v) => v.source && v.destination)
    .map((v) => `${v.source}:${v.destination}:${v.rw === false ? 'ro' : 'rw'}`);

  // Build Env & Labels
  const env = (payload.env || [])
    .filter((e) => e.key)
    .map((e) => `${e.key}=${e.value ?? ''}`);

  const labels = {};
  for (const l of payload.labels || []) {
    if (l.key) labels[l.key] = String(l.value ?? '');
  }

  const hostConfig = {
    RestartPolicy: { Name: payload.restartPolicy || 'no' },
    NetworkMode: payload.networkMode || 'bridge',
    PortBindings: portBindings,
    Binds: binds,
    Privileged: Boolean(payload.privileged)
  };

  if (payload.memoryMb && Number(payload.memoryMb) > 0) {
    hostConfig.Memory = Math.round(Number(payload.memoryMb) * 1024 * 1024);
  }
  if (payload.cpus && Number(payload.cpus) > 0) {
    hostConfig.NanoCpus = Math.round(Number(payload.cpus) * 1e9);
  }

  const createBody = {
    Image: payload.image,
    ExposedPorts: exposedPorts,
    Env: env,
    Labels: labels,
    HostConfig: hostConfig
  };

  if (payload.cmd && payload.cmd.trim()) {
    createBody.Cmd = payload.cmd.trim().split(/\s+/);
  }
  if (payload.entrypoint && payload.entrypoint.trim()) {
    createBody.Entrypoint = payload.entrypoint.trim().split(/\s+/);
  }
  if (payload.workingDir && payload.workingDir.trim()) {
    createBody.WorkingDir = payload.workingDir.trim();
  }

  const createRes = await dockerRequest(hostRecord, {
    method: 'POST',
    path: `/containers/create?name=${encodeURIComponent(payload.name)}`,
    body: createBody,
    timeoutMs: 15000
  });

  const created = JSON.parse(createRes.body);
  const newId = created.Id;

  if (payload.startAfterUpdate && newId) {
    await dockerRequest(hostRecord, {
      method: 'POST',
      path: `/containers/${encodeURIComponent(newId)}/start`,
      timeoutMs: 15000
    });
  }

  return { id: newId, name: payload.name };
}

function formatImageSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export async function fetchDockerImages(hostRecord, timeoutMs = 5000) {
  const [imagesRes, containersRes] = await Promise.all([
    dockerRequest(hostRecord, { method: 'GET', path: '/images/json?all=0', timeoutMs }),
    dockerRequest(hostRecord, { method: 'GET', path: '/containers/json?all=1', timeoutMs }).catch(
      () => ({ body: '[]' })
    )
  ]);

  const rawImages = JSON.parse(imagesRes.body || '[]');
  const rawContainers = JSON.parse(containersRes.body || '[]');

  const usageMap = new Map();
  for (const c of rawContainers) {
    if (c.ImageID) {
      const list = usageMap.get(c.ImageID) || [];
      const rawName = Array.isArray(c.Names) && c.Names[0] ? c.Names[0].replace(/^\//, '') : (c.Id || '').slice(0, 12);
      list.push({
        name: rawName,
        state: String(c.State || 'exited').toLowerCase()
      });
      usageMap.set(c.ImageID, list);
    }
  }

  return rawImages.map((img) => {
    const id = String(img.Id || '');
    const shortId = id.replace(/^sha256:/, '').slice(0, 12);
    const repoTags = Array.isArray(img.RepoTags) && img.RepoTags.length > 0 ? img.RepoTags : ['<none>:<none>'];
    const primary = repoTags[0];
    const lastColon = primary.lastIndexOf(':');
    const repository = lastColon > 0 ? primary.slice(0, lastColon) : primary;
    const tag = lastColon > 0 ? primary.slice(lastColon + 1) : '<none>';
    const sizeBytes = Number(img.Size || 0);
    const containers = usageMap.get(id) || [];
    const containersCount = containers.length;
    const created = img.Created ? new Date(img.Created * 1000).toISOString() : null;

    return {
      id,
      shortId,
      repoTags,
      repository,
      tag,
      sizeBytes,
      sizeLabel: formatImageSize(sizeBytes),
      created,
      containers,
      containersCount,
      inUse: containersCount > 0,
      dangling: repository === '<none>' && tag === '<none>'
    };
  });
}

export async function removeDockerImage(hostRecord, imageId, force = false, timeoutMs = 15000) {
  await dockerRequest(hostRecord, {
    method: 'DELETE',
    path: `/images/${encodeURIComponent(imageId)}?force=${force ? '1' : '0'}`,
    timeoutMs
  });
  return { ok: true };
}

export async function pruneDockerImages(hostRecord, timeoutMs = 30000) {
  const { body } = await dockerRequest(hostRecord, {
    method: 'POST',
    path: '/images/prune',
    timeoutMs
  });
  const parsed = JSON.parse(body || '{}');
  const deleted = Array.isArray(parsed.ImagesDeleted) ? parsed.ImagesDeleted.length : 0;
  const reclaimedBytes = Number(parsed.SpaceReclaimed || 0);
  return {
    deleted,
    reclaimedBytes,
    reclaimedLabel: formatImageSize(reclaimedBytes)
  };
}

export async function inspectDockerImage(hostRecord, imageId, timeoutMs = 8000) {
  const encoded = encodeURIComponent(imageId);
  const [inspectRes, historyRes] = await Promise.all([
    dockerRequest(hostRecord, { method: 'GET', path: `/images/${encoded}/json`, timeoutMs }),
    dockerRequest(hostRecord, { method: 'GET', path: `/images/${encoded}/history`, timeoutMs }).catch(
      () => ({ body: '[]' })
    )
  ]);

  const info = JSON.parse(inspectRes.body || '{}');
  const rawHistory = JSON.parse(historyRes.body || '[]');
  const cfg = info.Config || {};

  const exposedPorts = cfg.ExposedPorts ? Object.keys(cfg.ExposedPorts) : [];
  const volumes = cfg.Volumes ? Object.keys(cfg.Volumes) : [];
  const layers = Array.isArray(info.RootFS?.Layers) ? info.RootFS.Layers : [];

  const history = Array.isArray(rawHistory)
    ? rawHistory.map((h, idx) => {
        const command = String(h.CreatedBy || '');
        const cleanCmd = command.replace(/^\/bin\/sh -c (#\(nop\)\s*)?/, '').trim();
        const firstWord = (cleanCmd.split(/\s+/)[0] || '').toUpperCase();
        const known = ['RUN', 'COPY', 'ADD', 'ENV', 'WORKDIR', 'CMD', 'ENTRYPOINT', 'EXPOSE', 'VOLUME', 'LABEL', 'ARG', 'USER'];
        const instruction = known.includes(firstWord)
          ? firstWord
          : command.includes('/bin/sh -c') && !command.includes('#(nop)')
            ? 'RUN'
            : 'LAYER';
        const sizeBytes = Number(h.Size || 0);
        return {
          index: idx + 1,
          id: h.Id && h.Id !== '<missing>' ? String(h.Id).replace(/^sha256:/, '').slice(0, 12) : '<missing>',
          created: h.Created ? new Date(h.Created * 1000).toISOString() : null,
          createdBy: command,
          command,
          instruction,
          sizeBytes,
          sizeLabel: formatImageSize(sizeBytes),
          isLarge: sizeBytes >= 50 * 1024 * 1024,
          comment: String(h.Comment || '')
        };
      })
    : [];

  return {
    id: String(info.Id || imageId),
    shortId: String(info.Id || imageId).replace(/^sha256:/, '').slice(0, 12),
    repoTags: Array.isArray(info.RepoTags) ? info.RepoTags : [],
    created: info.Created || null,
    sizeBytes: Number(info.Size || 0),
    sizeLabel: formatImageSize(Number(info.Size || 0)),
    architecture: String(info.Architecture || '—'),
    os: String(info.Os || '—'),
    dockerVersion: String(info.DockerVersion || '—'),
    author: String(info.Author || '—'),
    workingDir: String(cfg.WorkingDir || '—'),
    user: String(cfg.User || 'root'),
    env: maskEnvList(cfg.Env || []),
    exposedPorts,
    cmd: Array.isArray(cfg.Cmd) ? cfg.Cmd : cfg.Cmd ? [String(cfg.Cmd)] : [],
    entrypoint: Array.isArray(cfg.Entrypoint)
      ? cfg.Entrypoint
      : cfg.Entrypoint
        ? [String(cfg.Entrypoint)]
        : [],
    volumes,
    labels: cfg.Labels || {},
    layers,
    history
  };
}

export async function fetchDockerSystemDf(hostRecord, timeoutMs = 10000) {
  const { body } = await dockerRequest(hostRecord, {
    method: 'GET',
    path: '/system/df',
    timeoutMs
  });
  const df = JSON.parse(body || '{}');

  const images = Array.isArray(df.Images) ? df.Images : [];
  const containers = Array.isArray(df.Containers) ? df.Containers : [];
  const volumes = Array.isArray(df.Volumes) ? df.Volumes : [];
  const buildCache = Array.isArray(df.BuildCache) ? df.BuildCache : [];

  const imgSize = images.reduce((s, i) => s + Number(i.Size || 0), 0);
  const imgActive = images.filter((i) => Number(i.Containers || 0) > 0).length;
  const imgReclaimable = images
    .filter((i) => Number(i.Containers || 0) === 0)
    .reduce((s, i) => s + Number(i.Size || 0), 0);

  const ctrSize = containers.reduce((s, c) => s + Number(c.SizeRw || 0), 0);
  const ctrActive = containers.filter((c) => c.State === 'running').length;

  const volSize = volumes.reduce((s, v) => s + Number(v.UsageData?.Size || 0), 0);
  const volActive = volumes.filter((v) => Number(v.UsageData?.RefCount || 0) > 0).length;

  const bcSize = buildCache.reduce((s, b) => s + Number(b.Size || 0), 0);
  const bcReclaimable = buildCache
    .filter((b) => !b.InUse)
    .reduce((s, b) => s + Number(b.Size || 0), 0);

  return {
    images: {
      total: images.length,
      active: imgActive,
      sizeLabel: formatImageSize(imgSize),
      reclaimableLabel: formatImageSize(imgReclaimable)
    },
    containers: {
      total: containers.length,
      active: ctrActive,
      sizeLabel: formatImageSize(ctrSize)
    },
    volumes: {
      total: volumes.length,
      active: volActive,
      sizeLabel: formatImageSize(volSize)
    },
    buildCache: {
      total: buildCache.length,
      sizeLabel: formatImageSize(bcSize),
      reclaimableLabel: formatImageSize(bcReclaimable)
    }
  };
}

const SYSTEM_NETWORKS = new Set(['bridge', 'host', 'none']);

export async function fetchDockerNetworks(hostRecord, timeoutMs = 5000) {
  const [networksRes, containersRes] = await Promise.all([
    dockerRequest(hostRecord, { method: 'GET', path: '/networks', timeoutMs }),
    dockerRequest(hostRecord, { method: 'GET', path: '/containers/json?all=1', timeoutMs }).catch(
      () => ({ body: '[]' })
    )
  ]);
  const raw = JSON.parse(networksRes.body || '[]');
  const rawContainers = JSON.parse(containersRes.body || '[]');

  // Docker Engine API >= 1.41 omits Containers in GET /networks; cross-reference from /containers/json
  const byNetId = new Map();
  const byNetName = new Map();
  for (const c of rawContainers) {
    const cid = String(c.Id || '').slice(0, 12);
    const cname = Array.isArray(c.Names) && c.Names[0] ? c.Names[0].replace(/^\//, '') : cid;
    const cstate = String(c.State || 'exited').toLowerCase();
    const nets = c.NetworkSettings?.Networks || {};
    for (const [netName, netInfo] of Object.entries(nets)) {
      const entry = {
        id: cid,
        name: cname,
        state: cstate,
        ipv4: String(netInfo?.IPAddress || '—') || '—',
        mac: String(netInfo?.MacAddress || '—') || '—'
      };
      if (netInfo?.NetworkID) {
        const list = byNetId.get(netInfo.NetworkID) || [];
        list.push(entry);
        byNetId.set(netInfo.NetworkID, list);
      }
      const nameList = byNetName.get(netName) || [];
      nameList.push(entry);
      byNetName.set(netName, nameList);
    }
  }

  return raw.map((net) => {
    const id = String(net.Id || '');
    const shortId = id.slice(0, 12);
    const name = String(net.Name || shortId);
    const ipamCfg = Array.isArray(net.IPAM?.Config) && net.IPAM.Config[0] ? net.IPAM.Config[0] : {};

    let containers = byNetId.get(id) || byNetName.get(name) || [];
    if (containers.length === 0 && net.Containers && typeof net.Containers === 'object') {
      containers = Object.entries(net.Containers).map(([cid, info]) => ({
        id: cid.slice(0, 12),
        name: String(info?.Name || cid.slice(0, 12)),
        state: 'running',
        ipv4: String(info?.IPv4Address || '').split('/')[0] || '—',
        mac: String(info?.MacAddress || '—')
      }));
    }

    return {
      id,
      shortId,
      name,
      driver: String(net.Driver || 'bridge'),
      scope: String(net.Scope || 'local'),
      subnet: String(ipamCfg.Subnet || '—'),
      gateway: String(ipamCfg.Gateway || '—'),
      internal: Boolean(net.Internal),
      attachable: Boolean(net.Attachable),
      created: net.Created || null,
      isSystem: SYSTEM_NETWORKS.has(name),
      containers,
      containersCount: containers.length,
      inUse: containers.length > 0
    };
  });
}

export async function inspectDockerNetwork(hostRecord, networkId, timeoutMs = 5000) {
  const [netRes, containersRes] = await Promise.all([
    dockerRequest(hostRecord, {
      method: 'GET',
      path: `/networks/${encodeURIComponent(networkId)}`,
      timeoutMs
    }),
    dockerRequest(hostRecord, {
      method: 'GET',
      path: '/containers/json?all=1',
      timeoutMs
    }).catch(() => ({ body: '[]' }))
  ]);
  const net = JSON.parse(netRes.body || '{}');
  const rawContainers = JSON.parse(containersRes.body || '[]');
  const fullNetId = String(net.Id || networkId);
  const netName = String(net.Name || '');

  const merged = new Map();
  const containersObj = net.Containers && typeof net.Containers === 'object' ? net.Containers : {};
  for (const [cid, info] of Object.entries(containersObj)) {
    const shortCid = cid.slice(0, 12);
    merged.set(shortCid, {
      id: shortCid,
      fullId: cid,
      name: String(info?.Name || shortCid),
      state: 'running',
      ipv4: String(info?.IPv4Address || '—'),
      ipv6: String(info?.IPv6Address || '—'),
      mac: String(info?.MacAddress || '—')
    });
  }

  for (const c of rawContainers) {
    const fullCid = String(c.Id || '');
    const shortCid = fullCid.slice(0, 12);
    const cname = Array.isArray(c.Names) && c.Names[0] ? c.Names[0].replace(/^\//, '') : shortCid;
    const cstate = String(c.State || 'exited').toLowerCase();
    const nets = c.NetworkSettings?.Networks || {};
    for (const [nName, nInfo] of Object.entries(nets)) {
      if (nInfo?.NetworkID === fullNetId || (netName && nName === netName)) {
        if (!merged.has(shortCid)) {
          merged.set(shortCid, {
            id: shortCid,
            fullId: fullCid,
            name: cname,
            state: cstate,
            ipv4: String(nInfo?.IPAddress || '—') || '—',
            ipv6: String(nInfo?.GlobalIPv6Address || '—') || '—',
            mac: String(nInfo?.MacAddress || '—') || '—'
          });
        } else {
          merged.get(shortCid).state = cstate;
        }
      }
    }
  }

  return {
    id: fullNetId,
    shortId: fullNetId.slice(0, 12),
    name: netName,
    driver: String(net.Driver || 'bridge'),
    scope: String(net.Scope || 'local'),
    internal: Boolean(net.Internal),
    attachable: Boolean(net.Attachable),
    ingress: Boolean(net.Ingress),
    enableIPv6: Boolean(net.EnableIPv6),
    created: net.Created || null,
    ipamDriver: String(net.IPAM?.Driver || 'default'),
    ipamConfig: Array.isArray(net.IPAM?.Config) ? net.IPAM.Config : [],
    options: net.Options || {},
    labels: net.Labels || {},
    containers: Array.from(merged.values())
  };
}

export async function createDockerNetwork(hostRecord, payload, timeoutMs = 8000) {
  const body = {
    Name: payload.name,
    Driver: payload.driver || 'bridge',
    Internal: Boolean(payload.internal),
    Attachable: payload.attachable !== false
  };
  if (payload.subnet && payload.subnet.trim()) {
    const cfg = { Subnet: payload.subnet.trim() };
    if (payload.gateway && payload.gateway.trim()) {
      cfg.Gateway = payload.gateway.trim();
    }
    body.IPAM = { Driver: 'default', Config: [cfg] };
  }

  const res = await dockerRequest(hostRecord, {
    method: 'POST',
    path: '/networks/create',
    body,
    timeoutMs
  });
  const parsed = JSON.parse(res.body || '{}');
  return { id: String(parsed.Id || ''), name: payload.name };
}

export async function removeDockerNetwork(hostRecord, networkId, timeoutMs = 8000) {
  await dockerRequest(hostRecord, {
    method: 'DELETE',
    path: `/networks/${encodeURIComponent(networkId)}`,
    timeoutMs
  });
  return { ok: true };
}

export async function pruneDockerNetworks(hostRecord, timeoutMs = 15000) {
  const { body } = await dockerRequest(hostRecord, {
    method: 'POST',
    path: '/networks/prune',
    timeoutMs
  });
  const parsed = JSON.parse(body || '{}');
  const deleted = Array.isArray(parsed.NetworksDeleted) ? parsed.NetworksDeleted.length : 0;
  return { deleted, networksDeleted: parsed.NetworksDeleted || [] };
}

export async function connectContainerToNetwork(hostRecord, networkId, containerId, timeoutMs = 8000) {
  await dockerRequest(hostRecord, {
    method: 'POST',
    path: `/networks/${encodeURIComponent(networkId)}/connect`,
    body: { Container: containerId },
    timeoutMs
  });
  return { ok: true };
}

export async function disconnectContainerFromNetwork(hostRecord, networkId, containerId, timeoutMs = 8000) {
  await dockerRequest(hostRecord, {
    method: 'POST',
    path: `/networks/${encodeURIComponent(networkId)}/disconnect`,
    body: { Container: containerId, Force: true },
    timeoutMs
  });
  return { ok: true };
}
