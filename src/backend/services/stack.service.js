// ESM
import {
  dockerRequest,
  fetchDockerContainers,
  runDockerContainerAction
} from './docker-client.service.js';
import {
  parseComposeYaml,
  interpolateEnvVariables,
  interpolateVaultSecrets,
  orderServicesByDependsOn
} from './compose-parser.util.js';

function normalizeEnvList(env) {
  if (!env) return [];
  if (Array.isArray(env)) {
    return env.map((item) => String(item)).filter(Boolean);
  }
  if (typeof env === 'object') {
    return Object.entries(env).map(([k, v]) => `${k}=${v === null || v === undefined ? '' : v}`);
  }
  return [];
}

function normalizeLabels(labels) {
  const out = {};
  if (!labels) return out;
  if (Array.isArray(labels)) {
    for (const item of labels) {
      const idx = String(item).indexOf('=');
      if (idx > 0) {
        out[String(item).slice(0, idx)] = String(item).slice(idx + 1);
      }
    }
  } else if (typeof labels === 'object') {
    for (const [k, v] of Object.entries(labels)) {
      out[k] = String(v ?? '');
    }
  }
  return out;
}

function parsePortMapping(rawPort) {
  const str = String(rawPort || '').trim();
  if (!str) return null;
  let proto = 'tcp';
  let main = str;
  if (main.includes('/')) {
    const [left, right] = main.split('/');
    main = left;
    proto = right === 'udp' ? 'udp' : 'tcp';
  }
  const parts = main.split(':');
  let hostIp = '0.0.0.0';
  let hostPort = '';
  let containerPort = '';

  if (parts.length === 3) {
    [hostIp, hostPort, containerPort] = parts;
  } else if (parts.length === 2) {
    [hostPort, containerPort] = parts;
  } else if (parts.length === 1) {
    containerPort = parts[0];
  } else {
    return null;
  }

  if (!containerPort) return null;
  return {
    containerKey: `${containerPort}/${proto}`,
    hostIp: hostIp || '0.0.0.0',
    hostPort: hostPort || ''
  };
}

function normalizeCommand(cmd) {
  if (!cmd) return undefined;
  if (Array.isArray(cmd)) return cmd.map((c) => String(c));
  return ['/bin/sh', '-c', String(cmd)];
}

function normalizeRestartPolicy(restart) {
  const val = String(restart || 'unless-stopped').trim();
  if (val.startsWith('on-failure')) {
    const parts = val.split(':');
    return { Name: 'on-failure', MaximumRetryCount: Number(parts[1] || 5) };
  }
  if (val === 'always' || val === 'unless-stopped' || val === 'no') {
    return { Name: val };
  }
  return { Name: 'unless-stopped' };
}

export class StackService {
  constructor({ stackRepository, hostRepository, secretVaultService }) {
    this.stackRepository = stackRepository;
    this.hostRepository = hostRepository;
    this.secretVaultService = secretVaultService;
  }

  async #resolveHost(hostId) {
    const hosts = await this.hostRepository.findAll();
    const target = hostId
      ? hosts.find((h) => h.id === hostId)
      : hosts.find((h) => h.status === 'connected') || hosts[0];
    if (!target) {
      const err = new Error('No hay un Host Docker registrado.');
      err.statusCode = 400;
      throw err;
    }
    if (target.status !== 'connected') {
      const err = new Error(`El host "${target.name}" está desconectado.`);
      err.statusCode = 400;
      throw err;
    }
    return target;
  }

  async #ensureImage(host, imageName, logs) {
    const img = String(imageName || '').includes(':') ? imageName : `${imageName}:latest`;
    try {
      await dockerRequest(host, {
        method: 'GET',
        path: `/images/${encodeURIComponent(img)}/json`,
        timeoutMs: 4000
      });
      logs.push(`✓ Imagen local disponible: ${img}`);
      return;
    } catch {
      // Pull image from registry
    }

    logs.push(`↓ Descargando imagen ${img}...`);
    await dockerRequest(host, {
      method: 'POST',
      path: `/images/create?fromImage=${encodeURIComponent(img)}`,
      timeoutMs: 120000
    });
    logs.push(`✓ Imagen descargada: ${img}`);
  }

  async #ensureNetwork(host, networkName, driver = 'bridge', logs) {
    try {
      await dockerRequest(host, {
        method: 'GET',
        path: `/networks/${encodeURIComponent(networkName)}`,
        timeoutMs: 4000
      });
      return;
    } catch {
      // Create network
    }
    await dockerRequest(host, {
      method: 'POST',
      path: '/networks/create',
      body: {
        Name: networkName,
        Driver: driver || 'bridge',
        CheckDuplicate: true
      },
      timeoutMs: 5000
    });
    logs.push(`✓ Red creada: ${networkName}`);
  }

  async #ensureVolume(host, volumeName, logs) {
    try {
      await dockerRequest(host, {
        method: 'POST',
        path: '/volumes/create',
        body: { Name: volumeName },
        timeoutMs: 4000
      });
      logs.push(`✓ Volumen listo: ${volumeName}`);
    } catch {
      // Ignore if volume already exists
    }
  }

  async #listStackContainers(host, stackName) {
    const all = await fetchDockerContainers(host);
    return all.filter((c) => c.stack === stackName);
  }

  async listStacks() {
    const rows = this.stackRepository.findAll();
    const hosts = await this.hostRepository.findAll();
    const connectedHosts = hosts.filter((h) => h.status === 'connected');
    const containersByHost = new Map();

    for (const host of connectedHosts) {
      try {
        containersByHost.set(host.id, await fetchDockerContainers(host));
      } catch {
        containersByHost.set(host.id, []);
      }
    }

    const managedNames = new Set(rows.map((r) => r.name));

    const managedStacks = rows.map((row) => {
      const hostContainers = containersByHost.get(row.host_id) || [];
      const stackContainers = hostContainers
        .filter((c) => c.stack === row.name)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
      const runningCount = stackContainers.filter((c) => c.status === 'running').length;
      let serviceCount = 0;
      try {
        const parsed = parseComposeYaml(row.compose_yaml);
        serviceCount = Object.keys(parsed.services || {}).length;
      } catch {
        serviceCount = stackContainers.length;
      }

      let liveStatus = row.status;
      if (stackContainers.length > 0) {
        liveStatus =
          runningCount === stackContainers.length
            ? 'running'
            : runningCount > 0
              ? 'partial'
              : 'stopped';
      }

      let envVars = [];
      try {
        const parsedEnv = JSON.parse(row.env_json || '[]');
        envVars = Array.isArray(parsedEnv) ? parsedEnv : [];
      } catch {
        envVars = [];
      }

      const composeWorkingDir =
        stackContainers.find((c) => c.composeWorkingDir)?.composeWorkingDir || '';
      const composeConfigFiles =
        stackContainers.find((c) => c.composeConfigFiles)?.composeConfigFiles || '';

      return {
        id: row.id,
        name: row.name,
        source: 'otter',
        hostId: row.host_id,
        composeYaml: row.compose_yaml,
        composeWorkingDir,
        composeConfigFiles,
        envVars,
        description: row.description || '',
        status: liveStatus,
        serviceCount,
        containersTotal: stackContainers.length,
        containersRunning: runningCount,
        containers: stackContainers.map((c) => ({
          id: c.id,
          name: c.name,
          image: c.image,
          status: c.status,
          ports: c.ports
        })),
        lastDeployLog: row.last_deploy_log || '',
        createdBy: row.created_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      };
    });

    // Discover external Docker Compose stacks (deployed outside Otter Dock via com.docker.compose.project)
    const externalGroups = new Map();
    for (const host of connectedHosts) {
      const list = containersByHost.get(host.id) || [];
      for (const c of list) {
        const stackName = String(c.stack || '').trim();
        if (!stackName || managedNames.has(stackName)) continue;
        const key = `${host.id}::${stackName}`;
        if (!externalGroups.has(key)) {
          externalGroups.set(key, { hostId: host.id, name: stackName, containers: [] });
        }
        externalGroups.get(key).containers.push(c);
      }
    }

    const externalStacks = Array.from(externalGroups.values()).map((grp) => {
      const sorted = [...grp.containers].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      );
      const runningCount = sorted.filter((c) => c.status === 'running').length;
      const liveStatus =
        runningCount === sorted.length ? 'running' : runningCount > 0 ? 'partial' : 'stopped';
      const composeWorkingDir =
        sorted.find((c) => c.composeWorkingDir)?.composeWorkingDir || '';
      const composeConfigFiles =
        sorted.find((c) => c.composeConfigFiles)?.composeConfigFiles || '';
      return {
        id: `ext-${grp.name}`,
        name: grp.name,
        source: 'external',
        hostId: grp.hostId,
        composeYaml: '',
        composeWorkingDir,
        composeConfigFiles,
        envVars: [],
        description: '',
        status: liveStatus,
        serviceCount: sorted.length,
        containersTotal: sorted.length,
        containersRunning: runningCount,
        containers: sorted.map((c) => ({
          id: c.id,
          name: c.name,
          image: c.image,
          status: c.status,
          ports: c.ports
        })),
        lastDeployLog: '',
        createdBy: 'external',
        createdAt: null,
        updatedAt: null
      };
    });

    return [...managedStacks, ...externalStacks].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    );
  }

  async saveStack({ name, hostId, composeYaml, envVars = [], description = '', createdBy = 'admin' }) {
    const cleanName = String(name || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{1,48}$/.test(cleanName)) {
      const err = new Error('Nombre de stack inválido (usa minúsculas, números, - o _)');
      err.statusCode = 400;
      throw err;
    }

    // Validate YAML syntax before saving (with placeholders intact)
    parseComposeYaml(composeYaml);

    // Sanitize & persist envVars: secrets are encrypted into SecretVaultService; NEVER stored in plaintext in docker_stacks
    const normalizedEnv = [];
    const seenKeys = new Set();
    for (const item of Array.isArray(envVars) ? envVars : []) {
      const key = String(item?.key || '').trim();
      if (!key || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || seenKeys.has(key)) continue;
      seenKeys.add(key);

      if (item.isSecret) {
        let secretRef = String(item.secretRef || '').trim();
        const rawVal = typeof item.value === 'string' ? item.value : '';
        if (rawVal.length > 0 && this.secretVaultService) {
          // Encrypt secret value directly into the Vault under this stack's namespace
          const savedSec = this.secretVaultService.save({
            namespace: cleanName,
            key,
            value: rawVal,
            description: `Stack ${cleanName} (.env)`,
            createdBy
          });
          secretRef = `${savedSec.namespace}.${savedSec.key}`;
        }
        if (!secretRef) {
          secretRef = `${cleanName}.${key}`;
        }
        normalizedEnv.push({
          key,
          isSecret: true,
          secretRef,
          value: ''
        });
      } else {
        normalizedEnv.push({
          key,
          isSecret: false,
          secretRef: '',
          value: String(item?.value ?? '')
        });
      }
    }

    const host = await this.#resolveHost(hostId);
    const saved = this.stackRepository.upsert({
      name: cleanName,
      hostId: host.id,
      composeYaml,
      envJson: JSON.stringify(normalizedEnv),
      description: String(description || '').trim().slice(0, 240),
      createdBy
    });

    return {
      id: saved.id,
      name: saved.name,
      hostId: saved.host_id,
      composeYaml: saved.compose_yaml,
      envVars: normalizedEnv,
      description: saved.description,
      status: saved.status,
      updated: saved.updated
    };
  }

  async deployStack(id) {
    const stack = this.stackRepository.findById(id);
    if (!stack) {
      const err = new Error('Stack no encontrado');
      err.statusCode = 404;
      throw err;
    }

    const host = await this.#resolveHost(stack.host_id);
    const logs = [`[${new Date().toLocaleTimeString()}] Desplegando stack "${stack.name}"...`];

    try {
      // Build runtime .env map in memory (plain vars + decrypted Vault secrets; never stored/logged)
      let storedEnvVars = [];
      try {
        const parsedEnv = JSON.parse(stack.env_json || '[]');
        storedEnvVars = Array.isArray(parsedEnv) ? parsedEnv : [];
      } catch {
        storedEnvVars = [];
      }

      const resolvedEnvMap = {};
      const nsCache = new Map();
      const getNsMap = (ns) => {
        if (!nsCache.has(ns)) {
          nsCache.set(ns, this.secretVaultService ? this.secretVaultService.resolveNamespaceMap(ns) : {});
        }
        return nsCache.get(ns);
      };

      for (const entry of storedEnvVars) {
        if (!entry?.key) continue;
        if (entry.isSecret) {
          const ref = String(entry.secretRef || `${stack.name}.${entry.key}`);
          const parts = ref.split('.');
          const ns = parts.length >= 2 ? parts[0] : stack.name;
          const secKey = parts.length >= 2 ? parts.slice(1).join('.') : ref;
          const map = getNsMap(ns);
          if (!(secKey in map)) {
            throw new Error(`Secreto de .env no encontrado en el Vault: ${ns}/${secKey}`);
          }
          resolvedEnvMap[entry.key] = String(map[secKey]);
        } else {
          resolvedEnvMap[entry.key] = String(entry.value ?? '');
        }
      }

      // Resolve both ${VAR} (.env) and {{secret.namespace.KEY}} in memory ONLY
      const withEnvYaml = interpolateEnvVariables(stack.compose_yaml, resolvedEnvMap);
      const resolvedYaml = interpolateVaultSecrets(
        withEnvYaml,
        stack.name,
        this.secretVaultService
      );
      const compose = parseComposeYaml(resolvedYaml);
      const services = compose.services || {};
      const orderedNames = orderServicesByDependsOn(services);

      // 1. Networks
      const defaultNet = `${stack.name}_default`;
      const declaredNetworks = compose.networks && typeof compose.networks === 'object'
        ? compose.networks
        : {};
      const netNameMap = {};
      if (Object.keys(declaredNetworks).length === 0) {
        await this.#ensureNetwork(host, defaultNet, 'bridge', logs);
      } else {
        for (const [key, cfg] of Object.entries(declaredNetworks)) {
          const external = cfg && typeof cfg === 'object' && Boolean(cfg.external);
          const actualName =
            (cfg && typeof cfg === 'object' && cfg.name) ||
            (external ? key : `${stack.name}_${key}`);
          netNameMap[key] = actualName;
          if (!external) {
            await this.#ensureNetwork(
              host,
              actualName,
              (cfg && typeof cfg === 'object' && cfg.driver) || 'bridge',
              logs
            );
          }
        }
      }

      // 2. Named Volumes
      const declaredVolumes = compose.volumes && typeof compose.volumes === 'object'
        ? compose.volumes
        : {};
      const volNameMap = {};
      for (const [key, cfg] of Object.entries(declaredVolumes)) {
        const external = cfg && typeof cfg === 'object' && Boolean(cfg.external);
        const actualName =
          (cfg && typeof cfg === 'object' && cfg.name) ||
          (external ? key : `${stack.name}_${key}`);
        volNameMap[key] = actualName;
        if (!external) {
          await this.#ensureVolume(host, actualName, logs);
        }
      }

      // 3. Remove previous containers of this stack cleanly before redeploy
      const previousContainers = await this.#listStackContainers(host, stack.name);
      for (const prev of previousContainers) {
        try {
          if (prev.status === 'running') {
            await dockerRequest(host, {
              method: 'POST',
              path: `/containers/${encodeURIComponent(prev.id)}/stop?t=5`,
              timeoutMs: 10000
            });
          }
          await dockerRequest(host, {
            method: 'DELETE',
            path: `/containers/${encodeURIComponent(prev.id)}?force=1`,
            timeoutMs: 8000
          });
          logs.push(`↺ Contenedor anterior reemplazado: ${prev.name}`);
        } catch (err) {
          logs.push(`⚠ No se pudo remover ${prev.name}: ${err.message}`);
        }
      }

      // 4. Create & Start each service container in depends_on order
      for (const svcName of orderedNames) {
        const svc = services[svcName] || {};
        if (!svc.image) {
          throw new Error(`El servicio "${svcName}" requiere el campo "image:".`);
        }

        await this.#ensureImage(host, svc.image, logs);

        const containerName = svc.container_name
          ? String(svc.container_name).trim()
          : `${stack.name}-${svcName}`;

        const exposedPorts = {};
        const portBindings = {};
        const rawPorts = Array.isArray(svc.ports) ? svc.ports : [];
        for (const p of rawPorts) {
          const parsed = parsePortMapping(p);
          if (!parsed) continue;
          exposedPorts[parsed.containerKey] = {};
          if (parsed.hostPort) {
            if (!portBindings[parsed.containerKey]) portBindings[parsed.containerKey] = [];
            portBindings[parsed.containerKey].push({
              HostIp: parsed.hostIp,
              HostPort: parsed.hostPort
            });
          }
        }

        const binds = [];
        const rawVolumes = Array.isArray(svc.volumes) ? svc.volumes : [];
        for (const v of rawVolumes) {
          const str = String(v || '').trim();
          if (!str) continue;
          const parts = str.split(':');
          if (parts.length >= 2 && volNameMap[parts[0]]) {
            parts[0] = volNameMap[parts[0]];
            binds.push(parts.join(':'));
          } else {
            binds.push(str);
          }
        }

        // Determine networks for this service
        const svcNetworks = Array.isArray(svc.networks)
          ? svc.networks.map((n) => netNameMap[n] || n)
          : svc.networks && typeof svc.networks === 'object'
            ? Object.keys(svc.networks).map((n) => netNameMap[n] || n)
            : Object.keys(declaredNetworks).length === 0
              ? [defaultNet]
              : [Object.values(netNameMap)[0]];

        const primaryNet = svcNetworks[0] || defaultNet;
        const extraNets = svcNetworks.slice(1);

        const labels = {
          ...normalizeLabels(svc.labels),
          'com.docker.compose.project': stack.name,
          'com.docker.compose.service': svcName,
          'otter.stack.id': stack.id
        };

        const createBody = {
          Image: String(svc.image).includes(':') ? String(svc.image) : `${svc.image}:latest`,
          Env: normalizeEnvList(svc.environment),
          Labels: labels,
          ExposedPorts: Object.keys(exposedPorts).length > 0 ? exposedPorts : undefined,
          Cmd: normalizeCommand(svc.command),
          Entrypoint: svc.entrypoint
            ? Array.isArray(svc.entrypoint)
              ? svc.entrypoint.map(String)
              : [String(svc.entrypoint)]
            : undefined,
          WorkingDir: svc.working_dir ? String(svc.working_dir) : undefined,
          User: svc.user ? String(svc.user) : undefined,
          Hostname: svc.hostname ? String(svc.hostname) : undefined,
          HostConfig: {
            Binds: binds.length > 0 ? binds : undefined,
            PortBindings: Object.keys(portBindings).length > 0 ? portBindings : undefined,
            RestartPolicy: normalizeRestartPolicy(svc.restart),
            Privileged: Boolean(svc.privileged),
            NetworkMode: primaryNet
          },
          NetworkingConfig: {
            EndpointsConfig: {
              [primaryNet]: {
                Aliases: [svcName]
              }
            }
          }
        };

        const createdRes = await dockerRequest(host, {
          method: 'POST',
          path: `/containers/create?name=${encodeURIComponent(containerName)}`,
          body: createBody,
          timeoutMs: 15000
        });
        const created = JSON.parse(createdRes.body);

        for (const extraNet of extraNets) {
          await dockerRequest(host, {
            method: 'POST',
            path: `/networks/${encodeURIComponent(extraNet)}/connect`,
            body: {
              Container: created.Id,
              EndpointConfig: { Aliases: [svcName] }
            },
            timeoutMs: 5000
          });
        }

        await dockerRequest(host, {
          method: 'POST',
          path: `/containers/${encodeURIComponent(created.Id)}/start`,
          timeoutMs: 15000
        });
        logs.push(`✓ Servicio iniciado: ${svcName} (${containerName})`);
      }

      logs.push(`[${new Date().toLocaleTimeString()}] Stack "${stack.name}" desplegado correctamente (${orderedNames.length} servicio(s)).`);
      const logText = logs.join('\n');
      this.stackRepository.updateDeployState(stack.id, {
        status: 'running',
        lastDeployLog: logText
      });

      return { id: stack.id, name: stack.name, servicesCount: orderedNames.length, log: logText };
    } catch (err) {
      logs.push(`✕ Error: ${err.message}`);
      const logText = logs.join('\n');
      this.stackRepository.updateDeployState(stack.id, {
        status: 'error',
        lastDeployLog: logText
      });
      const wrapped = new Error(err.message);
      wrapped.statusCode = err.statusCode || 400;
      throw wrapped;
    }
  }

  async performStackAction(id, action) {
    if (String(id).startsWith('ext-')) {
      const stackName = String(id).slice(4);
      const host = await this.#resolveHost('');
      const containers = await this.#listStackContainers(host, stackName);
      if (containers.length === 0) {
        const err = new Error('Stack externo no encontrado');
        err.statusCode = 404;
        throw err;
      }
      for (const c of containers) {
        await runDockerContainerAction(host, c.id, action);
      }
      return { id, name: stackName, action, affected: containers.length };
    }

    const stack = this.stackRepository.findById(id);
    if (!stack) {
      const err = new Error('Stack no encontrado');
      err.statusCode = 404;
      throw err;
    }

    const host = await this.#resolveHost(stack.host_id);
    const containers = await this.#listStackContainers(host, stack.name);
    for (const c of containers) {
      await runDockerContainerAction(host, c.id, action);
    }

    const nextStatus = action === 'stop' ? 'stopped' : 'running';
    this.stackRepository.updateDeployState(stack.id, {
      status: nextStatus,
      lastDeployLog: stack.last_deploy_log || ''
    });

    return { id: stack.id, name: stack.name, action, affected: containers.length };
  }

  async deleteStack(id, { removeContainers = true } = {}) {
    const stack = this.stackRepository.findById(id);
    if (!stack) {
      const err = new Error('Stack no encontrado');
      err.statusCode = 404;
      throw err;
    }

    let removedContainers = 0;
    if (removeContainers) {
      try {
        const host = await this.#resolveHost(stack.host_id);
        const containers = await this.#listStackContainers(host, stack.name);
        for (const c of containers) {
          try {
            if (c.status === 'running') {
              await dockerRequest(host, {
                method: 'POST',
                path: `/containers/${encodeURIComponent(c.id)}/stop?t=5`,
                timeoutMs: 10000
              });
            }
            await dockerRequest(host, {
              method: 'DELETE',
              path: `/containers/${encodeURIComponent(c.id)}?force=1`,
              timeoutMs: 8000
            });
            removedContainers += 1;
          } catch {
            // continue removing remaining containers
          }
        }
      } catch {
        // Host may be disconnected; still remove stack definition
      }
    }

    this.stackRepository.deleteById(id);
    return { id: stack.id, name: stack.name, removedContainers };
  }
}
