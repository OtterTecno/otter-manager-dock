import React, { useEffect, useState, useCallback } from 'react';
import { api, clearCsrfToken } from '../api.js';
import { useI18n, LanguageSwitcher } from '../i18n/I18nContext.jsx';
import { ThemeToggle } from '../theme/ThemeContext.jsx';
import { ContainerInspector } from './ContainerInspector.jsx';
import { TerminalDrawer } from './TerminalDrawer.jsx';
import {
  ServerIcon,
  CubeIcon,
  UsersIcon,
  PlusIcon,
  TrashIcon,
  PlayIcon,
  StopIcon,
  LinkIcon,
  UnlinkIcon,
  SearchIcon,
  LogoutIcon,
  MenuIcon,
  CloseIcon,
  HelpCircleIcon,
  SettingsIcon,
  RefreshIcon,
  FileTextIcon,
  EyeIcon,
  WrenchIcon,
  TerminalIcon,
  EditIcon
} from './Icons.jsx';

function FieldLabel({ label, required = false, help }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="mb-1.5">
      <div className="flex items-center gap-1.5">
        <label className="text-sm font-bold text-slate-700 dark:text-slate-200">
          {label}
          {required && <span className="text-red-500 ml-0.5">*</span>}
        </label>
        {help && (
          <button
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            aria-expanded={open}
            aria-label={label}
            title={help}
            className={`inline-flex items-center justify-center rounded-full transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-yellow-400 ${open
              ? 'text-yellow-600 dark:text-yellow-400'
              : 'text-slate-400 hover:text-yellow-600 dark:text-slate-400 dark:hover:text-yellow-400'
              }`}
          >
            <HelpCircleIcon className="w-4 h-4" />
          </button>
        )}
      </div>
      {help && open && (
        <p className="mt-1.5 rounded-lg bg-yellow-50 dark:bg-slate-800 border border-yellow-200 dark:border-slate-700 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          {help}
        </p>
      )}
    </div>
  );
}

export function AdminDashboard({ user }) {
  const { t } = useI18n();
  const isAdmin = user?.role === 'admin';
  const isAuditor = user?.role === 'auditor';
  const canOperate = isAdmin || user?.role === 'operator';
  const [activeTab, setActiveTab] = useState(user?.role === 'operator' ? 'containers' : 'hosts');
  const [hosts, setHosts] = useState([]);
  const [selectedHostId, setSelectedHostId] = useState('');
  const [wsConnected, setWsConnected] = useState(false);
  const [jobs, setJobs] = useState([]);
  const [jobIntervals, setJobIntervals] = useState({});
  const [runningJobId, setRunningJobId] = useState('');
  const [logFiles, setLogFiles] = useState([]);
  const [logRetentionDays, setLogRetentionDays] = useState('7');
  const [expandedLogFile, setExpandedLogFile] = useState({
    fileName: '',
    entries: [],
    loading: false
  });
  const [logViewerModal, setLogViewerModal] = useState({
    title: '',
    subtitle: '',
    entries: [],
    loading: false
  });
  const [containers, setContainers] = useState([]);
  const [users, setUsers] = useState([]);
  const [groups, setGroups] = useState([]);
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [newGroupForm, setNewGroupForm] = useState({
    name: '',
    description: '',
    userIds: [],
    containerNames: []
  });
  const [stats, setStats] = useState({ total: 0, running: 0, stopped: 0, nodeVersion: '' });
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [showCreateHostModal, setShowCreateHostModal] = useState(false);
  const [deleteHostTarget, setDeleteHostTarget] = useState(null);
  const [newHostForm, setNewHostForm] = useState({
    name: '',
    host: '/var/run/docker.sock',
    protocol: 'unix',
    port: '',
    environment: 'local'
  });

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [inspectedContainer, setInspectedContainer] = useState({
    id: '',
    tab: 'logs',
    details: null,
    loading: false
  });
  const [openToolsRowId, setOpenToolsRowId] = useState('');
  const [connectShell, setConnectShell] = useState('sh');
  const [connectUser, setConnectUser] = useState('root');
  const [terminalSession, setTerminalSession] = useState(null);
  const [newForm, setNewForm] = useState({
    name: '',
    image: 'node:24-alpine',
    ports: '8080:8080',
    environment: 'local',
    status: 'running'
  });

  const [showCreateUserModal, setShowCreateUserModal] = useState(false);
  const [deleteUserTarget, setDeleteUserTarget] = useState(null);
  const [newUserForm, setNewUserForm] = useState({
    name: '',
    email: '',
    role: 'operator',
    password: ''
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [hostsRes, usersRes, groupsRes, jobsRes, logFilesRes] = await Promise.all([
        api.getHosts(),
        isAdmin ? api.getUsers() : Promise.resolve({ data: [] }),
        isAdmin ? api.getGroups() : Promise.resolve({ data: [] }),
        isAdmin ? api.getJobs() : Promise.resolve({ data: [] }),
        isAdmin || isAuditor ? api.getLogFiles() : Promise.resolve({ data: [] })
      ]);
      const fetchedHosts = hostsRes.data || [];
      setHosts(fetchedHosts);
      setUsers(usersRes.data || []);
      setGroups(groupsRes.data || []);
      setLogFiles(logFilesRes.data || []);
      if (logFilesRes.retentionDays !== undefined) {
        setLogRetentionDays(String(logFilesRes.retentionDays));
      }

      const activeHostId =
        selectedHostId && fetchedHosts.some((h) => h.id === selectedHostId)
          ? selectedHostId
          : fetchedHosts.find((h) => h.status === 'connected')?.id || fetchedHosts[0]?.id || '';

      if (activeHostId !== selectedHostId) {
        setSelectedHostId(activeHostId);
      }

      const activeHost = fetchedHosts.find((h) => h.id === activeHostId);
      if (activeHost && activeHost.status === 'connected') {
        try {
          const cRes = await api.getHostContainers(activeHost.id, { status: statusFilter, search });
          setContainers(cRes.data || []);
          setStats((prev) => ({ ...prev, ...(cRes.stats || { total: 0, running: 0, stopped: 0 }) }));
        } catch {
          setContainers([]);
          setStats((prev) => ({ ...prev, total: 0, running: 0, stopped: 0 }));
        }
      } else {
        setContainers([]);
        setStats((prev) => ({ ...prev, total: 0, running: 0, stopped: 0 }));
      }
      const fetchedJobs = jobsRes.data || [];
      setJobs(fetchedJobs);
      setJobIntervals((prev) => {
        const next = { ...prev };
        for (const job of fetchedJobs) {
          if (next[job.id] === undefined) {
            next[job.id] = String(job.intervalSeconds);
          }
        }
        return next;
      });
    } catch (err) {
      setError(err.message || 'Error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, selectedHostId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    let ws;
    let reconnectTimer;
    let disposed = false;

    function connectWs() {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${window.location.host}/api/ws/hosts`);

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        setWsConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'hosts:update') {
            if (Array.isArray(msg.hosts)) setHosts(msg.hosts);
            if (Array.isArray(msg.jobs)) setJobs(msg.jobs);
          }
        } catch {
          // Ignore malformed WS frames
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setWsConnected(false);
        reconnectTimer = window.setTimeout(connectWs, 3000);
      };

      ws.onerror = () => {
        ws?.close();
      };
    }

    connectWs();

    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
    };
  }, []);

  async function handleCreateHost(e) {
    e.preventDefault();
    try {
      const parsedPort =
        newHostForm.protocol === 'unix' || !newHostForm.port
          ? null
          : Number(newHostForm.port);
      await api.createHost({
        name: newHostForm.name,
        host: newHostForm.host,
        protocol: newHostForm.protocol,
        port: parsedPort,
        environment: newHostForm.environment
      });
      setShowCreateHostModal(false);
      setNewHostForm({
        name: '',
        host: '/var/run/docker.sock',
        protocol: 'unix',
        port: '',
        environment: 'local'
      });
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleHostConnection(id, action) {
    try {
      await api.hostConnection(id, action);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleConfirmDeleteHost() {
    if (!deleteHostTarget) return;
    try {
      await api.deleteHost(deleteHostTarget.id);
      setDeleteHostTarget(null);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAction(id, action) {
    if (!selectedHostId) return;
    try {
      await api.hostContainerAction(selectedHostId, id, action);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    try {
      await api.createContainer(newForm);
      setShowCreateModal(false);
      setNewForm({
        name: '',
        image: 'node:24-alpine',
        ports: '8080:8080',
        environment: 'local',
        status: 'running'
      });
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || !selectedHostId) return;
    try {
      await api.deleteHostContainer(selectedHostId, deleteTarget.id);
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleToggleInspectContainer(container, targetTab = 'logs') {
    if (!selectedHostId) return;
    setOpenToolsRowId('');
    if (inspectedContainer.id === container.id && inspectedContainer.tab === targetTab) {
      setInspectedContainer({ id: '', tab: 'logs', details: null, loading: false });
      return;
    }
    if (inspectedContainer.id === container.id && inspectedContainer.details) {
      setInspectedContainer((prev) => ({ ...prev, tab: targetTab }));
      return;
    }
    setInspectedContainer({ id: container.id, tab: targetTab, details: null, loading: true });
    try {
      const res = await api.inspectHostContainer(selectedHostId, container.id);
      setInspectedContainer({
        id: container.id,
        tab: targetTab,
        details: res.data,
        loading: false
      });
    } catch (err) {
      setInspectedContainer({ id: '', tab: 'logs', details: null, loading: false });
      setError(err.message);
    }
  }

  async function handleCreateUser(e) {
    e.preventDefault();
    try {
      await api.createUser(newUserForm);
      setShowCreateUserModal(false);
      setNewUserForm({ name: '', email: '', role: 'operator', password: '' });
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleConfirmDeleteUser() {
    if (!deleteUserTarget) return;
    try {
      await api.deleteUser(deleteUserTarget.id);
      setDeleteUserTarget(null);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleCreateGroup(e) {
    e.preventDefault();
    try {
      await api.createGroup(newGroupForm);
      setShowCreateGroupModal(false);
      setNewGroupForm({ name: '', description: '', userIds: [], containerNames: [] });
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteGroup(groupId) {
    try {
      await api.deleteGroup(groupId);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleToggleJob(job) {
    try {
      await api.updateJob(job.id, { enabled: !job.enabled });
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSaveJobInterval(jobId) {
    try {
      const seconds = Number(jobIntervals[jobId]);
      if (!Number.isInteger(seconds) || seconds < 5) {
        setError('El intervalo debe ser un número entero mayor o igual a 5 segundos.');
        return;
      }
      await api.updateJob(jobId, { intervalSeconds: seconds });
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRunJobNow(jobId) {
    setRunningJobId(jobId);
    try {
      await api.runJobNow(jobId);
      await loadData();
    } catch (err) {
      setError(err.message);
    } finally {
      setRunningJobId('');
    }
  }

  async function handleSaveRetentionDays() {
    try {
      const days = Number(logRetentionDays);
      if (!Number.isInteger(days) || days < 1 || days > 365) {
        setError('Los días de retención deben ser un entero entre 1 y 365.');
        return;
      }
      await api.updateLogSettings(days);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleOpenHostLogs(host) {
    setLogViewerModal({
      title: `${t('settings.viewHostLogs')} — ${host.name}`,
      subtitle: `${host.protocol}://${host.host}`,
      entries: [],
      loading: true
    });
    try {
      const res = await api.getHealthLogs({ hostId: host.id, limit: 100 });
      setLogViewerModal((prev) => ({ ...prev, entries: res.data || [], loading: false }));
    } catch (err) {
      setLogViewerModal({ title: '', subtitle: '', entries: [], loading: false });
      setError(err.message);
    }
  }

  async function handleToggleLogFile(file) {
    if (expandedLogFile.fileName === file.fileName) {
      setExpandedLogFile({ fileName: '', entries: [], loading: false });
      return;
    }
    setExpandedLogFile({ fileName: file.fileName, entries: [], loading: true });
    try {
      const res = await api.getLogFileEntries(file.fileName, 200);
      setExpandedLogFile({
        fileName: file.fileName,
        entries: res.data || [],
        loading: false
      });
    } catch (err) {
      setExpandedLogFile({ fileName: '', entries: [], loading: false });
      setError(err.message);
    }
  }

  async function handleLogout() {
    try {
      await api.logout();
    } finally {
      clearCsrfToken();
      window.location.href = '/';
    }
  }

  const connectedHostsCount = hosts.filter((h) => h.status === 'connected').length;

  const inputClass =
    'w-full rounded-xl border border-yellow-300 dark:border-slate-700 bg-yellow-50/20 dark:bg-slate-800 px-4 py-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-yellow-400 focus:bg-white dark:focus:bg-slate-800 transition';

  const selectClass =
    'w-full rounded-xl border border-yellow-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-yellow-400 transition';

  const sidebarContent = (
    <div className="flex flex-col justify-between h-full">
      <div>
        <div className="p-5 sm:p-6 border-b border-yellow-200 dark:border-slate-800 bg-yellow-400 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-white text-yellow-600 font-black flex items-center justify-center shadow-sm">
              <ServerIcon className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-slate-900 leading-tight">{t('appShortName')}</h1>
              <span className="text-xs font-semibold text-slate-800/80">{t('adminPanel')}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="md:hidden w-8 h-8 rounded-lg bg-white/80 text-slate-900 flex items-center justify-center cursor-pointer"
            aria-label={t('nav.closeMenu')}
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        </div>

        <nav className="p-4 space-y-1.5">
          <button
            type="button"
            onClick={() => {
              setActiveTab('hosts');
              setMobileMenuOpen(false);
            }}
            className={`w-full px-3.5 py-2.5 rounded-xl font-semibold text-sm flex items-center justify-between transition cursor-pointer ${activeTab === 'hosts'
              ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
              : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
              }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <ServerIcon className="w-4 h-4" />
              {t('nav.hosts')}
            </span>
            <span className="bg-yellow-400 text-slate-900 text-xs font-bold px-2 py-0.5 rounded-full">
              {hosts.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('containers');
              setMobileMenuOpen(false);
            }}
            className={`w-full px-3.5 py-2.5 rounded-xl font-semibold text-sm flex items-center justify-between transition cursor-pointer ${activeTab === 'containers'
              ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
              : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
              }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <CubeIcon className="w-4 h-4" />
              {t('nav.containers')}
            </span>
            <span className="bg-yellow-400 text-slate-900 text-xs font-bold px-2 py-0.5 rounded-full">
              {stats.total}
            </span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('users');
                setMobileMenuOpen(false);
              }}
              className={`w-full px-3.5 py-2.5 rounded-xl font-semibold text-sm flex items-center justify-between transition cursor-pointer ${activeTab === 'users'
                ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
                }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <UsersIcon className="w-4 h-4" />
                {t('nav.users')}
              </span>
              <span className="bg-yellow-400 text-slate-900 text-xs font-bold px-2 py-0.5 rounded-full">
                {users.length}
              </span>
            </button>
          )}

          {(isAdmin || isAuditor) && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('tools');
                setMobileMenuOpen(false);
              }}
              className={`w-full px-3.5 py-2.5 rounded-xl font-semibold text-sm flex items-center justify-between transition cursor-pointer ${activeTab === 'tools'
                ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
                }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <WrenchIcon className="w-4 h-4" />
                {t('nav.tools')}
              </span>
              <span className="bg-yellow-400 text-slate-900 text-xs font-bold px-2 py-0.5 rounded-full">
                {logFiles.length}
              </span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('settings');
                setMobileMenuOpen(false);
              }}
              className={`w-full px-3.5 py-2.5 rounded-xl font-semibold text-sm flex items-center justify-between transition cursor-pointer ${activeTab === 'settings'
                ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
                }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <SettingsIcon className="w-4 h-4" />
                {t('nav.settings')}
              </span>
              <span className="bg-yellow-400 text-slate-900 text-xs font-bold px-2 py-0.5 rounded-full">
                {jobs.filter((j) => j.enabled).length}
              </span>
            </button>
          )}

          <div className="pt-3 mt-3 border-t border-yellow-100 dark:border-slate-800 space-y-1">
            <div className="px-3.5 py-1.5 text-slate-500 dark:text-slate-400 text-xs">
              Fastify v5 · ESM
            </div>
            <div className="px-3.5 py-1.5 text-slate-500 dark:text-slate-400 text-xs">
              Node {stats.nodeVersion || '24 LTS'} · SQLite
            </div>
          </div>
        </nav>
      </div>

      <div className="p-4 border-t border-yellow-200 dark:border-slate-800 bg-yellow-50/60 dark:bg-slate-900/80">
        <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
          {user?.name}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
          {t('common.role')}: {user?.role}
        </p>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full rounded-lg bg-white dark:bg-slate-800 hover:bg-yellow-100 dark:hover:bg-slate-700 border border-yellow-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-semibold text-xs py-2.5 inline-flex items-center justify-center gap-2 transition cursor-pointer"
        >
          <LogoutIcon className="w-3.5 h-3.5" />
          {t('common.logout')}
        </button>
      </div>
    </div>
  );

  const headerTitle =
    activeTab === 'hosts'
      ? t('hosts.title')
      : activeTab === 'containers'
        ? t('containers.title')
        : activeTab === 'users'
          ? t('users.title')
          : activeTab === 'tools'
            ? t('tools.title')
            : t('settings.title');

  const headerSubtitle =
    activeTab === 'hosts'
      ? t('hosts.subtitle')
      : activeTab === 'containers'
        ? t('containers.subtitle')
        : activeTab === 'users'
          ? t('users.subtitle')
          : activeTab === 'tools'
            ? t('tools.subtitle')
            : t('settings.subtitle');

  return (
    <div className="min-h-screen flex bg-yellow-50/40 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {/* Desktop Sidebar */}
      <aside className="w-64 shrink-0 bg-white dark:bg-slate-900 border-r border-yellow-200 dark:border-slate-800 hidden md:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[80vw] bg-white dark:bg-slate-900 shadow-2xl z-50 h-full">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0">
        <header className="bg-white dark:bg-slate-900 border-b border-yellow-200 dark:border-slate-800 px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden shrink-0 w-10 h-10 rounded-xl bg-yellow-100 dark:bg-slate-800 hover:bg-yellow-200 dark:hover:bg-slate-700 text-slate-900 dark:text-yellow-400 flex items-center justify-center cursor-pointer"
              aria-label={t('nav.openMenu')}
            >
              <MenuIcon className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2 className="text-base sm:text-xl font-bold text-slate-900 dark:text-white truncate">
                {headerTitle}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 hidden sm:block">
                {headerSubtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              title={wsConnected ? 'WebSocket Live' : 'WebSocket Offline'}
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${wsConnected
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${wsConnected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                  }`}
              />
              WS
            </span>
            <ThemeToggle />
            <LanguageSwitcher />
            {activeTab === 'hosts' && isAdmin ? (
              <button
                type="button"
                onClick={() => setShowCreateHostModal(true)}
                className="rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 font-bold text-xs sm:text-sm px-3.5 sm:px-4 py-2.5 shadow-sm inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <PlusIcon className="w-4 h-4" />
                <span>{t('hosts.addShort').replace('+ ', '')}</span>
                <span className="hidden sm:inline">{t('hosts.addLong')}</span>
              </button>
            ) : activeTab === 'containers' && isAdmin ? (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 font-bold text-xs sm:text-sm px-3.5 sm:px-4 py-2.5 shadow-sm inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <PlusIcon className="w-4 h-4" />
                <span>{t('containers.newShort').replace('+ ', '')}</span>
                <span className="hidden sm:inline">{t('containers.newLong')}</span>
              </button>
            ) : activeTab === 'users' && isAdmin ? (
              <button
                type="button"
                onClick={() => setShowCreateUserModal(true)}
                className="rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 font-bold text-xs sm:text-sm px-3.5 sm:px-4 py-2.5 shadow-sm inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <PlusIcon className="w-4 h-4" />
                <span>{t('users.newShort').replace('+ ', '')}</span>
                <span className="hidden sm:inline">{t('users.newLong')}</span>
              </button>
            ) : null}
          </div>
        </header>

        <div className="p-4 sm:p-5 space-y-4 sm:space-y-5 w-full">
          {error && (
            <div className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 px-4 py-3 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
              <span className="break-words">{error}</span>
              <button
                type="button"
                onClick={() => setError('')}
                className="shrink-0 text-xs font-bold underline cursor-pointer"
              >
                {t('common.close')}
              </button>
            </div>
          )}

          {activeTab === 'hosts' ? (
            <>
              <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      {t('hosts.totalMachines')}
                    </p>
                    <p className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mt-1">
                      {hosts.length}
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-yellow-100 dark:bg-slate-800 text-yellow-700 dark:text-yellow-400 flex items-center justify-center">
                    <ServerIcon className="w-5 h-5" />
                  </div>
                </div>
                <div className="bg-yellow-400 rounded-2xl border border-yellow-300 p-4 sm:p-5 shadow-xs flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-800">
                      {t('hosts.connected')}
                    </p>
                    <p className="text-2xl sm:text-3xl font-black text-slate-900 mt-1">
                      {connectedHostsCount}
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-white/80 text-slate-900 flex items-center justify-center">
                    <LinkIcon className="w-5 h-5" />
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      {t('hosts.disconnected')}
                    </p>
                    <p className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mt-1">
                      {hosts.length - connectedHostsCount}
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center">
                    <UnlinkIcon className="w-5 h-5" />
                  </div>
                </div>
              </section>

              {!loading && hosts.length === 0 ? (
                <section className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-yellow-300 dark:border-slate-700 p-8 sm:p-12 text-center space-y-4">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-yellow-100 dark:bg-slate-800 text-yellow-700 dark:text-yellow-400 flex items-center justify-center">
                    <ServerIcon className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                      {t('hosts.emptyTitle')}
                    </h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                      {t('hosts.emptyDesc')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCreateHostModal(true)}
                    className="rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 font-bold text-sm px-5 py-2.5 shadow-sm inline-flex items-center gap-2 transition cursor-pointer"
                  >
                    <PlusIcon className="w-4 h-4" />
                    {t('hosts.addFirst').replace('+ ', '')}
                  </button>
                </section>
              ) : (
                <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
                  {hosts.map((h) => (
                    <div
                      key={h.id}
                      className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 shadow-xs hover:shadow-md hover:border-yellow-400 dark:hover:border-yellow-500/50 transition flex flex-col justify-between overflow-hidden"
                    >
                      {/* Card Top */}
                      <div className="p-5 space-y-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center ${h.status === 'connected'
                                ? 'bg-yellow-400 text-slate-900'
                                : 'bg-yellow-100 dark:bg-slate-800 text-yellow-700 dark:text-yellow-400'
                                }`}
                            >
                              <ServerIcon className="w-5 h-5" />
                            </div>
                            <div className="min-w-0">
                              <h3 className="font-bold text-slate-900 dark:text-white truncate">
                                {h.name}
                              </h3>
                              <p className="text-xs capitalize text-slate-500 dark:text-slate-400">
                                {h.environment}
                                {h.metrics?.dockerVersion
                                  ? ` · Docker ${h.metrics.dockerVersion}`
                                  : ''}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${h.status === 'connected'
                              ? 'bg-yellow-400 text-slate-900'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${h.status === 'connected' ? 'bg-slate-900' : 'bg-slate-400'
                                }`}
                            />
                            {h.status === 'connected'
                              ? t('hosts.statusConnected')
                              : t('hosts.statusDisconnected')}
                          </span>
                        </div>

                        {/* Host Endpoint */}
                        <div className="rounded-xl bg-yellow-50/70 dark:bg-slate-800/80 border border-yellow-100 dark:border-slate-700/70 px-3 py-2">
                          <p className="font-mono text-xs text-slate-700 dark:text-slate-300 truncate">
                            {h.protocol}://{h.host}
                            {h.port ? `:${h.port}` : ''}
                          </p>
                          {h.metrics?.os && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {h.metrics.os}
                            </p>
                          )}
                        </div>

                        {/* Resource Tiles */}
                        {h.metrics ? (
                          <div className="space-y-2.5">
                            <div className="grid grid-cols-2 gap-2.5">
                              <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 border border-slate-100 dark:border-slate-700/60">
                                <span className="text-[11px] font-semibold uppercase text-slate-500 dark:text-slate-400 block">
                                  CPU
                                </span>
                                <span className="text-lg font-black text-slate-900 dark:text-white">
                                  {h.metrics.cpus}
                                </span>
                              </div>
                              <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 border border-slate-100 dark:border-slate-700/60">
                                <span className="text-[11px] font-semibold uppercase text-slate-500 dark:text-slate-400 block">
                                  RAM
                                </span>
                                <span className="text-lg font-black text-slate-900 dark:text-white">
                                  {h.metrics.memTotal}
                                </span>
                              </div>
                            </div>

                            <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 border border-slate-100 dark:border-slate-700/60">
                              <div className="flex items-center justify-between mb-2">
                                <span className="text-[11px] font-semibold uppercase text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                                  <CubeIcon className="w-3.5 h-3.5 text-yellow-500" />
                                  {t('hosts.colContainers')}
                                </span>
                                <span className="text-sm font-black text-slate-900 dark:text-white">
                                  {h.metrics.containersTotal}
                                </span>
                              </div>
                              <div className="grid grid-cols-2 gap-2 text-xs">
                                <div className="rounded-lg bg-yellow-100 dark:bg-yellow-400/20 px-2.5 py-1.5 font-bold text-slate-900 dark:text-yellow-300 flex items-center justify-between">
                                  <span>{t('hosts.runningLabel')}</span>
                                  <span>{h.metrics.containersRunning}</span>
                                </div>
                                <div className="rounded-lg bg-slate-200/70 dark:bg-slate-700 px-2.5 py-1.5 font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                                  <span>{t('hosts.stoppedLabel')}</span>
                                  <span>{h.metrics.containersStopped}</span>
                                </div>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-200 dark:border-slate-700 p-4 text-center text-xs text-slate-400">
                            {t('hosts.notConnectedHint')}
                          </div>
                        )}
                      </div>

                      {/* Card Footer: Health + Actions */}
                      <div className="px-5 py-3 bg-yellow-50/50 dark:bg-slate-800/40 border-t border-yellow-100 dark:border-slate-800 flex items-center justify-between gap-3">
                        <div className="min-w-0 flex flex-col">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                h.status === 'connected'
                                  ? 'bg-emerald-500 animate-pulse'
                                  : 'bg-red-500'
                              }`}
                            />
                            <span className="text-slate-500 dark:text-slate-400">
                              {t('hosts.healthLabel')}:
                            </span>
                            <span
                              className={
                                h.status === 'connected'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }
                            >
                              {h.status === 'connected'
                                ? t('hosts.healthy')
                                : t('hosts.unhealthy')}
                            </span>
                          </span>
                          <span
                            className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate"
                            title={t('hosts.lastCheck')}
                          >
                            {h.lastCheckedAt
                              ? new Date(h.lastCheckedAt).toLocaleTimeString()
                              : t('hosts.neverChecked')}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {h.status === 'connected' && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedHostId(h.id);
                                setActiveTab('containers');
                              }}
                              title={t('hosts.viewContainers')}
                              aria-label={t('hosts.viewContainers')}
                              className="w-9 h-9 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 inline-flex items-center justify-center transition cursor-pointer"
                            >
                              <CubeIcon className="w-4 h-4" />
                            </button>
                          )}
                          {(isAdmin || isAuditor) && (
                            <button
                              type="button"
                              onClick={() => handleOpenHostLogs(h)}
                              title={t('settings.viewHostLogs')}
                              aria-label={t('settings.viewHostLogs')}
                              className="w-9 h-9 rounded-xl bg-white dark:bg-slate-900 hover:bg-yellow-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center transition cursor-pointer"
                            >
                              <FileTextIcon className="w-4 h-4" />
                            </button>
                          )}
                          {isAdmin && (
                            <>
                              {h.status === 'connected' ? (
                                <button
                                  type="button"
                                  onClick={() => handleHostConnection(h.id, 'disconnect')}
                                  title={t('hosts.disconnect')}
                                  aria-label={t('hosts.disconnect')}
                                  className="w-9 h-9 rounded-xl bg-yellow-100 dark:bg-slate-800 hover:bg-yellow-200 dark:hover:bg-slate-700 text-slate-900 dark:text-yellow-300 inline-flex items-center justify-center transition cursor-pointer"
                                >
                                  <UnlinkIcon className="w-4 h-4" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleHostConnection(h.id, 'connect')}
                                  title={t('hosts.connect')}
                                  aria-label={t('hosts.connect')}
                                  className="w-9 h-9 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 inline-flex items-center justify-center transition cursor-pointer"
                                >
                                  <LinkIcon className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setDeleteHostTarget(h)}
                                title={t('common.delete')}
                                aria-label={t('common.delete')}
                                className="w-9 h-9 rounded-xl bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/50 border border-slate-200 dark:border-slate-700 hover:border-red-200 text-red-600 dark:text-red-400 inline-flex items-center justify-center transition cursor-pointer"
                              >
                                <TrashIcon className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </section>
              )}
            </>
          ) : activeTab === 'containers' ? (
            <>
              {/* Host Selector Bar */}
              <section className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-yellow-100 dark:bg-slate-800 text-yellow-700 dark:text-yellow-400 flex items-center justify-center shrink-0">
                    <ServerIcon className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      {t('containers.selectHostLabel')}
                    </p>
                  </div>
                </div>
                <select
                  value={selectedHostId}
                  onChange={(e) => setSelectedHostId(e.target.value)}
                  className="sm:w-80 rounded-xl border border-yellow-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-yellow-400"
                >
                  {hosts.length === 0 ? (
                    <option value="">{t('hosts.emptyTitle')}</option>
                  ) : (
                    hosts.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} ({h.status === 'connected' ? t('hosts.healthy') : t('hosts.unhealthy')})
                      </option>
                    ))
                  )}
                </select>
              </section>

              <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      {t('containers.total')}
                    </p>
                    <p className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mt-1">
                      {stats.total}
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-yellow-100 dark:bg-slate-800 text-yellow-700 dark:text-yellow-400 flex items-center justify-center">
                    <CubeIcon className="w-5 h-5" />
                  </div>
                </div>
                <div className="bg-yellow-400 rounded-2xl border border-yellow-300 p-4 sm:p-5 shadow-xs flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-800">
                      {t('containers.running')}
                    </p>
                    <p className="text-2xl sm:text-3xl font-black text-slate-900 mt-1">
                      {stats.running}
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-white/80 text-slate-900 flex items-center justify-center">
                    <PlayIcon className="w-4 h-4" />
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      {t('containers.stopped')}
                    </p>
                    <p className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mt-1">
                      {stats.stopped}
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center">
                    <StopIcon className="w-4 h-4" />
                  </div>
                </div>
              </section>

              <section className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-3.5 sm:p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                <div className="relative flex-1">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                    <SearchIcon className="w-4 h-4" />
                  </span>
                  <input
                    type="search"
                    placeholder={t('containers.searchPlaceholder')}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full rounded-xl border border-yellow-300 dark:border-slate-700 bg-yellow-50/30 dark:bg-slate-800 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-yellow-400 focus:bg-white dark:focus:bg-slate-800"
                  />
                </div>
                <div className="grid grid-cols-3 sm:flex gap-2">
                  {[
                    { key: 'all', label: t('containers.filterAll') },
                    { key: 'running', label: t('containers.filterRunning') },
                    { key: 'stopped', label: t('containers.filterStopped') }
                  ].map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setStatusFilter(item.key)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${statusFilter === item.key
                        ? 'bg-yellow-400 text-slate-900 shadow-xs'
                        : 'bg-yellow-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-yellow-100 dark:hover:bg-slate-700'
                        }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </section>

              <section className="space-y-3 md:hidden">
                {loading ? (
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500">
                    {t('containers.loading')}
                  </div>
                ) : containers.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500">
                    {t('containers.empty')}
                  </div>
                ) : (
                  containers.map((c) => (
                    <div
                      key={c.id}
                      className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 shadow-xs space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-bold text-slate-900 dark:text-white truncate">
                            {c.name}
                          </h3>
                          <p className="font-mono text-xs text-slate-500 dark:text-slate-400 truncate">
                            {c.image}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${c.status === 'running'
                            ? 'bg-yellow-400 text-slate-900'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                        >
                          {c.status}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs bg-yellow-50/60 dark:bg-slate-800 rounded-xl p-2.5">
                        <div>
                          <span className="text-slate-500 dark:text-slate-400 block">
                            {t('containers.colIp')}
                          </span>
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                            {c.ip || '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400 block">
                            {t('containers.colStack')}
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {c.stack || t('containers.noStack')}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400 block">
                            {t('containers.colUptime')}
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {c.uptime || c.statusText}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400 block">
                            {t('containers.colPorts')}
                          </span>
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 truncate block">
                            {c.ports}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => handleToggleInspectContainer(c)}
                          title={t('containers.inspect')}
                          aria-label={t('containers.inspect')}
                          className={`p-1 transition cursor-pointer ${
                            inspectedContainer.id === c.id
                              ? 'text-yellow-500'
                              : 'text-slate-500 dark:text-slate-400 hover:text-yellow-500'
                          }`}
                        >
                          <EyeIcon className="w-4 h-4" />
                        </button>
                        {c.status === 'running' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleAction(c.id, 'restart')}
                              title="Restart"
                              aria-label="Restart"
                              className="p-1 text-slate-600 dark:text-slate-300 hover:text-yellow-500 dark:hover:text-yellow-400 transition cursor-pointer"
                            >
                              <RefreshIcon className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAction(c.id, 'stop')}
                              title={t('containers.stop')}
                              aria-label={t('containers.stop')}
                              className="p-1 text-amber-600 dark:text-yellow-400 hover:text-amber-700 dark:hover:text-yellow-300 transition cursor-pointer"
                            >
                              <StopIcon className="w-4 h-4" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleAction(c.id, 'start')}
                            title={t('containers.start')}
                            aria-label={t('containers.start')}
                            className="p-1 text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition cursor-pointer"
                          >
                            <PlayIcon className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
                          title={t('common.delete')}
                          aria-label={t('common.delete')}
                          className="p-1 text-red-500 hover:text-red-600 dark:text-red-400 dark:hover:text-red-300 transition cursor-pointer"
                        >
                          <TrashIcon className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </section>

              <section className="hidden md:block bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-yellow-50 dark:bg-slate-800/70 border-b border-yellow-200 dark:border-slate-800 text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
                        <th className="px-3.5 py-3">{t('containers.colName')}</th>
                        <th className="px-3.5 py-3">{t('containers.colImage')}</th>
                        <th className="px-3.5 py-3">{t('common.status')}</th>
                        <th className="px-3.5 py-3">{t('containers.colIp')}</th>
                        <th className="px-3.5 py-3">{t('containers.colUptime')}</th>
                        <th className="px-3.5 py-3">{t('containers.colStack')}</th>
                        <th className="px-3.5 py-3">{t('containers.colPorts')}</th>
                        <th className="px-3.5 py-3 text-right">{t('common.actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-yellow-100 dark:divide-slate-800 text-sm">
                      {loading ? (
                        <tr>
                          <td colSpan="8" className="px-4 py-8 text-center text-slate-500">
                            {t('containers.loading')}
                          </td>
                        </tr>
                      ) : containers.length === 0 ? (
                        <tr>
                          <td colSpan="8" className="px-4 py-8 text-center text-slate-500">
                            {t('containers.empty')}
                          </td>
                        </tr>
                      ) : (
                        containers.map((c) => {
                          const isInspected = inspectedContainer.id === c.id;
                          return (
                            <React.Fragment key={c.id}>
                              <tr className="hover:bg-yellow-50/40 dark:hover:bg-slate-800/50 transition">
                                <td className="px-3.5 py-2.5 font-semibold text-slate-900 dark:text-white max-w-[200px]">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <CubeIcon className="w-4 h-4 text-yellow-500 shrink-0" />
                                    <span className="truncate" title={c.name}>
                                      {c.name}
                                    </span>
                                  </div>
                                </td>
                                <td className="px-3.5 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-300 max-w-[200px]">
                                  <span className="block truncate" title={c.image}>
                                    {c.image}
                                  </span>
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap">
                                  <span
                                    title={c.statusText || c.status}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${
                                      c.status === 'running'
                                        ? 'bg-yellow-400 text-slate-900'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                    }`}
                                  >
                                    {c.status === 'running' ? (
                                      <PlayIcon className="w-2.5 h-2.5" />
                                    ) : (
                                      <StopIcon className="w-2.5 h-2.5" />
                                    )}
                                    {c.status}
                                  </span>
                                </td>
                                <td className="px-3.5 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                  {c.ip || '—'}
                                </td>
                                <td className="px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300 max-w-[160px]">
                                  <span className="block truncate" title={c.uptime || c.statusText}>
                                    {c.uptime || c.statusText}
                                  </span>
                                </td>
                                <td className="px-3.5 py-2.5 text-xs whitespace-nowrap">
                                  {c.stack ? (
                                    <span className="px-2 py-0.5 rounded-md bg-yellow-100 dark:bg-yellow-400/20 text-slate-900 dark:text-yellow-300 font-semibold">
                                      {c.stack}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="px-3.5 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-300 max-w-[160px]">
                                  <span className="block truncate" title={c.ports}>
                                    {c.ports}
                                  </span>
                                </td>
                                <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center justify-end gap-2.5">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleInspectContainer(c, 'overview')}
                                      title={t('inspector.tabs.overview')}
                                      aria-label={t('inspector.tabs.overview')}
                                      className={`p-1 transition cursor-pointer ${
                                        isInspected && inspectedContainer.tab === 'overview'
                                          ? 'text-yellow-500'
                                          : 'text-slate-500 dark:text-slate-400 hover:text-yellow-500 dark:hover:text-yellow-400'
                                      }`}
                                    >
                                      <EyeIcon className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleInspectContainer(c, 'logs')}
                                      title={t('inspector.tabs.logs')}
                                      aria-label={t('inspector.tabs.logs')}
                                      className={`p-1 transition cursor-pointer ${
                                        isInspected && inspectedContainer.tab === 'logs'
                                          ? 'text-yellow-500'
                                          : 'text-slate-500 dark:text-slate-400 hover:text-yellow-500 dark:hover:text-yellow-400'
                                      }`}
                                    >
                                      <FileTextIcon className="w-4 h-4" />
                                    </button>
                                    {canOperate && (
                                      <>
                                        <button
                                          type="button"
                                          disabled={c.status !== 'running'}
                                          onClick={() => handleToggleInspectContainer(c, 'console')}
                                          title={
                                            c.status !== 'running'
                                              ? t('inspector.consoleStopped')
                                              : t('inspector.tabs.console')
                                          }
                                          aria-label={t('inspector.tabs.console')}
                                          className={`p-1 transition ${
                                            c.status !== 'running'
                                              ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                                              : isInspected && inspectedContainer.tab === 'console'
                                                ? 'text-yellow-500 cursor-pointer'
                                                : 'text-slate-500 dark:text-slate-400 hover:text-yellow-500 dark:hover:text-yellow-400 cursor-pointer'
                                          }`}
                                        >
                                          <TerminalIcon className="w-4 h-4" />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={c.status === 'running'}
                                          onClick={() => handleToggleInspectContainer(c, 'edit')}
                                          title={
                                            c.status === 'running'
                                              ? t('inspector.editor.mustBeStopped')
                                              : t('inspector.tabs.edit')
                                          }
                                          aria-label={t('inspector.tabs.edit')}
                                          className={`p-1 transition ${
                                            c.status === 'running'
                                              ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                                              : isInspected && inspectedContainer.tab === 'edit'
                                                ? 'text-yellow-500 cursor-pointer'
                                                : 'text-slate-500 dark:text-slate-400 hover:text-yellow-500 dark:hover:text-yellow-400 cursor-pointer'
                                          }`}
                                        >
                                          <EditIcon className="w-4 h-4" />
                                        </button>
                                        {c.status === 'running' ? (
                                          <>
                                            <button
                                              type="button"
                                              onClick={() => handleAction(c.id, 'restart')}
                                              title="Restart"
                                              aria-label="Restart"
                                              className="p-1 text-slate-500 dark:text-slate-400 hover:text-yellow-500 dark:hover:text-yellow-400 transition cursor-pointer"
                                            >
                                              <RefreshIcon className="w-4 h-4" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleAction(c.id, 'stop')}
                                              title={t('containers.stop')}
                                              aria-label={t('containers.stop')}
                                              className="p-1 text-amber-600 dark:text-yellow-400 hover:text-amber-700 dark:hover:text-yellow-300 transition cursor-pointer"
                                            >
                                              <StopIcon className="w-3.5 h-3.5" />
                                            </button>
                                          </>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => handleAction(c.id, 'start')}
                                            title={t('containers.start')}
                                            aria-label={t('containers.start')}
                                            className="p-1 text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition cursor-pointer"
                                          >
                                            <PlayIcon className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => setDeleteTarget(c)}
                                          title={t('common.delete')}
                                          aria-label={t('common.delete')}
                                          className="p-1 text-red-500 hover:text-red-600 dark:text-red-400 dark:hover:text-red-300 transition cursor-pointer"
                                        >
                                          <TrashIcon className="w-4 h-4" />
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </td>
                              </tr>
                              {isInspected && (
                                <tr>
                                  <td
                                    colSpan="8"
                                    className="p-3 bg-yellow-50/40 dark:bg-slate-950/60 border-t border-yellow-100 dark:border-slate-800"
                                  >
                                    <ContainerInspector
                                      hostId={selectedHostId}
                                      details={inspectedContainer.details}
                                      loading={inspectedContainer.loading}
                                      initialTab={inspectedContainer.tab}
                                      initialConsoleConfig={terminalSession}
                                      readOnly={isAuditor}
                                      onUpdated={loadData}
                                      onClose={() => {
                                        setTerminalSession(null);
                                        setInspectedContainer({
                                          id: '',
                                          tab: 'logs',
                                          details: null,
                                          loading: false
                                        });
                                      }}
                                    />
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          ) : activeTab === 'users' ? (
            <>
              <section className="space-y-3 md:hidden">
                {users.map((u) => (
                  <div
                    key={u.id}
                    className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 shadow-xs space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-bold text-slate-900 dark:text-white truncate">
                          {u.name}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {u.email}
                        </p>
                      </div>
                      <span className="shrink-0 px-2.5 py-1 rounded-full text-xs font-bold bg-yellow-100 dark:bg-yellow-400/20 text-slate-900 dark:text-yellow-300 capitalize">
                        {u.role}
                      </span>
                    </div>
                    {u.id !== user?.id && (
                      <button
                        type="button"
                        onClick={() => setDeleteUserTarget(u)}
                        className="w-full py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/50 border border-slate-200 dark:border-slate-700 hover:border-red-200 text-red-600 dark:text-red-400 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <TrashIcon className="w-3.5 h-3.5" />
                        {t('users.deleteBtn')}
                      </button>
                    )}
                  </div>
                ))}
              </section>

              <section className="hidden md:block bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-yellow-50 dark:bg-slate-800/70 border-b border-yellow-200 dark:border-slate-800 text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
                        <th className="px-5 py-3.5">{t('users.colName')}</th>
                        <th className="px-5 py-3.5">{t('users.colEmail')}</th>
                        <th className="px-5 py-3.5">{t('users.colRole')}</th>
                        <th className="px-5 py-3.5 text-right">{t('common.actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-yellow-100 dark:divide-slate-800 text-sm">
                      {users.map((u) => (
                        <tr
                          key={u.id}
                          className="hover:bg-yellow-50/40 dark:hover:bg-slate-800/50 transition"
                        >
                          <td className="px-5 py-3.5 font-semibold text-slate-900 dark:text-white">
                            <span className="inline-flex items-center gap-2">
                              <UsersIcon className="w-4 h-4 text-yellow-500" />
                              {u.name}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-slate-600 dark:text-slate-300">
                            {u.email}
                          </td>
                          <td className="px-5 py-3.5">
                            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-yellow-100 dark:bg-yellow-400/20 text-slate-900 dark:text-yellow-300 capitalize">
                              {u.role}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            {u.id === user?.id ? (
                              <span className="text-xs text-slate-400 font-semibold">
                                {t('common.currentSession')}
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDeleteUserTarget(u)}
                                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/50 border border-slate-200 dark:border-slate-700 hover:border-red-200 text-red-600 dark:text-red-400 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <TrashIcon className="w-3.5 h-3.5" />
                                {t('common.delete')}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Access Groups Section */}
              <section className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 shadow-xs p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-slate-900 dark:text-white">
                      Grupos de Acceso (Operadores → Contenedores)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Los usuarios con rol Operator solo verán y operarán los contenedores asignados a sus grupos.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCreateGroupModal(true)}
                    className="rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 font-bold text-xs px-3.5 py-2 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <PlusIcon className="w-3.5 h-3.5" />
                    Nuevo Grupo
                  </button>
                </div>

                {groups.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-4">
                    No hay grupos creados todavía.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {groups.map((g) => (
                      <div
                        key={g.id}
                        className="rounded-xl border border-yellow-100 dark:border-slate-800 bg-yellow-50/30 dark:bg-slate-800/40 p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="font-bold text-sm text-slate-900 dark:text-white">
                              {g.name}
                            </h4>
                            {g.description && (
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {g.description}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteGroup(g.id)}
                            title={t('common.delete')}
                            className="p-1 text-red-500 hover:text-red-400 cursor-pointer"
                          >
                            <TrashIcon className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="text-xs space-y-1">
                          <p className="font-bold text-slate-600 dark:text-slate-300">
                            Operadores ({g.userIds.length}):
                          </p>
                          <div className="flex flex-wrap gap-1">
                            {g.userIds.length === 0 ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              g.userIds.map((uid) => {
                                const uObj = users.find((u) => u.id === uid);
                                return (
                                  <span
                                    key={uid}
                                    className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-700 dark:text-sky-300 font-semibold text-[11px]"
                                  >
                                    {uObj ? uObj.email : uid}
                                  </span>
                                );
                              })
                            )}
                          </div>
                        </div>

                        <div className="text-xs space-y-1">
                          <p className="font-bold text-slate-600 dark:text-slate-300">
                            Contenedores ({g.containerNames.length}):
                          </p>
                          <div className="flex flex-wrap gap-1">
                            {g.containerNames.length === 0 ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              g.containerNames.map((cn) => (
                                <span
                                  key={cn}
                                  className="px-2 py-0.5 rounded bg-yellow-100 dark:bg-yellow-400/20 text-slate-900 dark:text-yellow-300 font-mono font-bold text-[11px]"
                                >
                                  {cn}
                                </span>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : activeTab === 'settings' ? (
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {jobs.map((job) => (
                <div
                  key={job.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 shadow-xs p-5 sm:p-6 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center ${job.enabled
                          ? 'bg-yellow-400 text-slate-900'
                          : 'bg-yellow-100 dark:bg-slate-800 text-yellow-700 dark:text-yellow-400'
                          }`}
                      >
                        <SettingsIcon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-slate-900 dark:text-white">{job.name}</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {job.description}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleToggleJob(job)}
                      className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold transition cursor-pointer ${job.enabled
                        ? 'bg-yellow-400 text-slate-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                    >
                      {job.enabled ? t('settings.active') : t('settings.inactive')}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                    <div className="sm:col-span-7">
                      <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                        {t('settings.intervalLabel')}
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={86400}
                        value={jobIntervals[job.id] ?? String(job.intervalSeconds)}
                        onChange={(e) =>
                          setJobIntervals((prev) => ({ ...prev, [job.id]: e.target.value }))
                        }
                        className={inputClass}
                      />
                    </div>
                    <div className="sm:col-span-5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveJobInterval(job.id)}
                        className="flex-1 py-3 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-xs font-bold cursor-pointer"
                      >
                        {t('settings.saveInterval')}
                      </button>
                      <button
                        type="button"
                        disabled={runningJobId === job.id}
                        onClick={() => handleRunJobNow(job.id)}
                        title={t('settings.runNow')}
                        aria-label={t('settings.runNow')}
                        className="px-3.5 py-3 rounded-xl bg-yellow-100 dark:bg-slate-800 hover:bg-yellow-200 dark:hover:bg-slate-700 text-slate-900 dark:text-yellow-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <RefreshIcon
                          className={`w-4 h-4 ${runningJobId === job.id ? 'animate-spin' : ''}`}
                        />
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl bg-yellow-50/70 dark:bg-slate-800/80 border border-yellow-100 dark:border-slate-700/70 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">
                        {t('settings.lastRun')}
                      </span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {job.lastRunAt
                          ? new Date(job.lastRunAt).toLocaleString()
                          : t('settings.never')}
                      </span>
                    </div>
                    {job.lastMessage && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">
                          {t('settings.lastResult')}
                        </span>
                        <span className="font-semibold text-slate-800 dark:text-yellow-300">
                          {job.lastMessage}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </section>
          ) : (
            <section className="space-y-4">
              {/* Logs Rotation & Viewer Card */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 shadow-xs p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 shrink-0 rounded-xl bg-yellow-100 dark:bg-slate-800 text-yellow-700 dark:text-yellow-400 flex items-center justify-center">
                      <FileTextIcon className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-bold text-slate-900 dark:text-white">
                        {t('settings.logsTitle')}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {t('settings.logsSubtitle')}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-end gap-2">
                    <div className="w-40">
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        {t('settings.retentionDaysLabel')}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={logRetentionDays}
                        onChange={(e) => setLogRetentionDays(e.target.value)}
                        className="w-full rounded-xl border border-yellow-300 dark:border-slate-700 bg-yellow-50/20 dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-yellow-400"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveRetentionDays}
                      className="px-4 py-2 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-xs font-bold cursor-pointer h-[38px]"
                    >
                      {t('settings.saveInterval')}
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-yellow-100 dark:border-slate-800">
                  {logFiles.length === 0 ? (
                    <p className="text-slate-400 text-sm text-center py-6">
                      {t('settings.noLogFiles')}
                    </p>
                  ) : (
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="bg-yellow-50 dark:bg-slate-800/70 border-b border-yellow-100 dark:border-slate-800 text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
                          <th className="px-4 py-3">{t('settings.colType')}</th>
                          <th className="px-4 py-3">{t('settings.colFile')}</th>
                          <th className="px-4 py-3">{t('settings.colDate')}</th>
                          <th className="px-4 py-3">{t('settings.colSize')}</th>
                          <th className="px-4 py-3 text-right">{t('common.actions')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-yellow-100 dark:divide-slate-800">
                        {logFiles.map((file) => {
                          const isExpanded = expandedLogFile.fileName === file.fileName;
                          return (
                            <React.Fragment key={file.fileName}>
                              <tr className="hover:bg-yellow-50/40 dark:hover:bg-slate-800/40 transition">
                                <td className="px-4 py-3">
                                  <span className="px-2.5 py-1 rounded-full text-xs font-bold uppercase bg-yellow-100 dark:bg-yellow-400/20 text-slate-900 dark:text-yellow-300">
                                    {file.type}
                                  </span>
                                </td>
                                <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                                  {file.fileName}
                                </td>
                                <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                                  {file.date}
                                </td>
                                <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                                  {file.sizeBytes >= 1024
                                    ? `${(file.sizeBytes / 1024).toFixed(1)} KB`
                                    : `${file.sizeBytes} B`}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleLogFile(file)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                                      isExpanded
                                        ? 'bg-slate-900 dark:bg-yellow-400 text-white dark:text-slate-900'
                                        : 'bg-yellow-400 hover:bg-yellow-500 text-slate-900'
                                    }`}
                                  >
                                    <FileTextIcon className="w-3.5 h-3.5" />
                                    {isExpanded ? t('common.close') : t('settings.viewLogsBtn')}
                                  </button>
                                </td>
                              </tr>
                              {isExpanded && (
                                <tr>
                                  <td colSpan="5" className="p-3 bg-slate-950">
                                    <div className="max-h-72 overflow-y-auto font-mono text-xs text-slate-100 space-y-1.5 p-2">
                                      {expandedLogFile.loading ? (
                                        <p className="text-slate-400 text-center py-4">
                                          Cargando logs...
                                        </p>
                                      ) : expandedLogFile.entries.length === 0 ? (
                                        <p className="text-slate-400 text-center py-4">
                                          {t('settings.noLogs')}
                                        </p>
                                      ) : (
                                        expandedLogFile.entries.map((entry, idx) => (
                                          <div
                                            key={`${entry.timestamp}-${idx}`}
                                            className="flex flex-wrap items-center gap-2 border-b border-slate-800/80 pb-1.5 last:border-b-0 last:pb-0"
                                          >
                                            <span className="text-slate-400">
                                              {entry.timestampLocal ||
                                                new Date(entry.timestamp).toLocaleString()}
                                            </span>
                                            {entry.gmt && (
                                              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]">
                                                {entry.gmt}
                                              </span>
                                            )}
                                            <span
                                              className={`px-1.5 py-0.5 rounded font-bold uppercase text-[10px] ${
                                                entry.level === 'error'
                                                  ? 'bg-red-500/20 text-red-300'
                                                  : entry.level === 'warn'
                                                    ? 'bg-amber-500/20 text-amber-300'
                                                    : 'bg-emerald-500/20 text-emerald-300'
                                              }`}
                                            >
                                              {entry.level || 'info'}
                                            </span>
                                            {entry.action && (
                                              <span className="px-1.5 py-0.5 rounded bg-yellow-400/20 text-yellow-300 font-bold text-[10px]">
                                                {entry.action}
                                              </span>
                                            )}
                                            {(entry.hostName || entry.jobName) && (
                                              <span className="text-yellow-300 font-bold">
                                                {entry.hostName || entry.jobName}
                                              </span>
                                            )}
                                            {entry.containerId && (
                                              <span className="text-violet-300 font-mono text-[10px]">
                                                #{entry.containerId}
                                              </span>
                                            )}
                                            {entry.user && (
                                              <span className="text-sky-300 font-semibold">
                                                {entry.user}
                                              </span>
                                            )}
                                            {entry.durationMs !== undefined && (
                                              <span className="text-slate-400">
                                                ({entry.durationMs}ms)
                                              </span>
                                            )}
                                            <span className="text-slate-400">[{entry.source}]</span>
                                            <span className="text-slate-200 break-all">
                                              {entry.message}
                                            </span>
                                          </div>
                                        ))
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
      </main>

      {/* Log Viewer Modal (Host or File) */}
      {logViewerModal.title && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-700 shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="bg-yellow-400 px-6 py-4 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileTextIcon className="w-5 h-5 text-slate-900" />
                <div className="min-w-0">
                  <h3 className="font-bold text-slate-900 truncate">{logViewerModal.title}</h3>
                  <p className="text-xs font-mono text-slate-800/80 truncate">
                    {logViewerModal.subtitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setLogViewerModal({ title: '', subtitle: '', entries: [], loading: false })
                }
                className="w-8 h-8 rounded-lg bg-white/70 hover:bg-white text-slate-900 flex items-center justify-center cursor-pointer"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 sm:p-6 overflow-y-auto flex-1 bg-slate-950 text-slate-100 font-mono text-xs space-y-2">
              {logViewerModal.loading ? (
                <p className="text-slate-400 text-center py-6">Cargando logs...</p>
              ) : logViewerModal.entries.length === 0 ? (
                <p className="text-slate-400 text-center py-6">{t('settings.noLogs')}</p>
              ) : (
                logViewerModal.entries.map((entry, idx) => (
                  <div
                    key={`${entry.timestamp}-${idx}`}
                    className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-2 last:border-b-0"
                  >
                    <span className="text-slate-400">
                      {entry.timestampLocal || new Date(entry.timestamp).toLocaleString()}
                    </span>
                    {entry.gmt && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]">
                        {entry.gmt}
                      </span>
                    )}
                    <span
                      className={`px-1.5 py-0.5 rounded font-bold uppercase text-[10px] ${
                        entry.status === 'connected'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-red-500/20 text-red-300'
                      }`}
                    >
                      {entry.status === 'connected' ? 'ONLINE' : 'OFFLINE'}
                    </span>
                    {entry.hostName && (
                      <span className="text-yellow-300 font-bold">{entry.hostName}</span>
                    )}
                    <span className="text-slate-400">[{entry.source}]</span>
                    <span className="text-slate-200 break-all">{entry.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Host Modal */}
      {showCreateHostModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-700 shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="bg-yellow-400 px-6 sm:px-8 py-5 flex items-center justify-between sticky top-0 z-10">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-white/80 text-slate-900 flex items-center justify-center">
                  <ServerIcon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">{t('hosts.modalTitle')}</h3>
                  <p className="text-xs font-medium text-slate-800/80">
                    {t('hosts.modalSubtitle')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateHostModal(false)}
                className="w-8 h-8 rounded-lg bg-white/70 hover:bg-white text-slate-900 flex items-center justify-center cursor-pointer"
                aria-label={t('common.close')}
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateHost} className="p-6 sm:p-8 space-y-5">
              <div>
                <FieldLabel label={t('hosts.fieldName')} required help={t('hosts.helpName')} />
                <input
                  type="text"
                  required
                  minLength={2}
                  value={newHostForm.name}
                  onChange={(e) => setNewHostForm({ ...newHostForm, name: e.target.value })}
                  placeholder="Servidor Producción 01"
                  className={inputClass}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                <div className="sm:col-span-4">
                  <FieldLabel
                    label={t('hosts.fieldProtocol')}
                    required
                    help={t('hosts.helpProtocol')}
                  />
                  <select
                    value={newHostForm.protocol}
                    onChange={(e) => setNewHostForm({ ...newHostForm, protocol: e.target.value })}
                    className={selectClass}
                  >
                    <option value="tcp">tcp</option>
                    <option value="tls">tls</option>
                    <option value="ssh">ssh</option>
                    <option value="unix">unix</option>
                  </select>
                </div>
                <div className="sm:col-span-8">
                  <FieldLabel label={t('hosts.fieldHost')} required help={t('hosts.helpHost')} />
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={newHostForm.host}
                    onChange={(e) => setNewHostForm({ ...newHostForm, host: e.target.value })}
                    placeholder={
                      newHostForm.protocol === 'unix'
                        ? '/var/run/docker.sock'
                        : '192.168.1.50'
                    }
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {newHostForm.protocol !== 'unix' && (
                  <div>
                    <FieldLabel label={t('hosts.fieldPort')} help={t('hosts.helpPort')} />
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={newHostForm.port}
                      onChange={(e) => setNewHostForm({ ...newHostForm, port: e.target.value })}
                      placeholder="2375"
                      className={inputClass}
                    />
                  </div>
                )}
                <div className={newHostForm.protocol === 'unix' ? 'sm:col-span-2' : ''}>
                  <FieldLabel label={t('hosts.fieldEnv')} required help={t('hosts.helpEnv')} />
                  <select
                    value={newHostForm.environment}
                    onChange={(e) =>
                      setNewHostForm({ ...newHostForm, environment: e.target.value })
                    }
                    className={selectClass}
                  >
                    <option value="local">{t('common.local')}</option>
                    <option value="staging">{t('common.staging')}</option>
                    <option value="production">{t('common.production')}</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-yellow-100 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  <span className="text-red-500 font-bold">*</span> {t('common.requiredFields')}
                </p>
                <div className="flex flex-col-reverse sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateHostModal(false)}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-semibold cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="submit"
                    className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-sm font-bold shadow-xs cursor-pointer"
                  >
                    {t('hosts.saveHost')}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Host Modal */}
      {deleteHostTarget && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-700 shadow-2xl w-full max-w-sm p-5 sm:p-6 space-y-4">
            <h3 className="font-bold text-slate-900 dark:text-white text-lg">
              {t('hosts.deleteTitle')}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t('hosts.deleteConfirm')}{' '}
              <span className="font-bold text-slate-900 dark:text-white">
                {deleteHostTarget.name}
              </span>
              ?
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteHostTarget(null)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteHost}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <TrashIcon className="w-4 h-4" />
                {t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Container Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-700 shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="bg-yellow-400 px-6 py-4 flex items-center justify-between sticky top-0">
              <h3 className="font-bold text-slate-900">{t('containers.modalTitle')}</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="w-8 h-8 rounded-lg bg-white/70 hover:bg-white text-slate-900 flex items-center justify-center cursor-pointer"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-6 space-y-4">
              <div>
                <FieldLabel label={t('containers.colName')} required />
                <input
                  type="text"
                  required
                  pattern="^[a-zA-Z0-9._-]+$"
                  value={newForm.name}
                  onChange={(e) => setNewForm({ ...newForm, name: e.target.value })}
                  placeholder="mi-servicio-node"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel label={t('containers.fieldImage')} required />
                <input
                  type="text"
                  required
                  value={newForm.image}
                  onChange={(e) => setNewForm({ ...newForm, image: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <FieldLabel label={t('containers.colPorts')} />
                  <input
                    type="text"
                    value={newForm.ports}
                    onChange={(e) => setNewForm({ ...newForm, ports: e.target.value })}
                    className={inputClass}
                  />
                </div>
                <div>
                  <FieldLabel label={t('common.environment')} required />
                  <select
                    value={newForm.environment}
                    onChange={(e) => setNewForm({ ...newForm, environment: e.target.value })}
                    className={selectClass}
                  >
                    <option value="local">{t('common.local')}</option>
                    <option value="production">{t('common.production')}</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-sm font-bold cursor-pointer"
                >
                  {t('common.create')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create User Modal */}
      {showCreateUserModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-700 shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="bg-yellow-400 px-6 py-4 flex items-center justify-between sticky top-0">
              <h3 className="font-bold text-slate-900">{t('users.modalTitle')}</h3>
              <button
                type="button"
                onClick={() => setShowCreateUserModal(false)}
                className="w-8 h-8 rounded-lg bg-white/70 hover:bg-white text-slate-900 flex items-center justify-center cursor-pointer"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="p-6 space-y-4">
              <div>
                <FieldLabel label={t('users.colName')} required />
                <input
                  type="text"
                  required
                  minLength={2}
                  value={newUserForm.name}
                  onChange={(e) => setNewUserForm({ ...newUserForm, name: e.target.value })}
                  placeholder="Ana López"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel label={t('users.colEmail')} required />
                <input
                  type="email"
                  required
                  value={newUserForm.email}
                  onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
                  placeholder="ana@otterdock.local"
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <FieldLabel label={t('users.colRole')} required />
                  <select
                    value={newUserForm.role}
                    onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value })}
                    className={selectClass}
                  >
                    <option value="operator">Operator</option>
                    <option value="auditor">Auditor (solo lectura)</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                <div>
                  <FieldLabel label={t('users.fieldPassword')} required />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newUserForm.password}
                    onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                    placeholder={t('users.passwordPlaceholder')}
                    className={inputClass}
                  />
                </div>
              </div>
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateUserModal(false)}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-sm font-bold cursor-pointer"
                >
                  {t('common.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Container Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-700 shadow-2xl w-full max-w-sm p-5 sm:p-6 space-y-4">
            <h3 className="font-bold text-slate-900 dark:text-white text-lg">
              {t('containers.deleteTitle')}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t('containers.deleteConfirm')}{' '}
              <span className="font-bold text-slate-900 dark:text-white">{deleteTarget.name}</span>?
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <TrashIcon className="w-4 h-4" />
                {t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Group Modal */}
      {showCreateGroupModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-700 shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="bg-yellow-400 px-6 py-4 flex items-center justify-between sticky top-0">
              <h3 className="font-bold text-slate-900">Nuevo Grupo de Acceso</h3>
              <button
                type="button"
                onClick={() => setShowCreateGroupModal(false)}
                className="w-8 h-8 rounded-lg bg-white/70 hover:bg-white text-slate-900 flex items-center justify-center cursor-pointer"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateGroup} className="p-6 space-y-4">
              <div>
                <FieldLabel label="Nombre del grupo" required />
                <input
                  type="text"
                  required
                  minLength={2}
                  value={newGroupForm.name}
                  onChange={(e) => setNewGroupForm({ ...newGroupForm, name: e.target.value })}
                  placeholder="Equipo Backend"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel label="Descripción" />
                <input
                  type="text"
                  value={newGroupForm.description}
                  onChange={(e) =>
                    setNewGroupForm({ ...newGroupForm, description: e.target.value })
                  }
                  placeholder="Acceso solo a contenedores de API"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel label="Operadores asignados" />
                <div className="rounded-xl border border-yellow-200 dark:border-slate-700 p-3 max-h-36 overflow-y-auto space-y-2 text-xs">
                  {users.filter((u) => u.role === 'operator').length === 0 ? (
                    <p className="text-slate-400">
                      Crea primero un usuario con rol Operator para asignarlo aquí.
                    </p>
                  ) : (
                    users
                      .filter((u) => u.role === 'operator')
                      .map((op) => {
                        const checked = newGroupForm.userIds.includes(op.id);
                        return (
                          <label
                            key={op.id}
                            className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...newGroupForm.userIds, op.id]
                                  : newGroupForm.userIds.filter((id) => id !== op.id);
                                setNewGroupForm({ ...newGroupForm, userIds: next });
                              }}
                            />
                            <span className="font-semibold">{op.name}</span>
                            <span className="text-slate-400">({op.email})</span>
                          </label>
                        );
                      })
                  )}
                </div>
              </div>
              <div>
                <FieldLabel label="Contenedores permitidos" />
                <div className="rounded-xl border border-yellow-200 dark:border-slate-700 p-3 max-h-40 overflow-y-auto space-y-2 text-xs font-mono">
                  {containers.length === 0 ? (
                    <p className="text-slate-400 font-sans">
                      Conecta un host Docker para seleccionar contenedores.
                    </p>
                  ) : (
                    containers.map((c) => {
                      const checked = newGroupForm.containerNames.includes(c.name);
                      return (
                        <label
                          key={c.id}
                          className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...newGroupForm.containerNames, c.name]
                                : newGroupForm.containerNames.filter((n) => n !== c.name);
                              setNewGroupForm({ ...newGroupForm, containerNames: next });
                            }}
                          />
                          <span>{c.name}</span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateGroupModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-sm font-bold cursor-pointer"
                >
                  {t('common.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete User Modal */}
      {deleteUserTarget && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-700 shadow-2xl w-full max-w-sm p-5 sm:p-6 space-y-4">
            <h3 className="font-bold text-slate-900 dark:text-white text-lg">
              {t('users.deleteTitle')}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t('users.deleteConfirm')}{' '}
              <span className="font-bold text-slate-900 dark:text-white">
                {deleteUserTarget.name}
              </span>
              ? {t('users.deleteSessionsNote')}
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteUserTarget(null)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteUser}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <TrashIcon className="w-4 h-4" />
                {t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
