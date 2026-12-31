let csrfTokenMemory = '';

export function setCsrfToken(token) {
  csrfTokenMemory = token || '';
}

export function clearCsrfToken() {
  csrfTokenMemory = '';
}

async function request(path, options = {}) {
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {})
  };

  if (options.method && options.method !== 'GET' && csrfTokenMemory) {
    headers['X-CSRF-Token'] = csrfTokenMemory;
  }

  const res = await fetch(path, {
    credentials: 'include',
    ...options,
    headers
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Error en la solicitud');
  }
  return data;
}

export const api = {
  me: () => request('/api/auth/me'),
  login: (email, password) =>
    request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  getContainers: (params = {}) => {
    const query = new URLSearchParams();
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.search) query.set('search', params.search);
    const qs = query.toString();
    return request(`/api/containers${qs ? `?${qs}` : ''}`);
  },
  getStats: () => request('/api/containers/stats'),
  createContainer: (payload) =>
    request('/api/containers', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  containerAction: (id, action) =>
    request(`/api/containers/${encodeURIComponent(id)}/action`, {
      method: 'POST',
      body: JSON.stringify({ action })
    }),
  deleteContainer: (id) =>
    request(`/api/containers/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),
  getUsers: () => request('/api/users'),
  createUser: (payload) =>
    request('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  deleteUser: (id) =>
    request(`/api/users/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),
  getGroups: () => request('/api/groups'),
  createGroup: (payload) =>
    request('/api/groups', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  updateGroup: (id, payload) =>
    request(`/api/groups/${encodeURIComponent(id)}`, {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  deleteGroup: (id) =>
    request(`/api/groups/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),
  getHosts: () => request('/api/hosts'),
  createHost: (payload) =>
    request('/api/hosts', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  testHost: (payload) =>
    request('/api/hosts/test', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  hostConnection: (id, action) =>
    request(`/api/hosts/${encodeURIComponent(id)}/connection`, {
      method: 'POST',
      body: JSON.stringify({ action })
    }),
  deleteHost: (id) =>
    request(`/api/hosts/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),
  getHostContainers: (hostId, params = {}) => {
    const query = new URLSearchParams();
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.search) query.set('search', params.search);
    const qs = query.toString();
    return request(`/api/hosts/${encodeURIComponent(hostId)}/containers${qs ? `?${qs}` : ''}`);
  },
  hostContainerAction: (hostId, containerId, action) =>
    request(
      `/api/hosts/${encodeURIComponent(hostId)}/containers/${encodeURIComponent(containerId)}/action`,
      {
        method: 'POST',
        body: JSON.stringify({ action })
      }
    ),
  deleteHostContainer: (hostId, containerId) =>
    request(
      `/api/hosts/${encodeURIComponent(hostId)}/containers/${encodeURIComponent(containerId)}`,
      {
        method: 'DELETE'
      }
    ),
  inspectHostContainer: (hostId, containerId) =>
    request(
      `/api/hosts/${encodeURIComponent(hostId)}/containers/${encodeURIComponent(containerId)}/inspect`
    ),
  getHostContainerLogs: (hostId, containerId, tail = 150, silent = false) =>
    request(
      `/api/hosts/${encodeURIComponent(hostId)}/containers/${encodeURIComponent(containerId)}/logs?tail=${tail}${silent ? '&silent=1' : ''}`
    ),
  getHostContainerStats: (hostId, containerId) =>
    request(
      `/api/hosts/${encodeURIComponent(hostId)}/containers/${encodeURIComponent(containerId)}/stats`
    ),
  getHostContainerProcesses: (hostId, containerId) =>
    request(
      `/api/hosts/${encodeURIComponent(hostId)}/containers/${encodeURIComponent(containerId)}/top`
    ),
  execHostContainer: (hostId, containerId, payload) =>
    request(
      `/api/hosts/${encodeURIComponent(hostId)}/containers/${encodeURIComponent(containerId)}/exec`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    ),
  recreateHostContainer: (hostId, containerId, payload) =>
    request(
      `/api/hosts/${encodeURIComponent(hostId)}/containers/${encodeURIComponent(containerId)}/recreate`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    ),
  getHostImages: (hostId, params = {}) => {
    const query = new URLSearchParams();
    if (params.search) query.set('search', params.search);
    const qs = query.toString();
    return request(`/api/hosts/${encodeURIComponent(hostId)}/images${qs ? `?${qs}` : ''}`);
  },
  deleteHostImage: (hostId, imageId, force = false) =>
    request(
      `/api/hosts/${encodeURIComponent(hostId)}/images/${encodeURIComponent(imageId)}${force ? '?force=1' : ''}`,
      { method: 'DELETE' }
    ),
  pruneHostImages: (hostId) =>
    request(`/api/hosts/${encodeURIComponent(hostId)}/images/prune`, {
      method: 'POST'
    }),
  inspectHostImage: (hostId, imageId) =>
    request(
      `/api/hosts/${encodeURIComponent(hostId)}/images/${encodeURIComponent(imageId)}/inspect`
    ),
  getHostSystemDf: (hostId) =>
    request(`/api/hosts/${encodeURIComponent(hostId)}/system/df`),
  getHostNetworks: (hostId, params = {}) => {
    const query = new URLSearchParams();
    if (params.search) query.set('search', params.search);
    const qs = query.toString();
    return request(`/api/hosts/${encodeURIComponent(hostId)}/networks${qs ? `?${qs}` : ''}`);
  },
  inspectHostNetwork: (hostId, networkId) =>
    request(
      `/api/hosts/${encodeURIComponent(hostId)}/networks/${encodeURIComponent(networkId)}/inspect`
    ),
  createHostNetwork: (hostId, payload) =>
    request(`/api/hosts/${encodeURIComponent(hostId)}/networks`, {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  deleteHostNetwork: (hostId, networkId) =>
    request(`/api/hosts/${encodeURIComponent(hostId)}/networks/${encodeURIComponent(networkId)}`, {
      method: 'DELETE'
    }),
  pruneHostNetworks: (hostId) =>
    request(`/api/hosts/${encodeURIComponent(hostId)}/networks/prune`, {
      method: 'POST'
    }),
  connectHostNetworkContainer: (hostId, networkId, containerId) =>
    request(
      `/api/hosts/${encodeURIComponent(hostId)}/networks/${encodeURIComponent(networkId)}/connect`,
      {
        method: 'POST',
        body: JSON.stringify({ containerId })
      }
    ),
  disconnectHostNetworkContainer: (hostId, networkId, containerId) =>
    request(
      `/api/hosts/${encodeURIComponent(hostId)}/networks/${encodeURIComponent(networkId)}/disconnect`,
      {
        method: 'POST',
        body: JSON.stringify({ containerId })
      }
    ),
  getJobs: () => request('/api/jobs'),
  updateJob: (id, payload) =>
    request(`/api/jobs/${encodeURIComponent(id)}`, {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  runJobNow: (id) =>
    request(`/api/jobs/${encodeURIComponent(id)}/run`, {
      method: 'POST'
    }),
  getHealthLogs: (params = {}) => {
    const query = new URLSearchParams();
    if (params.hostId) query.set('hostId', params.hostId);
    if (params.limit) query.set('limit', String(params.limit));
    const qs = query.toString();
    return request(`/api/logs/health${qs ? `?${qs}` : ''}`);
  },
  getLogFiles: () => request('/api/logs/files'),
  getLogFileEntries: (fileName, limit = 200) =>
    request(`/api/logs/files/${encodeURIComponent(fileName)}?limit=${limit}`),
  updateLogSettings: (retentionDays) =>
    request('/api/logs/settings', {
      method: 'POST',
      body: JSON.stringify({ retentionDays })
    }),
  getStatsTolerance: () => request('/api/logs/stats-tolerance'),
  updateStatsTolerance: (payload) =>
    request('/api/logs/stats-tolerance', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  getLogChannels: () => request('/api/logs/channels'),
  updateLogChannels: (payload) =>
    request('/api/logs/channels', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  getNativeLogCursors: () => request('/api/logs/native-cursors'),
  resetNativeLogCursors: (fromDate = '') =>
    request('/api/logs/native-cursors/reset', {
      method: 'POST',
      body: JSON.stringify({ fromDate })
    }),
  updateNativeLogRetention: (mode) =>
    request('/api/logs/native-retention', {
      method: 'POST',
      body: JSON.stringify({ mode })
    }),
  getRemoteHosts: () => request('/api/remote-hosts'),
  createRemoteHost: (payload) =>
    request('/api/remote-hosts', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  testRemoteHost: (id) =>
    request(`/api/remote-hosts/${encodeURIComponent(id)}/test`, {
      method: 'POST'
    }),
  deleteRemoteHost: (id) =>
    request(`/api/remote-hosts/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),
  getRemoteHostContainers: (id) =>
    request(`/api/remote-hosts/${encodeURIComponent(id)}/containers`),
  remoteHostContainerAction: (id, containerId, action) =>
    request(
      `/api/remote-hosts/${encodeURIComponent(id)}/containers/${encodeURIComponent(containerId)}/action`,
      {
        method: 'POST',
        body: JSON.stringify({ action })
      }
    ),
  getRemoteHostImages: (id) =>
    request(`/api/remote-hosts/${encodeURIComponent(id)}/images`),
  getRemoteHostNetworks: (id) =>
    request(`/api/remote-hosts/${encodeURIComponent(id)}/networks`),
  getNodeModeConfig: () => request('/api/agent/config'),
  updateNodeModeConfig: (payload) =>
    request('/api/agent/config', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  getBackups: () => request('/api/backups'),
  createBackup: (label = '') =>
    request('/api/backups', {
      method: 'POST',
      body: JSON.stringify({ label })
    }),
  restoreBackup: (fileName) =>
    request(`/api/backups/${encodeURIComponent(fileName)}/restore`, {
      method: 'POST'
    }),
  deleteBackup: (fileName) =>
    request(`/api/backups/${encodeURIComponent(fileName)}`, {
      method: 'DELETE'
    }),
  importBackup: (snapshot) =>
    request('/api/backups/import', {
      method: 'POST',
      body: JSON.stringify(snapshot)
    }),
  getSecrets: (params = {}) => {
    const query = new URLSearchParams();
    if (params.search) query.set('search', params.search);
    if (params.namespace && params.namespace !== 'all') query.set('namespace', params.namespace);
    const qs = query.toString();
    return request(`/api/secrets${qs ? `?${qs}` : ''}`);
  },
  saveSecret: (payload) =>
    request('/api/secrets', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  updateSecret: (id, payload) =>
    request(`/api/secrets/${encodeURIComponent(id)}`, {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  revealSecret: (id) =>
    request(`/api/secrets/${encodeURIComponent(id)}/reveal`, {
      method: 'POST'
    }),
  getSecretVersions: (id) =>
    request(`/api/secrets/${encodeURIComponent(id)}/versions`),
  revealSecretVersion: (id, version) =>
    request(`/api/secrets/${encodeURIComponent(id)}/versions/${encodeURIComponent(version)}/reveal`, {
      method: 'POST'
    }),
  deleteSecret: (id) =>
    request(`/api/secrets/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),
  getStacks: () => request('/api/stacks'),
  saveStack: (payload) =>
    request('/api/stacks', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  deployStack: (id) =>
    request(`/api/stacks/${encodeURIComponent(id)}/deploy`, {
      method: 'POST'
    }),
  stackAction: (id, action) =>
    request(`/api/stacks/${encodeURIComponent(id)}/action`, {
      method: 'POST',
      body: JSON.stringify({ action })
    }),
  deleteStack: (id, removeContainers = true) =>
    request(
      `/api/stacks/${encodeURIComponent(id)}?removeContainers=${removeContainers ? 1 : 0}`,
      { method: 'DELETE' }
    )
};
