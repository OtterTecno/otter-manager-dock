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
    })
};
