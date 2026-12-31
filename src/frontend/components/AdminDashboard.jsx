import React, { useEffect, useState, useCallback } from 'react';
import { api, clearCsrfToken } from '../api.js';
import { useI18n, LanguageSwitcher } from '../i18n/I18nContext.jsx';
import { ThemeToggle } from '../theme/ThemeContext.jsx';
import { ContainerInspector } from './ContainerInspector.jsx';
import { TerminalDrawer } from './TerminalDrawer.jsx';
import { LiveStatsMonitor } from './LiveStatsMonitor.jsx';
import { MultiPanelWorkspace } from './MultiPanelWorkspace.jsx';
import { SecretsVault } from './SecretsVault.jsx';
import { StacksManager } from './StacksManager.jsx';
import { useToast } from './ToastContext.jsx';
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
  EditIcon,
  LayersIcon,
  NetworkIcon,
  DownloadIcon,
  ActivityIcon,
  LockIcon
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

function createStandaloneHostForm() {
  const rand = Math.random().toString(16).slice(2, 10).padEnd(8, '0');
  return {
    name: `otter-host-${rand}`,
    host: '/var/run/docker.sock',
    protocol: 'unix',
    port: '',
    environment: 'local'
  };
}

const VALID_TABS = new Set([
  'hosts',
  'containers',
  'stacks',
  'images',
  'networks',
  'workspace',
  'monitor',
  'tools',
  'native-logs',
  'users',
  'settings',
  'node-mode',
  'secrets',
  'backup',
  'remote-hosts'
]);

const ADMIN_ONLY_TABS = new Set(['users', 'settings', 'node-mode', 'secrets', 'backup', 'remote-hosts']);
const OPERATOR_ALLOWED_TABS = new Set(['containers', 'stacks', 'images', 'networks', 'workspace', 'monitor']);

function resolveTabFromPath(role) {
  const defaultTab = role === 'operator' ? 'containers' : 'hosts';
  if (typeof window === 'undefined') return defaultTab;
  const slug = window.location.pathname.replace(/^\/+/, '').split('/')[0];
  if (!slug || !VALID_TABS.has(slug)) return defaultTab;
  if (role === 'operator' && !OPERATOR_ALLOWED_TABS.has(slug)) return defaultTab;
  if (role !== 'admin' && ADMIN_ONLY_TABS.has(slug)) return defaultTab;
  return slug;
}

export function AdminDashboard({ user }) {
  const { t } = useI18n();
  const toast = useToast();
  const isAdmin = user?.role === 'admin';
  const isAuditor = user?.role === 'auditor';
  const canOperate = isAdmin || user?.role === 'operator';
  const [activeTab, setActiveTab] = useState(() => resolveTabFromPath(user?.role));

  // Sync active menu tab with browser URL (supports F5 refresh & Back/Forward)
  useEffect(() => {
    const targetPath = `/${activeTab}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ tab: activeTab }, '', targetPath);
    }
  }, [activeTab]);

  useEffect(() => {
    const onPopState = () => {
      setActiveTab(resolveTabFromPath(user?.role));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [user?.role]);
  const [hosts, setHosts] = useState([]);
  const [selectedHostId, setSelectedHostId] = useState('');
  const [wsConnected, setWsConnected] = useState(false);
  const [hostTime, setHostTime] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [jobIntervals, setJobIntervals] = useState({});
  const [jobTimes, setJobTimes] = useState({});
  const [runningJobId, setRunningJobId] = useState('');
  const [logFiles, setLogFiles] = useState([]);
  const [logTypeFilter, setLogTypeFilter] = useState('all');
  const [logPeriodFilter, setLogPeriodFilter] = useState('all');
  const [logSearch, setLogSearch] = useState('');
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
  const [images, setImages] = useState([]);
  const [imageStats, setImageStats] = useState({
    total: 0,
    inUse: 0,
    unused: 0,
    totalSizeLabel: '0 MB'
  });
  const [imageSearch, setImageSearch] = useState('');
  const [deleteImageTarget, setDeleteImageTarget] = useState(null);
  const [pruningImages, setPruningImages] = useState(false);
  const [imageNotice, setImageNotice] = useState('');
  const [systemDf, setSystemDf] = useState(null);
  const [inspectedImage, setInspectedImage] = useState({
    id: '',
    tab: 'overview',
    details: null,
    loading: false
  });
  const [expandedImageLayer, setExpandedImageLayer] = useState(null);
  const [networks, setNetworks] = useState([]);
  const [networkStats, setNetworkStats] = useState({ total: 0, inUse: 0, unused: 0 });
  const [networkSearch, setNetworkSearch] = useState('');
  const [showCreateNetworkForm, setShowCreateNetworkForm] = useState(false);
  const [newNetworkForm, setNewNetworkForm] = useState({
    name: '',
    driver: 'bridge',
    subnet: '',
    gateway: '',
    internal: false,
    attachable: true
  });
  const [deleteNetworkTarget, setDeleteNetworkTarget] = useState(null);
  const [pruningNetworks, setPruningNetworks] = useState(false);
  const [networkNotice, setNetworkNotice] = useState('');
  const [inspectedNetwork, setInspectedNetwork] = useState({
    id: '',
    details: null,
    loading: false
  });
  const [assignContainerId, setAssignContainerId] = useState('');
  const [remoteHosts, setRemoteHosts] = useState([]);
  const [newRemoteForm, setNewRemoteForm] = useState({
    name: '',
    agentUrl: 'grpc://192.168.1.50:50051',
    agentToken: ''
  });
  const [testingRemoteId, setTestingRemoteId] = useState('');
  const [expandedRemote, setExpandedRemote] = useState({
    id: '',
    tab: 'containers',
    loading: false,
    containers: [],
    images: [],
    networks: []
  });
  const [nodeMode, setNodeMode] = useState({
    masterModeEnabled: false,
    agentModeEnabled: false,
    agentToken: ''
  });
  const [statsTolerance, setStatsTolerance] = useState({
    cpuPercent: '5',
    memoryMb: '10',
    networkKb: '100'
  });
  const [nativeCursors, setNativeCursors] = useState([]);
  const [logChannels, setLogChannels] = useState({
    app: false,
    docker: false,
    health: false,
    cron: false
  });
  const [nativeRetentionMode, setNativeRetentionMode] = useState('unlimited');
  const [nativeHistoricalComplete, setNativeHistoricalComplete] = useState(false);
  const [nativeStartDate, setNativeStartDate] = useState('');
  const [backups, setBackups] = useState([]);
  const [backupLabel, setBackupLabel] = useState('');
  const [importingBackup, setImportingBackup] = useState(false);
  const [restoreBackupTarget, setRestoreBackupTarget] = useState(null);
  const [deleteBackupTarget, setDeleteBackupTarget] = useState(null);
  const [settingsTick, setSettingsTick] = useState(() => Date.now());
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
  useEffect(() => {
    if (error) toast.error(error);
  }, [error, toast]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [deleteHostTarget, setDeleteHostTarget] = useState(null);
  const [newHostForm, setNewHostForm] = useState(createStandaloneHostForm);
  const [testingHost, setTestingHost] = useState(false);
  const [hostTestResult, setHostTestResult] = useState(null);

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
      const [hostsRes, usersRes, groupsRes, jobsRes, logFilesRes, remoteHostsRes, nodeModeRes, tolRes, cursorsRes, backupsRes] = await Promise.all([
        api.getHosts(),
        isAdmin ? api.getUsers() : Promise.resolve({ data: [] }),
        isAdmin ? api.getGroups() : Promise.resolve({ data: [] }),
        isAdmin ? api.getJobs() : Promise.resolve({ data: [] }),
        isAdmin || isAuditor ? api.getLogFiles() : Promise.resolve({ data: [] }),
        isAdmin || isAuditor ? api.getRemoteHosts().catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
        isAdmin || isAuditor
          ? api.getNodeModeConfig().catch(() => ({ data: { masterModeEnabled: false, agentModeEnabled: false, agentToken: '' } }))
          : Promise.resolve({ data: { masterModeEnabled: false, agentModeEnabled: false, agentToken: '' } }),
        isAdmin
          ? api.getStatsTolerance().catch(() => ({ data: null }))
          : Promise.resolve({ data: null }),
        isAdmin
          ? api.getNativeLogCursors().catch(() => ({ data: [] }))
          : Promise.resolve({ data: [] }),
        isAdmin
          ? api.getBackups().catch(() => ({ data: [] }))
          : Promise.resolve({ data: [] })
      ]);
      const fetchedHosts = hostsRes.data || [];
      setHosts(fetchedHosts);
      setUsers(usersRes.data || []);
      setGroups(groupsRes.data || []);
      setLogFiles(logFilesRes.data || []);
      setRemoteHosts(remoteHostsRes.data || []);
      setNativeCursors(cursorsRes?.data || []);
      setBackups(backupsRes?.data || []);
      if (cursorsRes?.retentionMode) setNativeRetentionMode(cursorsRes.retentionMode);
      setNativeHistoricalComplete(Boolean(cursorsRes?.historicalComplete));
      if (cursorsRes?.startFromDate && !nativeStartDate) {
        setNativeStartDate(cursorsRes.startFromDate);
      }
      if (nodeModeRes?.data) {
        setNodeMode(nodeModeRes.data);
      }
      if (tolRes?.data) {
        setStatsTolerance({
          cpuPercent: String(tolRes.data.cpuPercent ?? 5),
          memoryMb: String(tolRes.data.memoryMb ?? 10),
          networkKb: String(tolRes.data.networkKb ?? 100)
        });
      }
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
          const [cRes, imgRes, dfRes, netRes] = await Promise.all([
            api.getHostContainers(activeHost.id, { status: statusFilter }),
            api.getHostImages(activeHost.id).catch(() => ({
              data: [],
              stats: { total: 0, inUse: 0, unused: 0, totalSizeLabel: '0 MB' }
            })),
            api.getHostSystemDf(activeHost.id).catch(() => ({ data: null })),
            api.getHostNetworks(activeHost.id).catch(() => ({
              data: [],
              stats: { total: 0, inUse: 0, unused: 0 }
            }))
          ]);
          setContainers(cRes.data || []);
          setStats((prev) => ({ ...prev, ...(cRes.stats || { total: 0, running: 0, stopped: 0 }) }));
          setImages(imgRes.data || []);
          setImageStats(imgRes.stats || { total: 0, inUse: 0, unused: 0, totalSizeLabel: '0 MB' });
          setSystemDf(dfRes.data || null);
          setNetworks(netRes.data || []);
          setNetworkStats(netRes.stats || { total: 0, inUse: 0, unused: 0 });
        } catch {
          setContainers([]);
          setStats((prev) => ({ ...prev, total: 0, running: 0, stopped: 0 }));
          setImages([]);
          setImageStats({ total: 0, inUse: 0, unused: 0, totalSizeLabel: '0 MB' });
          setSystemDf(null);
          setNetworks([]);
          setNetworkStats({ total: 0, inUse: 0, unused: 0 });
        }
      } else {
        setContainers([]);
        setStats((prev) => ({ ...prev, total: 0, running: 0, stopped: 0 }));
        setImages([]);
        setImageStats({ total: 0, inUse: 0, unused: 0, totalSizeLabel: '0 MB' });
        setSystemDf(null);
        setNetworks([]);
        setNetworkStats({ total: 0, inUse: 0, unused: 0 });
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
  }, [statusFilter, selectedHostId]);

  useEffect(() => {
    if (!selectedHostId) return undefined;
    const tId = window.setTimeout(() => {
      api
        .getHostContainers(selectedHostId, { status: statusFilter, search })
        .then((cRes) => {
          setContainers(cRes.data || []);
          setStats((prev) => ({ ...prev, ...(cRes.stats || { total: 0, running: 0, stopped: 0 }) }));
        })
        .catch(() => {});
    }, 350);
    return () => window.clearTimeout(tId);
  }, [search, statusFilter, selectedHostId]);

  useEffect(() => {
    if (!selectedHostId) return undefined;
    const tId = window.setTimeout(() => {
      api
        .getHostImages(selectedHostId, { search: imageSearch })
        .then((imgRes) => {
          setImages(imgRes.data || []);
          setImageStats(imgRes.stats || { total: 0, inUse: 0, unused: 0, totalSizeLabel: '0 MB' });
        })
        .catch(() => {});
    }, 350);
    return () => window.clearTimeout(tId);
  }, [imageSearch, selectedHostId]);

  useEffect(() => {
    if (!selectedHostId) return undefined;
    const tId = window.setTimeout(() => {
      api
        .getHostNetworks(selectedHostId, { search: networkSearch })
        .then((netRes) => {
          setNetworks(netRes.data || []);
          setNetworkStats(netRes.stats || { total: 0, inUse: 0, unused: 0 });
        })
        .catch(() => {});
    }, 350);
    return () => window.clearTimeout(tId);
  }, [networkSearch, selectedHostId]);

  useEffect(() => {
    if (!isAdmin) return;
    api
      .getLogChannels()
      .then((res) => {
        if (res?.data) setLogChannels(res.data);
      })
      .catch(() => {});
  }, [isAdmin]);

  async function handleToggleLogChannel(channel) {
    try {
      const nextVal = !logChannels[channel];
      const res = await api.updateLogChannels({ [channel]: nextVal });
      if (res?.data) setLogChannels(res.data);
      toast.success(
        `Log ${channel.toUpperCase()} ${nextVal ? 'activado' : 'detenido'}`
      );
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if ((activeTab !== 'settings' && activeTab !== 'native-logs') || !isAdmin) return undefined;
    const tickTimer = window.setInterval(() => setSettingsTick(Date.now()), 1000);
    const timer = window.setInterval(() => {
      api
        .getNativeLogCursors()
        .then((res) => {
          setNativeCursors(res?.data || []);
          if (res?.retentionMode) setNativeRetentionMode(res.retentionMode);
          setNativeHistoricalComplete(Boolean(res?.historicalComplete));
        })
        .catch(() => {});
    }, 10000);
    return () => {
      window.clearInterval(tickTimer);
      window.clearInterval(timer);
    };
  }, [activeTab, isAdmin]);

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
            if (msg.hostTime) setHostTime(msg.hostTime);
          } else if (msg.type === 'host:time' && msg.hostTime) {
            setHostTime(msg.hostTime);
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
      setNewHostForm(createStandaloneHostForm());
      setHostTestResult(null);
      toast.success('Host Docker registrado correctamente');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleTestHost() {
    setTestingHost(true);
    setHostTestResult(null);
    try {
      const res = await api.testHost({ host: newHostForm.host });
      setHostTestResult({ ok: true, metrics: res.data });
      toast.success('Conexión verificada con Docker Engine');
    } catch (err) {
      setHostTestResult({ ok: false, error: err.message });
      toast.error(err.message);
    } finally {
      setTestingHost(false);
    }
  }

  async function handleHostConnection(id, action) {
    try {
      await api.hostConnection(id, action);
      toast.success(action === 'connect' ? 'Host conectado' : 'Host desconectado');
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
      toast.success('Host eliminado correctamente');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleConfirmDeleteImage() {
    if (!deleteImageTarget || !selectedHostId) return;
    try {
      await api.deleteHostImage(selectedHostId, deleteImageTarget.id, false);
      setDeleteImageTarget(null);
      toast.success('Imagen eliminada correctamente');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handlePruneImages() {
    if (!selectedHostId) return;
    setPruningImages(true);
    setImageNotice('');
    try {
      const res = await api.pruneHostImages(selectedHostId);
      const r = res.data || {};
      const msg = `${t('images.prunedMsg')} ${r.deleted || 0} (${r.reclaimedLabel || '0 B'})`;
      setImageNotice(msg);
      toast.success(msg);
      await loadData();
    } catch (err) {
      setError(err.message);
    } finally {
      setPruningImages(false);
    }
  }

  async function handleToggleInspectImage(img) {
    if (!selectedHostId) return;
    if (inspectedImage.id === img.id) {
      setInspectedImage({ id: '', tab: 'overview', details: null, loading: false });
      return;
    }
    setExpandedImageLayer(null);
    setInspectedImage({ id: img.id, tab: 'overview', details: null, loading: true });
    try {
      const res = await api.inspectHostImage(selectedHostId, img.id);
      setInspectedImage({
        id: img.id,
        tab: 'overview',
        details: res.data || null,
        loading: false
      });
    } catch (err) {
      setError(err.message);
      setInspectedImage({ id: '', tab: 'overview', details: null, loading: false });
    }
  }

  async function handleCreateNetwork(e) {
    e.preventDefault();
    if (!selectedHostId) return;
    try {
      await api.createHostNetwork(selectedHostId, newNetworkForm);
      setNewNetworkForm({
        name: '',
        driver: 'bridge',
        subnet: '',
        gateway: '',
        internal: false,
        attachable: true
      });
      setShowCreateNetworkForm(false);
      toast.success(`Red "${newNetworkForm.name}" creada correctamente`);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleConfirmDeleteNetwork() {
    if (!deleteNetworkTarget || !selectedHostId) return;
    try {
      await api.deleteHostNetwork(selectedHostId, deleteNetworkTarget.id);
      setDeleteNetworkTarget(null);
      toast.success('Red eliminada correctamente');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handlePruneNetworks() {
    if (!selectedHostId) return;
    setPruningNetworks(true);
    setNetworkNotice('');
    try {
      const res = await api.pruneHostNetworks(selectedHostId);
      const msg = `${t('networks.prunedMsg')} ${res.data?.deleted || 0}`;
      setNetworkNotice(msg);
      toast.success(msg);
      await loadData();
    } catch (err) {
      setError(err.message);
    } finally {
      setPruningNetworks(false);
    }
  }

  async function handleToggleInspectNetwork(net) {
    if (!selectedHostId) return;
    if (inspectedNetwork.id === net.id) {
      setInspectedNetwork({ id: '', details: null, loading: false });
      return;
    }
    setInspectedNetwork({ id: net.id, details: null, loading: true });
    try {
      const res = await api.inspectHostNetwork(selectedHostId, net.id);
      setInspectedNetwork({ id: net.id, details: res.data || null, loading: false });
      setAssignContainerId('');
    } catch (err) {
      setError(err.message);
      setInspectedNetwork({ id: '', details: null, loading: false });
    }
  }

  function handleDuplicateNetwork(net) {
    setNewNetworkForm({
      name: `${net.name}-copy`,
      driver: ['bridge', 'overlay', 'macvlan', 'ipvlan'].includes(net.driver)
        ? net.driver
        : 'bridge',
      subnet: '',
      gateway: '',
      internal: Boolean(net.internal),
      attachable: Boolean(net.attachable)
    });
    setShowCreateNetworkForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleConnectNetworkContainer(networkId) {
    if (!selectedHostId || !assignContainerId) return;
    try {
      await api.connectHostNetworkContainer(selectedHostId, networkId, assignContainerId);
      setAssignContainerId('');
      toast.success('Contenedor asignado a la red');
      const [inspectRes] = await Promise.all([
        api.inspectHostNetwork(selectedHostId, networkId),
        loadData()
      ]);
      setInspectedNetwork({ id: networkId, details: inspectRes.data || null, loading: false });
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDisconnectNetworkContainer(networkId, containerId) {
    if (!selectedHostId) return;
    try {
      await api.disconnectHostNetworkContainer(selectedHostId, networkId, containerId);
      toast.success('Contenedor desconectado de la red');
      const [inspectRes] = await Promise.all([
        api.inspectHostNetwork(selectedHostId, networkId),
        loadData()
      ]);
      setInspectedNetwork({ id: networkId, details: inspectRes.data || null, loading: false });
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleCreateRemoteHost(e) {
    e.preventDefault();
    try {
      const res = await api.createRemoteHost(newRemoteForm);
      setNewRemoteForm({ name: '', agentUrl: 'grpc://192.168.1.50:50051', agentToken: '' });
      toast.success(`Host remoto gRPC "${res.data?.name}" registrado`);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleToggleRemoteInspect(rh, tab = 'containers') {
    if (expandedRemote.id === rh.id && expandedRemote.tab === tab) {
      setExpandedRemote({ id: '', tab: 'containers', loading: false, containers: [], images: [], networks: [] });
      return;
    }
    setExpandedRemote((prev) => ({ ...prev, id: rh.id, tab, loading: true }));
    try {
      const [cRes, iRes, nRes] = await Promise.all([
        api.getRemoteHostContainers(rh.id).catch(() => ({ data: [] })),
        api.getRemoteHostImages(rh.id).catch(() => ({ data: [] })),
        api.getRemoteHostNetworks(rh.id).catch(() => ({ data: [] }))
      ]);
      setExpandedRemote({
        id: rh.id,
        tab,
        loading: false,
        containers: cRes.data || [],
        images: iRes.data || [],
        networks: nRes.data || []
      });
    } catch (err) {
      setError(err.message);
      setExpandedRemote({ id: '', tab: 'containers', loading: false, containers: [], images: [], networks: [] });
    }
  }

  async function handleRemoteContainerAction(rhId, containerId, action) {
    try {
      await api.remoteHostContainerAction(rhId, containerId, action);
      toast.success(`gRPC: "${action}" ejecutado en contenedor remoto`);
      const cRes = await api.getRemoteHostContainers(rhId);
      setExpandedRemote((prev) => ({ ...prev, containers: cRes.data || [] }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleTestRemoteHost(id) {
    setTestingRemoteId(id);
    try {
      const res = await api.testRemoteHost(id);
      toast.success(`Agente "${res.data?.name}" conectado (Docker ${res.data?.metrics?.dockerVersion || ''})`);
      await loadData();
    } catch (err) {
      setError(err.message);
      await loadData();
    } finally {
      setTestingRemoteId('');
    }
  }

  async function handleCreateBackup(e) {
    e.preventDefault();
    try {
      const res = await api.createBackup(backupLabel);
      setBackupLabel('');
      toast.success(`Punto de backup guardado: ${res.data?.fileName}`);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleConfirmRestoreBackup() {
    if (!restoreBackupTarget) return;
    try {
      await api.restoreBackup(restoreBackupTarget.fileName);
      toast.success(`Configuración restaurada desde ${restoreBackupTarget.fileName}`);
      setRestoreBackupTarget(null);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleConfirmDeleteBackup() {
    if (!deleteBackupTarget) return;
    try {
      await api.deleteBackup(deleteBackupTarget.fileName);
      toast.success(`Backup eliminado: ${deleteBackupTarget.fileName}`);
      setDeleteBackupTarget(null);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleImportBackupFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingBackup(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await api.importBackup(parsed);
      toast.success(`Configuración importada correctamente desde ${file.name}`);
      await loadData();
    } catch (err) {
      setError(err.message || 'Error importando archivo JSON');
    } finally {
      setImportingBackup(false);
    }
  }

  async function handleUpdateNativeRetention(mode) {
    try {
      const res = await api.updateNativeLogRetention(mode);
      if (res.data?.mode) setNativeRetentionMode(res.data.mode);
      toast.success(
        mode === 'unlimited'
          ? 'Logs nativos configurados sin límite (conservar todo)'
          : 'Logs nativos configurados en modo rotativo por días'
      );
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSaveStatsTolerance(e) {
    e.preventDefault();
    try {
      const res = await api.updateStatsTolerance({
        cpuPercent: Number(statsTolerance.cpuPercent || 0),
        memoryMb: Number(statsTolerance.memoryMb || 0),
        networkKb: Number(statsTolerance.networkKb || 0)
      });
      if (res.data) {
        setStatsTolerance({
          cpuPercent: String(res.data.cpuPercent),
          memoryMb: String(res.data.memoryMb),
          networkKb: String(res.data.networkKb)
        });
      }
      toast.success('Tolerancias de docker stats guardadas');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleUpdateNodeMode(patch) {
    try {
      const res = await api.updateNodeModeConfig(patch);
      if (res.data) {
        setNodeMode(res.data);
        if (!res.data.masterModeEnabled && activeTab === 'remote-hosts') {
          setActiveTab('hosts');
        }
      }
      toast.success('Configuración de modo de nodo actualizada');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteRemoteHost(id) {
    try {
      await api.deleteRemoteHost(id);
      toast.success('Host remoto eliminado');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAction(id, action) {
    if (!selectedHostId) return;
    try {
      await api.hostContainerAction(selectedHostId, id, action);
      toast.success(`Acción "${action}" ejecutada correctamente`);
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

  async function handleDownloadArchive(url, fallbackName) {
    try {
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'No se pudo descargar el archivo');
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const match = cd.match(/filename="([^"]+)"/);
      const fileName = match ? match[1] : fallbackName;
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
      toast.success(`Descargado: ${fileName}`);
    } catch (err) {
      toast.error(err.message);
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

        <nav className="p-4 space-y-1">
          <div className="px-3.5 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            {t('nav.secInfra')}
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveTab('hosts');
              setMobileMenuOpen(false);
            }}
            className={`w-full px-3.5 py-2 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition cursor-pointer ${activeTab === 'hosts'
              ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
              : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
              }`}
          >
            <ServerIcon className="w-4 h-4" />
            <span>{t('nav.hosts')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('containers');
              setMobileMenuOpen(false);
            }}
            className={`w-full px-3.5 py-2 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition cursor-pointer ${activeTab === 'containers'
              ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
              : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
              }`}
          >
            <CubeIcon className="w-4 h-4" />
            <span>{t('nav.containers')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('stacks');
              setMobileMenuOpen(false);
            }}
            className={`w-full px-3.5 py-2 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition cursor-pointer ${activeTab === 'stacks'
              ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
              : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
              }`}
          >
            <LayersIcon className="w-4 h-4" />
            <span>{t('nav.stacks')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('images');
              setMobileMenuOpen(false);
            }}
            className={`w-full px-3.5 py-2 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition cursor-pointer ${activeTab === 'images'
              ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
              : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
              }`}
          >
            <LayersIcon className="w-4 h-4" />
            <span>{t('nav.images')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('networks');
              setMobileMenuOpen(false);
            }}
            className={`w-full px-3.5 py-2 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition cursor-pointer ${activeTab === 'networks'
              ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
              : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
              }`}
          >
            <NetworkIcon className="w-4 h-4" />
            <span>{t('nav.networks')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('workspace');
              setMobileMenuOpen(false);
            }}
            className={`w-full px-3.5 py-2 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition cursor-pointer ${activeTab === 'workspace'
              ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
              : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
              }`}
          >
            <TerminalIcon className="w-4 h-4" />
            <span>{t('nav.workspace')}</span>
          </button>

          <div className="pt-3 mt-2 border-t border-yellow-100 dark:border-slate-800 space-y-1">
            <div className="px-3.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {t('nav.secObs')}
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveTab('monitor');
                setMobileMenuOpen(false);
              }}
              className={`w-full px-3.5 py-2 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition cursor-pointer ${activeTab === 'monitor'
                ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
                }`}
            >
              <ActivityIcon className="w-4 h-4" />
              <span>{t('nav.monitor')}</span>
            </button>

            {(isAdmin || isAuditor) && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('tools');
                  setMobileMenuOpen(false);
                }}
                className={`w-full px-3.5 py-2 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition cursor-pointer ${activeTab === 'tools'
                  ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
                  }`}
              >
                <FileTextIcon className="w-4 h-4" />
                <span>{t('nav.tools')}</span>
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('native-logs');
                  setMobileMenuOpen(false);
                }}
                className={`w-full px-3.5 py-2 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition cursor-pointer ${activeTab === 'native-logs'
                  ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
                  }`}
              >
                <TerminalIcon className="w-4 h-4" />
                <span>{t('nav.nativeLogs')}</span>
              </button>
            )}
          </div>

          {isAdmin && (
            <div className="pt-3 mt-2 border-t border-yellow-100 dark:border-slate-800 space-y-1">
              <div className="px-3.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {t('nav.secAdmin')}
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('users');
                  setMobileMenuOpen(false);
                }}
                className={`w-full px-3.5 py-2 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition cursor-pointer ${activeTab === 'users'
                  ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
                  }`}
              >
                <UsersIcon className="w-4 h-4" />
                <span>{t('nav.users')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('settings');
                  setMobileMenuOpen(false);
                }}
                className={`w-full px-3.5 py-2 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition cursor-pointer ${activeTab === 'settings'
                  ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
                  }`}
              >
                <SettingsIcon className="w-4 h-4" />
                <span>{t('nav.settings')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('node-mode');
                  setMobileMenuOpen(false);
                }}
                className={`w-full px-3.5 py-2 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition cursor-pointer ${activeTab === 'node-mode'
                  ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
                  }`}
              >
                <WrenchIcon className="w-4 h-4" />
                <span>{t('nav.nodeMode')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('secrets');
                  setMobileMenuOpen(false);
                }}
                className={`w-full px-3.5 py-2 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition cursor-pointer ${activeTab === 'secrets'
                  ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
                  }`}
              >
                <LockIcon className="w-4 h-4" />
                <span>{t('nav.secrets')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('backup');
                  setMobileMenuOpen(false);
                }}
                className={`w-full px-3.5 py-2 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition cursor-pointer ${activeTab === 'backup'
                  ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
                  }`}
              >
                <DownloadIcon className="w-4 h-4" />
                <span>{t('nav.backup')}</span>
              </button>
            </div>
          )}

          {(isAdmin || isAuditor) && nodeMode.masterModeEnabled && (
            <div className="pt-3 mt-2 border-t border-yellow-100 dark:border-slate-800 space-y-1">
              <div className="px-3.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {t('nav.remoteSection')}
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('remote-hosts');
                  setMobileMenuOpen(false);
                }}
                className={`w-full px-3.5 py-2 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition cursor-pointer ${activeTab === 'remote-hosts'
                  ? 'bg-yellow-100 dark:bg-yellow-400/15 text-slate-900 dark:text-yellow-300'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-slate-800'
                  }`}
              >
                <ServerIcon className="w-4 h-4" />
                <span>{t('nav.remoteHosts')}</span>
              </button>
            </div>
          )}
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
        : activeTab === 'stacks'
          ? t('stacks.title')
          : activeTab === 'monitor'
          ? t('nav.monitor')
          : activeTab === 'images'
          ? t('images.title')
          : activeTab === 'networks'
            ? t('networks.title')
            : activeTab === 'workspace'
              ? t('workspace.title')
              : activeTab === 'users'
              ? t('users.title')
              : activeTab === 'tools'
                ? t('tools.title')
                : activeTab === 'remote-hosts'
                  ? t('nav.remoteHosts')
                  : activeTab === 'native-logs'
                    ? t('nativeLogs.title')
                    : activeTab === 'node-mode'
                      ? t('nodeMode.title')
                      : activeTab === 'secrets'
                        ? t('secrets.title')
                        : activeTab === 'backup'
                          ? t('backup.title')
                          : t('nav.settings');

  const headerSubtitle =
    activeTab === 'hosts'
      ? t('hosts.subtitle')
      : activeTab === 'containers'
        ? t('containers.subtitle')
        : activeTab === 'stacks'
          ? t('stacks.subtitle')
          : activeTab === 'monitor'
          ? t('monitor.subtitle')
          : activeTab === 'images'
          ? t('images.subtitle')
          : activeTab === 'networks'
            ? t('networks.subtitle')
            : activeTab === 'workspace'
              ? t('workspace.subtitle')
              : activeTab === 'users'
              ? t('users.subtitle')
              : activeTab === 'tools'
                ? t('tools.subtitle')
                : activeTab === 'remote-hosts'
                  ? t('nodeMode.masterDesc')
                  : activeTab === 'native-logs'
                    ? t('nativeLogs.subtitle')
                    : activeTab === 'node-mode'
                      ? t('nodeMode.subtitle')
                      : activeTab === 'secrets'
                        ? t('secrets.subtitle')
                        : activeTab === 'backup'
                          ? t('backup.subtitle')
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
      <main className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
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
            {activeTab === 'containers' && isAdmin ? (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                title={`${t('containers.newShort').replace('+ ', '')}${t('containers.newLong')}`}
                aria-label={`${t('containers.newShort').replace('+ ', '')}${t('containers.newLong')}`}
                className="p-1.5 text-yellow-500 hover:text-yellow-400 transition cursor-pointer"
              >
                <PlusIcon className="w-5 h-5" />
              </button>
            ) : activeTab === 'users' && isAdmin ? (
              <button
                type="button"
                onClick={() => setShowCreateUserModal(true)}
                title={`${t('users.newShort').replace('+ ', '')}${t('users.newLong')}`}
                aria-label={`${t('users.newShort').replace('+ ', '')}${t('users.newLong')}`}
                className="p-1.5 text-yellow-500 hover:text-yellow-400 transition cursor-pointer"
              >
                <PlusIcon className="w-5 h-5" />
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
                title={t('common.close')}
                aria-label={t('common.close')}
                className="shrink-0 p-1 text-red-500 hover:text-red-400 cursor-pointer"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeTab === 'hosts' ? (
            <>
              {!loading && hosts.length === 0 ? (
                isAdmin ? (
                  <section className="w-full bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 shadow-xs overflow-hidden">
                    <div className="bg-yellow-400 px-6 py-4 flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-white/80 text-slate-900 flex items-center justify-center shrink-0">
                        <ServerIcon className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-base sm:text-lg font-bold text-slate-900">
                          {t('hosts.modalTitle')}
                        </h3>
                        <p className="text-xs font-medium text-slate-800/80">
                          {t('hosts.modalSubtitle')}
                        </p>
                      </div>
                    </div>
                    <form onSubmit={handleCreateHost} className="p-6 space-y-5">
                      <div>
                        <FieldLabel
                          label={t('hosts.fieldName')}
                          required
                          help={t('hosts.helpName')}
                        />
                        <input
                          type="text"
                          readOnly
                          value={newHostForm.name}
                          className={`${inputClass} opacity-80 cursor-not-allowed`}
                        />
                      </div>

                      <div>
                        <FieldLabel
                          label={t('hosts.fieldHost')}
                          required
                          help={t('hosts.helpHost')}
                        />
                        <input
                          type="text"
                          required
                          minLength={2}
                          value={newHostForm.host}
                          onChange={(e) =>
                            setNewHostForm({ ...newHostForm, host: e.target.value })
                          }
                          placeholder="/var/run/docker.sock"
                          className={inputClass}
                        />
                      </div>

                      <div className="rounded-xl bg-yellow-50 dark:bg-yellow-400/10 border border-yellow-200 dark:border-yellow-500/30 px-4 py-3 text-xs text-slate-700 dark:text-yellow-200 leading-relaxed">
                        {t('hosts.standaloneNotice')}
                      </div>

                      {hostTestResult && (
                        <div
                          className={`rounded-xl px-4 py-3 text-xs border ${
                            hostTestResult.ok
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                          }`}
                        >
                          {hostTestResult.ok ? (
                            <div className="space-y-1">
                              <p className="font-bold">✓ {t('hosts.testSuccess')}</p>
                              {hostTestResult.metrics && (
                                <p className="font-mono text-[11px] opacity-90">
                                  Docker {hostTestResult.metrics.dockerVersion || '-'} ·{' '}
                                  {hostTestResult.metrics.cpus || 0} CPU ·{' '}
                                  {hostTestResult.metrics.memoryGb || 0} GB RAM ·{' '}
                                  {hostTestResult.metrics.containersTotal || 0}{' '}
                                  {t('hosts.colContainers').toLowerCase()}
                                </p>
                              )}
                            </div>
                          ) : (
                            <p className="font-semibold">
                              ✕ {t('hosts.testError')}: {hostTestResult.error}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-yellow-100 dark:border-slate-800">
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          <span className="text-red-500 font-bold">*</span>{' '}
                          {t('common.requiredFields')}
                        </p>
                        <div className="flex flex-col-reverse sm:flex-row gap-2">
                          <button
                            type="button"
                            disabled={testingHost}
                            onClick={handleTestHost}
                            className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-yellow-300 dark:border-slate-700 bg-yellow-50 dark:bg-slate-800 hover:bg-yellow-100 dark:hover:bg-slate-700 text-slate-800 dark:text-yellow-300 text-sm font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
                          >
                            <LinkIcon className="w-4 h-4" />
                            {testingHost ? t('hosts.testingBtn') : t('hosts.testBtn')}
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
                  </section>
                ) : (
                  <section className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-yellow-300 dark:border-slate-700 p-8 sm:p-12 text-center space-y-3">
                    <div className="w-12 h-12 mx-auto rounded-2xl bg-yellow-100 dark:bg-slate-800 text-yellow-700 dark:text-yellow-400 flex items-center justify-center">
                      <ServerIcon className="w-6 h-6" />
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                      {t('hosts.emptyTitle')}
                    </h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      {t('hosts.emptyDesc')}
                    </p>
                  </section>
                )
              ) : (
                <section className="w-full space-y-4">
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
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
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
                              <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 border border-slate-100 dark:border-slate-700/60">
                                <span className="text-[11px] font-semibold uppercase text-slate-500 dark:text-slate-400 block">
                                  {t('hosts.hostDateTime')}
                                </span>
                                {hostTime ? (
                                  <div className="mt-0.5">
                                    <span className="text-lg font-black font-mono text-slate-900 dark:text-white block leading-tight">
                                      {hostTime.time}
                                    </span>
                                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                      {hostTime.date} · {hostTime.gmt} ({hostTime.timezone})
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-sm font-mono text-slate-400">--:--:--</span>
                                )}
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

                        <div className="flex items-center gap-3 shrink-0">
                          {h.status === 'connected' && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedHostId(h.id);
                                setActiveTab('containers');
                              }}
                              title={t('hosts.viewContainers')}
                              aria-label={t('hosts.viewContainers')}
                              className="p-1 text-yellow-500 hover:text-yellow-400 transition cursor-pointer"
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
                              className="p-1 text-slate-500 dark:text-slate-400 hover:text-yellow-500 transition cursor-pointer"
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
                                  className="p-1 text-amber-500 hover:text-amber-400 transition cursor-pointer"
                                >
                                  <UnlinkIcon className="w-4 h-4" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleHostConnection(h.id, 'connect')}
                                  title={t('hosts.connect')}
                                  aria-label={t('hosts.connect')}
                                  className="p-1 text-emerald-500 hover:text-emerald-400 transition cursor-pointer"
                                >
                                  <LinkIcon className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setDeleteHostTarget(h)}
                                title={t('common.delete')}
                                aria-label={t('common.delete')}
                                className="p-1 text-red-500 hover:text-red-400 transition cursor-pointer"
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
          ) : activeTab === 'stacks' ? (
            <StacksManager hostId={selectedHostId} isAdmin={isAdmin} onChanged={loadData} />
          ) : activeTab === 'workspace' ? (
            <MultiPanelWorkspace
              hostId={selectedHostId}
              containers={containers}
              readOnly={isAuditor}
            />
          ) : activeTab === 'monitor' ? (
            <LiveStatsMonitor hostId={selectedHostId} />
          ) : activeTab === 'images' ? (
            <>
              <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 shadow-xs">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {t('images.total')}
                  </p>
                  <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                    {imageStats.total}
                  </p>
                </div>
                <div className="bg-yellow-400 rounded-2xl border border-yellow-300 p-4 shadow-xs">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-800">
                    {t('images.inUse')}
                  </p>
                  <p className="text-2xl font-black text-slate-900 mt-1">{imageStats.inUse}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 shadow-xs">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {t('images.unused')}
                  </p>
                  <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                    {imageStats.unused}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 shadow-xs">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {t('images.totalSize')}
                  </p>
                  <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                    {imageStats.totalSizeLabel}
                  </p>
                </div>
              </section>

              {systemDf && (
                <section className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 shadow-xs">
                  <div className="flex items-center justify-between mb-2.5">
                    <span className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                      docker system df
                    </span>
                  </div>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 p-3 border border-slate-100 dark:border-slate-700/60">
                      <p className="text-slate-500 dark:text-slate-400 font-semibold">
                        Imágenes ({systemDf.images.total} · {systemDf.images.active} activas)
                      </p>
                      <p className="text-sm font-black font-mono text-slate-900 dark:text-white mt-0.5">
                        {systemDf.images.sizeLabel}
                      </p>
                      <p className="text-[11px] text-amber-600 dark:text-yellow-400 font-mono">
                        Recuperable: {systemDf.images.reclaimableLabel}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 p-3 border border-slate-100 dark:border-slate-700/60">
                      <p className="text-slate-500 dark:text-slate-400 font-semibold">
                        Contenedores ({systemDf.containers.total} · {systemDf.containers.active} activos)
                      </p>
                      <p className="text-sm font-black font-mono text-slate-900 dark:text-white mt-0.5">
                        {systemDf.containers.sizeLabel}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 p-3 border border-slate-100 dark:border-slate-700/60">
                      <p className="text-slate-500 dark:text-slate-400 font-semibold">
                        Volúmenes ({systemDf.volumes.total} · {systemDf.volumes.active} activos)
                      </p>
                      <p className="text-sm font-black font-mono text-slate-900 dark:text-white mt-0.5">
                        {systemDf.volumes.sizeLabel}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 p-3 border border-slate-100 dark:border-slate-700/60">
                      <p className="text-slate-500 dark:text-slate-400 font-semibold">
                        Build Cache ({systemDf.buildCache.total})
                      </p>
                      <p className="text-sm font-black font-mono text-slate-900 dark:text-white mt-0.5">
                        {systemDf.buildCache.sizeLabel}
                      </p>
                      <p className="text-[11px] text-amber-600 dark:text-yellow-400 font-mono">
                        Recuperable: {systemDf.buildCache.reclaimableLabel}
                      </p>
                    </div>
                  </div>
                </section>
              )}

              {imageNotice && (
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
                  <span>{imageNotice}</span>
                  <button
                    type="button"
                    onClick={() => setImageNotice('')}
                    title={t('common.close')}
                    aria-label={t('common.close')}
                    className="p-1 text-emerald-600 dark:text-emerald-400 hover:text-emerald-500 cursor-pointer"
                  >
                    <CloseIcon className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <section className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="relative flex-1">
                  <SearchIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={imageSearch}
                    onChange={(e) => setImageSearch(e.target.value)}
                    placeholder={t('images.searchPlaceholder')}
                    className="w-full rounded-xl border border-yellow-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-yellow-400"
                  />
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={loadData}
                    title={t('inspector.refresh')}
                    aria-label={t('inspector.refresh')}
                    className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-yellow-500 transition cursor-pointer"
                  >
                    <RefreshIcon className="w-4 h-4" />
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={pruningImages}
                      onClick={handlePruneImages}
                      title={pruningImages ? t('images.pruningBtn') : t('images.pruneBtn')}
                      aria-label={t('images.pruneBtn')}
                      className="p-1.5 text-amber-500 hover:text-red-500 transition cursor-pointer disabled:opacity-40"
                    >
                      <TrashIcon className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </section>

              {/* Mobile Images Cards */}
              <section className="space-y-3 md:hidden">
                {images.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                    {t('images.empty')}
                  </div>
                ) : (
                  images.map((img) => (
                    <div
                      key={img.id}
                      className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 shadow-xs space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-sm text-slate-900 dark:text-white truncate">
                            {img.dangling ? `<none> (${img.shortId})` : img.repository}
                          </p>
                          <p className="font-mono text-[11px] text-slate-400">
                            {img.tag} · sha256:{img.shortId} · {img.sizeLabel}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            img.inUse
                              ? 'bg-yellow-400 text-slate-900'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {img.inUse ? `${t('images.inUse')} (${img.containersCount})` : t('images.unused')}
                        </span>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-yellow-100 dark:border-slate-800">
                        <span className="font-mono text-[11px] text-slate-400">
                          {img.created ? new Date(img.created).toLocaleDateString() : '—'}
                        </span>
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleInspectImage(img)}
                            className="p-1 text-slate-500 hover:text-yellow-500 cursor-pointer"
                          >
                            <EyeIcon className="w-4 h-4" />
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              disabled={img.inUse}
                              onClick={() => setDeleteImageTarget(img)}
                              className={`p-1 ${
                                img.inUse ? 'text-slate-300 dark:text-slate-600' : 'text-red-500 cursor-pointer'
                              }`}
                            >
                              <TrashIcon className="w-4 h-4" />
                            </button>
                          )}
                        </div>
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
                        <th className="px-4 py-3">{t('images.colRepo')}</th>
                        <th className="px-4 py-3">{t('images.colTag')}</th>
                        <th className="px-4 py-3">{t('images.colId')}</th>
                        <th className="px-4 py-3">{t('images.colSize')}</th>
                        <th className="px-4 py-3">{t('images.colStatus')}</th>
                        <th className="px-4 py-3">{t('images.colCreated')}</th>
                        <th className="px-4 py-3 text-right">{t('common.actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-yellow-100 dark:divide-slate-800 text-sm">
                      {images.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="px-5 py-8 text-center text-slate-500 dark:text-slate-400"
                          >
                            {t('images.empty')}
                          </td>
                        </tr>
                      ) : (
                        images.map((img) => {
                          const isInspectedImg = inspectedImage.id === img.id;
                          return (
                            <React.Fragment key={img.id}>
                              <tr className="hover:bg-yellow-50/40 dark:hover:bg-slate-800/50 transition">
                                <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                                  <div className="flex items-start gap-2">
                                    <LayersIcon className="w-4 h-4 text-yellow-500 shrink-0 mt-0.5" />
                                    <div className="min-w-0">
                                      <span className="block truncate max-w-xs">
                                        {img.dangling ? `<none> (${img.shortId})` : img.repository}
                                      </span>
                                      <span className="block font-mono text-[11px] font-normal text-slate-400 dark:text-slate-500 truncate max-w-xs">
                                        sha256:{img.shortId}
                                      </span>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-xs">
                                    {img.tag}
                                  </span>
                                </td>
                                <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                                  {img.shortId}
                                </td>
                                <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                                  {img.sizeLabel}
                                </td>
                                <td className="px-4 py-3">
                                  <div className="flex flex-col items-start gap-1">
                                    <span
                                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                        img.inUse
                                          ? 'bg-yellow-400 text-slate-900'
                                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                                      }`}
                                    >
                                      {img.inUse
                                        ? `${t('images.inUse')} (${img.containersCount})`
                                        : t('images.unused')}
                                    </span>
                                    {img.inUse &&
                                      Array.isArray(img.containers) &&
                                      img.containers.length > 0 && (
                                        <div className="flex flex-wrap gap-1">
                                          {img.containers.map((c, idx) => (
                                            <span
                                              key={`${img.id}-c-${idx}`}
                                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-300"
                                            >
                                              <span
                                                className={`w-1.5 h-1.5 rounded-full ${
                                                  c.state === 'running'
                                                    ? 'bg-emerald-500'
                                                    : 'bg-slate-400'
                                                }`}
                                              />
                                              {c.name}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 font-mono">
                                  {img.created ? new Date(img.created).toLocaleDateString() : '—'}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleInspectImage(img)}
                                      title={t('containers.inspect')}
                                      aria-label={t('containers.inspect')}
                                      className={`p-1 transition cursor-pointer ${
                                        isInspectedImg
                                          ? 'text-yellow-500'
                                          : 'text-slate-500 dark:text-slate-400 hover:text-yellow-500 dark:hover:text-yellow-400'
                                      }`}
                                    >
                                      <EyeIcon className="w-4 h-4" />
                                    </button>
                                    {isAdmin && (
                                      <button
                                        type="button"
                                        disabled={img.inUse}
                                        onClick={() => setDeleteImageTarget(img)}
                                        title={img.inUse ? t('images.inUse') : t('common.delete')}
                                        aria-label={t('common.delete')}
                                        className={`p-1 transition ${
                                          img.inUse
                                            ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                                            : 'text-red-500 hover:text-red-600 dark:text-red-400 dark:hover:text-red-300 cursor-pointer'
                                        }`}
                                      >
                                        <TrashIcon className="w-4 h-4" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                              {isInspectedImg && (
                                <tr>
                                  <td
                                    colSpan={7}
                                    className="p-4 bg-yellow-50/40 dark:bg-slate-950/60 border-t border-yellow-100 dark:border-slate-800"
                                  >
                                    {inspectedImage.loading ? (
                                      <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                                        Inspeccionando imagen...
                                      </p>
                                    ) : inspectedImage.details ? (
                                      <div className="space-y-4">
                                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-yellow-200 dark:border-slate-800 pb-3">
                                          <div className="flex items-center gap-1.5">
                                            {[
                                              { id: 'overview', label: 'Resumen' },
                                              {
                                                id: 'layers',
                                                label: `Capas (${inspectedImage.details.history.length})`
                                              },
                                              {
                                                id: 'digests',
                                                label: `RootFS (${inspectedImage.details.layers.length})`
                                              }
                                            ].map((tabItem) => (
                                              <button
                                                key={tabItem.id}
                                                type="button"
                                                onClick={() =>
                                                  setInspectedImage((prev) => ({
                                                    ...prev,
                                                    tab: tabItem.id
                                                  }))
                                                }
                                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                                                  inspectedImage.tab === tabItem.id
                                                    ? 'bg-yellow-400 text-slate-900'
                                                    : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-100 dark:hover:bg-slate-800'
                                                }`}
                                              >
                                                {tabItem.label}
                                              </button>
                                            ))}
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setInspectedImage({
                                                id: '',
                                                tab: 'overview',
                                                details: null,
                                                loading: false
                                              })
                                            }
                                            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                                          >
                                            <CloseIcon className="w-4 h-4" />
                                          </button>
                                        </div>

                                        {inspectedImage.tab === 'overview' && (
                                          <div className="space-y-4">
                                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                                              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
                                                <span className="text-[11px] uppercase font-bold text-slate-400 block">
                                                  ID de la imagen
                                                </span>
                                                <span className="font-mono text-slate-800 dark:text-slate-200 break-all">
                                                  {inspectedImage.details.id}
                                                </span>
                                              </div>
                                              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
                                                <span className="text-[11px] uppercase font-bold text-slate-400 block">
                                                  Fecha de creación
                                                </span>
                                                <span className="font-mono text-slate-800 dark:text-slate-200">
                                                  {inspectedImage.details.created
                                                    ? new Date(
                                                        inspectedImage.details.created
                                                      ).toLocaleString()
                                                    : '—'}
                                                </span>
                                              </div>
                                              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
                                                <span className="text-[11px] uppercase font-bold text-slate-400 block">
                                                  Tamaño / Arquitectura / SO
                                                </span>
                                                <span className="font-mono text-slate-800 dark:text-slate-200">
                                                  {inspectedImage.details.sizeLabel} ·{' '}
                                                  {inspectedImage.details.architecture} ·{' '}
                                                  {inspectedImage.details.os}
                                                </span>
                                              </div>
                                              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
                                                <span className="text-[11px] uppercase font-bold text-slate-400 block">
                                                  Entrypoint
                                                </span>
                                                <span className="font-mono text-slate-800 dark:text-slate-200 break-all">
                                                  {inspectedImage.details.entrypoint.length > 0
                                                    ? inspectedImage.details.entrypoint.join(' ')
                                                    : '—'}
                                                </span>
                                              </div>
                                              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
                                                <span className="text-[11px] uppercase font-bold text-slate-400 block">
                                                  Comando de inicio (CMD)
                                                </span>
                                                <span className="font-mono text-slate-800 dark:text-slate-200 break-all">
                                                  {inspectedImage.details.cmd.length > 0
                                                    ? inspectedImage.details.cmd.join(' ')
                                                    : '—'}
                                                </span>
                                              </div>
                                              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
                                                <span className="text-[11px] uppercase font-bold text-slate-400 block">
                                                  Puertos expuestos / Volúmenes
                                                </span>
                                                <span className="font-mono text-slate-800 dark:text-slate-200 block">
                                                  Puertos:{' '}
                                                  {inspectedImage.details.exposedPorts.length > 0
                                                    ? inspectedImage.details.exposedPorts.join(', ')
                                                    : '—'}
                                                </span>
                                                <span className="font-mono text-slate-600 dark:text-slate-400 block mt-0.5">
                                                  Volúmenes:{' '}
                                                  {inspectedImage.details.volumes.length > 0
                                                    ? inspectedImage.details.volumes.join(', ')
                                                    : '—'}
                                                </span>
                                              </div>
                                            </div>

                                            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
                                              <span className="text-[11px] uppercase font-bold text-slate-400 block mb-2">
                                                Variables de entorno ({inspectedImage.details.env.length})
                                              </span>
                                              {inspectedImage.details.env.length === 0 ? (
                                                <p className="text-xs text-slate-400">—</p>
                                              ) : (
                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 font-mono text-[11px]">
                                                  {inspectedImage.details.env.map((e, i) => (
                                                    <div
                                                      key={i}
                                                      className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 break-all"
                                                    >
                                                      {e}
                                                    </div>
                                                  ))}
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                        )}

                                        {inspectedImage.tab === 'layers' && (
                                          <div className="space-y-3">
                                            {/* Layer Legend */}
                                            <div className="rounded-xl bg-yellow-50/70 dark:bg-slate-900 border border-yellow-200 dark:border-slate-800 p-3.5 space-y-2 text-xs">
                                              <p className="font-bold text-slate-800 dark:text-yellow-300">
                                                {t('inspector.layerLegendTitle')}
                                              </p>
                                              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                                                <div>
                                                  <span className="inline-block px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-700 dark:text-sky-300 font-mono font-bold mr-1.5">
                                                    RUN
                                                  </span>
                                                  {t('inspector.legendRun')}
                                                </div>
                                                <div>
                                                  <span className="inline-block px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-700 dark:text-violet-300 font-mono font-bold mr-1.5">
                                                    COPY / ADD
                                                  </span>
                                                  {t('inspector.legendCopy')}
                                                </div>
                                                <div>
                                                  <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-mono font-bold mr-1.5">
                                                    ENV / WORKDIR
                                                  </span>
                                                  {t('inspector.legendEnv')}
                                                </div>
                                                <div>
                                                  <span className="inline-block px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 font-mono font-bold mr-1.5">
                                                    CMD / ENTRYPOINT
                                                  </span>
                                                  {t('inspector.legendCmd')}
                                                </div>
                                                <div className="md:col-span-2">
                                                  <span className="inline-block px-1.5 py-0.5 rounded bg-red-500/20 text-red-600 dark:text-red-300 font-bold mr-1.5">
                                                    Large
                                                  </span>
                                                  {t('inspector.legendLarge')}
                                                </div>
                                              </div>
                                            </div>

                                            {/* Visual Layer Stack */}
                                            <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 p-3.5 space-y-2">
                                              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                                {t('inspector.layerStackTitle')}
                                              </p>
                                              <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1">
                                                {(() => {
                                                  const maxBytes = Math.max(
                                                    1,
                                                    ...inspectedImage.details.history.map(
                                                      (h) => h.sizeBytes || 0
                                                    )
                                                  );
                                                  return inspectedImage.details.history.map(
                                                    (layer, idx) => {
                                                      const layerIdx = layer.index || idx + 1;
                                                      const isOpen =
                                                        expandedImageLayer === layerIdx;
                                                      const pct =
                                                        layer.sizeBytes > 0
                                                          ? Math.max(
                                                              8,
                                                              Math.round(
                                                                (layer.sizeBytes / maxBytes) * 100
                                                              )
                                                            )
                                                          : 12;
                                                      const barColor =
                                                        layer.instruction === 'RUN'
                                                          ? 'bg-sky-500'
                                                          : layer.instruction === 'COPY' ||
                                                              layer.instruction === 'ADD'
                                                            ? 'bg-violet-500'
                                                            : layer.instruction === 'CMD' ||
                                                                layer.instruction === 'ENTRYPOINT'
                                                              ? 'bg-amber-500'
                                                              : 'bg-emerald-500';

                                                      return (
                                                        <div
                                                          key={layerIdx}
                                                          className="rounded-xl border border-slate-100 dark:border-slate-800 overflow-hidden"
                                                        >
                                                          <button
                                                            type="button"
                                                            onClick={() =>
                                                              setExpandedImageLayer(
                                                                isOpen ? null : layerIdx
                                                              )
                                                            }
                                                            className="w-full px-3 py-2 bg-slate-50/70 dark:bg-slate-800/50 hover:bg-yellow-50/60 dark:hover:bg-slate-800 flex items-center gap-3 text-xs cursor-pointer transition"
                                                          >
                                                            <span className="text-slate-400 font-mono w-7 text-left shrink-0">
                                                              #{layerIdx}
                                                            </span>
                                                            <div className="flex-1 h-6 rounded-md bg-slate-200/70 dark:bg-slate-900 overflow-hidden relative">
                                                              <div
                                                                className={`h-full ${barColor} rounded-md flex items-center px-2 text-[11px] font-mono font-bold text-white whitespace-nowrap`}
                                                                style={{ width: `${pct}%` }}
                                                              >
                                                                {layer.sizeLabel} ·{' '}
                                                                {layer.instruction || 'LAYER'}
                                                              </div>
                                                            </div>
                                                            <span className="font-mono text-slate-600 dark:text-slate-300 w-20 text-right shrink-0">
                                                              {layer.sizeLabel}
                                                            </span>
                                                            <span
                                                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold w-14 text-center shrink-0 ${
                                                                layer.isLarge
                                                                  ? 'bg-red-500/20 text-red-600 dark:text-red-300'
                                                                  : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                                              }`}
                                                            >
                                                              {layer.isLarge ? 'Large' : 'Normal'}
                                                            </span>
                                                          </button>
                                                          {isOpen && (
                                                            <div className="px-3.5 py-2.5 bg-slate-950 text-slate-200 font-mono text-[11px] space-y-1">
                                                              <p className="break-all leading-relaxed">
                                                                {layer.command ||
                                                                  layer.createdBy ||
                                                                  '—'}
                                                              </p>
                                                              {layer.created && (
                                                                <p className="text-[10px] text-slate-400">
                                                                  {new Date(
                                                                    layer.created
                                                                  ).toLocaleString()}
                                                                </p>
                                                              )}
                                                            </div>
                                                          )}
                                                        </div>
                                                      );
                                                    }
                                                  );
                                                })()}
                                              </div>
                                            </div>
                                          </div>
                                        )}

                                        {inspectedImage.tab === 'digests' && (
                                          <div className="space-y-1.5 max-h-80 overflow-y-auto font-mono text-[11px]">
                                            {inspectedImage.details.layers.length === 0 ? (
                                              <p className="text-xs text-slate-400">—</p>
                                            ) : (
                                              inspectedImage.details.layers.map((layer, i) => (
                                                <div
                                                  key={layer}
                                                  className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2 text-slate-700 dark:text-slate-300 break-all"
                                                >
                                                  <span className="text-yellow-600 dark:text-yellow-400 font-bold mr-2">
                                                    #{i + 1}
                                                  </span>
                                                  {layer}
                                                </div>
                                              ))
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    ) : null}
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
          ) : activeTab === 'networks' ? (
            <>
              <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 shadow-xs">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {t('networks.total')}
                  </p>
                  <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                    {networkStats.total}
                  </p>
                </div>
                <div className="bg-yellow-400 rounded-2xl border border-yellow-300 p-4 shadow-xs">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-800">
                    {t('networks.inUse')}
                  </p>
                  <p className="text-2xl font-black text-slate-900 mt-1">{networkStats.inUse}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 shadow-xs">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {t('networks.unused')}
                  </p>
                  <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                    {networkStats.unused}
                  </p>
                </div>
              </section>

              {networkNotice && (
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
                  <span>{networkNotice}</span>
                  <button
                    type="button"
                    onClick={() => setNetworkNotice('')}
                    title={t('common.close')}
                    aria-label={t('common.close')}
                    className="p-1 text-emerald-600 dark:text-emerald-400 hover:text-emerald-500 cursor-pointer"
                  >
                    <CloseIcon className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <section className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="relative flex-1">
                  <SearchIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={networkSearch}
                    onChange={(e) => setNetworkSearch(e.target.value)}
                    placeholder={t('networks.searchPlaceholder')}
                    className="w-full rounded-xl border border-yellow-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-yellow-400"
                  />
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={loadData}
                    title={t('inspector.refresh')}
                    aria-label={t('inspector.refresh')}
                    className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-yellow-500 transition cursor-pointer"
                  >
                    <RefreshIcon className="w-4 h-4" />
                  </button>
                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowCreateNetworkForm((prev) => !prev)}
                        title={t('networks.newBtn')}
                        aria-label={t('networks.newBtn')}
                        className="p-1.5 text-yellow-500 hover:text-yellow-400 transition cursor-pointer"
                      >
                        <PlusIcon className="w-5 h-5" />
                      </button>
                      <button
                        type="button"
                        disabled={pruningNetworks}
                        onClick={handlePruneNetworks}
                        title={pruningNetworks ? t('networks.pruningBtn') : t('networks.pruneBtn')}
                        aria-label={t('networks.pruneBtn')}
                        className="p-1.5 text-amber-500 hover:text-red-500 transition cursor-pointer disabled:opacity-40"
                      >
                        <TrashIcon className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </section>

              {isAdmin && showCreateNetworkForm && (
                <section className="w-full bg-white dark:bg-slate-900 rounded-2xl border border-yellow-300 dark:border-slate-700 p-5 shadow-xs">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                      <NetworkIcon className="w-4 h-4 text-yellow-500" />
                      {t('networks.createTitle')}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowCreateNetworkForm(false)}
                      className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      <CloseIcon className="w-4 h-4" />
                    </button>
                  </div>
                  <form onSubmit={handleCreateNetwork} className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block mb-1">
                          {t('networks.fieldName')} <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          value={newNetworkForm.name}
                          onChange={(e) =>
                            setNewNetworkForm({ ...newNetworkForm, name: e.target.value })
                          }
                          placeholder="app-network"
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block mb-1">
                          {t('networks.fieldDriver')}
                        </label>
                        <select
                          value={newNetworkForm.driver}
                          onChange={(e) =>
                            setNewNetworkForm({ ...newNetworkForm, driver: e.target.value })
                          }
                          className={selectClass}
                        >
                          <option value="bridge">bridge</option>
                          <option value="overlay">overlay</option>
                          <option value="macvlan">macvlan</option>
                          <option value="ipvlan">ipvlan</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block mb-1">
                          {t('networks.fieldSubnet')}
                        </label>
                        <input
                          type="text"
                          value={newNetworkForm.subnet}
                          onChange={(e) =>
                            setNewNetworkForm({ ...newNetworkForm, subnet: e.target.value })
                          }
                          placeholder="172.25.0.0/16"
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block mb-1">
                          {t('networks.fieldGateway')}
                        </label>
                        <input
                          type="text"
                          value={newNetworkForm.gateway}
                          onChange={(e) =>
                            setNewNetworkForm({ ...newNetworkForm, gateway: e.target.value })
                          }
                          placeholder="172.25.0.1"
                          className={inputClass}
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-yellow-100 dark:border-slate-800">
                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newNetworkForm.internal}
                            onChange={(e) =>
                              setNewNetworkForm({ ...newNetworkForm, internal: e.target.checked })
                            }
                            className="rounded accent-yellow-400"
                          />
                          {t('networks.fieldInternal')}
                        </label>
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newNetworkForm.attachable}
                            onChange={(e) =>
                              setNewNetworkForm({ ...newNetworkForm, attachable: e.target.checked })
                            }
                            className="rounded accent-yellow-400"
                          />
                          {t('networks.fieldAttachable')}
                        </label>
                      </div>
                      <button
                        type="submit"
                        className="px-5 py-2 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-xs font-bold shadow-xs cursor-pointer"
                      >
                        {t('networks.createBtn')}
                      </button>
                    </div>
                  </form>
                </section>
              )}

              {/* Mobile Networks Cards */}
              <section className="space-y-3 md:hidden">
                {networks.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                    {t('networks.empty')}
                  </div>
                ) : (
                  networks.map((net) => (
                    <div
                      key={net.id}
                      className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 shadow-xs space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-sm text-slate-900 dark:text-white truncate">
                            {net.name}
                          </p>
                          <p className="font-mono text-[11px] text-slate-400">
                            {net.driver} · {net.subnet}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            net.inUse
                              ? 'bg-yellow-400 text-slate-900'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {net.inUse ? `${t('networks.inUse')} (${net.containersCount})` : t('networks.unused')}
                        </span>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-yellow-100 dark:border-slate-800">
                        <span className="font-mono text-[11px] text-slate-400">{net.shortId}</span>
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleInspectNetwork(net)}
                            className="p-1 text-slate-500 hover:text-yellow-500 cursor-pointer"
                          >
                            <EyeIcon className="w-4 h-4" />
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              disabled={net.isSystem || net.inUse}
                              onClick={() => setDeleteNetworkTarget(net)}
                              className={`p-1 ${
                                net.isSystem || net.inUse
                                  ? 'text-slate-300 dark:text-slate-600'
                                  : 'text-red-500 cursor-pointer'
                              }`}
                            >
                              <TrashIcon className="w-4 h-4" />
                            </button>
                          )}
                        </div>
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
                        <th className="px-4 py-3">{t('networks.colName')}</th>
                        <th className="px-4 py-3">{t('networks.colDriver')}</th>
                        <th className="px-4 py-3">{t('networks.colScope')}</th>
                        <th className="px-4 py-3">{t('networks.colSubnet')}</th>
                        <th className="px-4 py-3">{t('networks.colContainers')}</th>
                        <th className="px-4 py-3 text-right">{t('common.actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-yellow-100 dark:divide-slate-800 text-sm">
                      {networks.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            className="px-5 py-8 text-center text-slate-500 dark:text-slate-400"
                          >
                            {t('networks.empty')}
                          </td>
                        </tr>
                      ) : (
                        networks.map((net) => {
                          const isInspectedNet = inspectedNetwork.id === net.id;
                          return (
                            <React.Fragment key={net.id}>
                              <tr className="hover:bg-yellow-50/40 dark:hover:bg-slate-800/50 transition">
                                <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                                  <div className="flex items-start gap-2">
                                    <NetworkIcon className="w-4 h-4 text-yellow-500 shrink-0 mt-0.5" />
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2">
                                        <span className="truncate max-w-xs">{net.name}</span>
                                        {net.isSystem && (
                                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-500 dark:text-slate-400">
                                            {t('networks.systemTag')}
                                          </span>
                                        )}
                                      </div>
                                      <span className="block font-mono text-[11px] font-normal text-slate-400 dark:text-slate-500">
                                        {net.shortId}
                                      </span>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-xs">
                                    {net.driver}
                                  </span>
                                </td>
                                <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                                  {net.scope}
                                </td>
                                <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                                  <span className="block">{net.subnet}</span>
                                  {net.gateway !== '—' && (
                                    <span className="block text-[11px] text-slate-400">
                                      GW: {net.gateway}
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3">
                                  <div className="flex flex-col items-start gap-1">
                                    <span
                                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                        net.inUse
                                          ? 'bg-yellow-400 text-slate-900'
                                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                                      }`}
                                    >
                                      {net.inUse
                                        ? `${t('networks.inUse')} (${net.containersCount})`
                                        : t('networks.unused')}
                                    </span>
                                    {net.inUse && net.containers.length > 0 && (
                                      <div className="flex flex-wrap gap-1">
                                        {net.containers.map((c) => (
                                          <span
                                            key={c.id}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-300"
                                          >
                                            {c.name}
                                            {c.ipv4 !== '—' && (
                                              <span className="text-slate-400">({c.ipv4})</span>
                                            )}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleInspectNetwork(net)}
                                      title={t('containers.inspect')}
                                      aria-label={t('containers.inspect')}
                                      className={`p-1 transition cursor-pointer ${
                                        isInspectedNet
                                          ? 'text-yellow-500'
                                          : 'text-slate-500 dark:text-slate-400 hover:text-yellow-500 dark:hover:text-yellow-400'
                                      }`}
                                    >
                                      <EyeIcon className="w-4 h-4" />
                                    </button>
                                    {isAdmin && (
                                      <button
                                        type="button"
                                        disabled={net.isSystem || net.inUse}
                                        onClick={() => setDeleteNetworkTarget(net)}
                                        title={
                                          net.isSystem
                                            ? t('networks.systemTag')
                                            : net.inUse
                                              ? t('networks.inUse')
                                              : t('common.delete')
                                        }
                                        aria-label={t('common.delete')}
                                        className={`p-1 transition ${
                                          net.isSystem || net.inUse
                                            ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                                            : 'text-red-500 hover:text-red-600 dark:text-red-400 dark:hover:text-red-300 cursor-pointer'
                                        }`}
                                      >
                                        <TrashIcon className="w-4 h-4" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                              {isInspectedNet && (
                                <tr>
                                  <td
                                    colSpan={6}
                                    className="p-4 bg-yellow-50/40 dark:bg-slate-950/60 border-t border-yellow-100 dark:border-slate-800"
                                  >
                                    {inspectedNetwork.loading ? (
                                      <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                                        Inspeccionando red...
                                      </p>
                                    ) : inspectedNetwork.details ? (
                                      <div className="space-y-3 text-xs">
                                        <div className="flex items-center justify-between">
                                          <span className="font-bold text-slate-800 dark:text-white">
                                            {inspectedNetwork.details.name}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setInspectedNetwork({
                                                id: '',
                                                details: null,
                                                loading: false
                                              })
                                            }
                                            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                                          >
                                            <CloseIcon className="w-4 h-4" />
                                          </button>
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                                          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
                                            <span className="text-[11px] uppercase font-bold text-slate-400 block">
                                              ID
                                            </span>
                                            <span className="font-mono text-slate-800 dark:text-slate-200 break-all">
                                              {inspectedNetwork.details.id}
                                            </span>
                                          </div>
                                          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
                                            <span className="text-[11px] uppercase font-bold text-slate-400 block">
                                              Driver / Scope / IPAM
                                            </span>
                                            <span className="font-mono text-slate-800 dark:text-slate-200">
                                              {inspectedNetwork.details.driver} ·{' '}
                                              {inspectedNetwork.details.scope} ·{' '}
                                              {inspectedNetwork.details.ipamDriver}
                                            </span>
                                          </div>
                                          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
                                            <span className="text-[11px] uppercase font-bold text-slate-400 block">
                                              Flags
                                            </span>
                                            <span className="font-mono text-slate-800 dark:text-slate-200">
                                              Internal: {inspectedNetwork.details.internal ? 'Yes' : 'No'} ·
                                              Attachable:{' '}
                                              {inspectedNetwork.details.attachable ? 'Yes' : 'No'} · IPv6:{' '}
                                              {inspectedNetwork.details.enableIPv6 ? 'Yes' : 'No'}
                                            </span>
                                          </div>
                                          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
                                            <span className="text-[11px] uppercase font-bold text-slate-400 block">
                                              Creada
                                            </span>
                                            <span className="font-mono text-slate-800 dark:text-slate-200">
                                              {inspectedNetwork.details.created
                                                ? new Date(
                                                    inspectedNetwork.details.created
                                                  ).toLocaleString()
                                                : '—'}
                                            </span>
                                          </div>
                                        </div>
                                        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-3">
                                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                            <span className="text-[11px] uppercase font-bold text-slate-400">
                                              Contenedores conectados (
                                              {inspectedNetwork.details.containers.length})
                                            </span>
                                            {isAdmin && (
                                              <div className="flex items-center gap-2">
                                                <select
                                                  value={assignContainerId}
                                                  onChange={(e) =>
                                                    setAssignContainerId(e.target.value)
                                                  }
                                                  className="rounded-lg border border-yellow-300 dark:border-slate-700 bg-yellow-50/30 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-yellow-400"
                                                >
                                                  <option value="">
                                                    Seleccionar contenedor...
                                                  </option>
                                                  {containers
                                                    .filter(
                                                      (c) =>
                                                        !inspectedNetwork.details.containers.some(
                                                          (nc) => nc.name === c.name
                                                        )
                                                    )
                                                    .map((c) => (
                                                      <option key={c.id} value={c.id}>
                                                        {c.name} ({c.status})
                                                      </option>
                                                    ))}
                                                </select>
                                                <button
                                                  type="button"
                                                  disabled={!assignContainerId}
                                                  onClick={() =>
                                                    handleConnectNetworkContainer(
                                                      inspectedNetwork.details.id
                                                    )
                                                  }
                                                  title="Asignar contenedor a esta red"
                                                  aria-label="Asignar contenedor"
                                                  className="p-1.5 text-yellow-500 hover:text-yellow-400 cursor-pointer disabled:opacity-35 transition"
                                                >
                                                  <LinkIcon className="w-4 h-4" />
                                                </button>
                                              </div>
                                            )}
                                          </div>
                                          {inspectedNetwork.details.containers.length === 0 ? (
                                            <p className="text-xs text-slate-400">
                                              Sin contenedores conectados en esta red.
                                            </p>
                                          ) : (
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono text-[11px]">
                                              {inspectedNetwork.details.containers.map((c) => (
                                                <div
                                                  key={c.id}
                                                  className="rounded-lg bg-slate-50 dark:bg-slate-800/80 px-3 py-2.5 flex items-center justify-between gap-2"
                                                >
                                                  <div className="min-w-0 space-y-0.5">
                                                    <div className="flex items-center gap-2">
                                                      <span
                                                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                                          c.state === 'running'
                                                            ? 'bg-emerald-500'
                                                            : 'bg-slate-400'
                                                        }`}
                                                      />
                                                      <span className="font-bold text-slate-800 dark:text-slate-200 truncate leading-snug">
                                                        {c.name}
                                                      </span>
                                                    </div>
                                                    <span className="text-slate-500 dark:text-slate-400 text-[11px] block leading-snug pl-3.5">
                                                      {c.ipv4 && c.ipv4 !== '—'
                                                        ? `${c.ipv4}${c.mac && c.mac !== '—' ? ` · ${c.mac}` : ''}`
                                                        : c.state === 'running'
                                                          ? 'Sin IP asignada'
                                                          : 'Contenedor detenido (sin IP activa)'}
                                                    </span>
                                                  </div>
                                                  {isAdmin && (
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        handleDisconnectNetworkContainer(
                                                          inspectedNetwork.details.id,
                                                          c.name
                                                        )
                                                      }
                                                      title="Desconectar de esta red"
                                                      className="p-1 text-amber-600 dark:text-yellow-400 hover:text-red-500 dark:hover:text-red-400 transition cursor-pointer shrink-0"
                                                    >
                                                      <UnlinkIcon className="w-3.5 h-3.5" />
                                                    </button>
                                                  )}
                                                </div>
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    ) : null}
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
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setDeleteUserTarget(u)}
                          title={t('users.deleteBtn')}
                          aria-label={t('users.deleteBtn')}
                          className="p-1 text-red-500 hover:text-red-400 cursor-pointer transition"
                        >
                          <TrashIcon className="w-4 h-4" />
                        </button>
                      </div>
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
                                title={t('common.delete')}
                                aria-label={t('common.delete')}
                                className="p-1 text-red-500 hover:text-red-400 cursor-pointer transition"
                              >
                                <TrashIcon className="w-4 h-4" />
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
                    title="Nuevo Grupo"
                    aria-label="Nuevo Grupo"
                    className="p-1.5 text-yellow-500 hover:text-yellow-400 cursor-pointer shrink-0 transition"
                  >
                    <PlusIcon className="w-5 h-5" />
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
          ) : activeTab === 'remote-hosts' ? (
            <div className="space-y-4 w-full">
              {isAdmin && (
                <section className="w-full bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 shadow-xs overflow-hidden">
                  <div className="bg-yellow-400 px-6 py-4 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-white/80 text-slate-900 flex items-center justify-center shrink-0">
                      <ServerIcon className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        Registrar Host Remoto (Canal Seguro gRPC)
                      </h3>
                      <p className="text-xs font-medium text-slate-800/80">
                        Activa el Modo Agente en el otro Otter Dock, copia su llave compartida y conéctalo por gRPC (puerto 50051, cifrado AES-256-GCM).
                      </p>
                    </div>
                  </div>
                  <form onSubmit={handleCreateRemoteHost} className="p-5 space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block mb-1">
                          Nombre del servidor <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          value={newRemoteForm.name}
                          onChange={(e) =>
                            setNewRemoteForm({ ...newRemoteForm, name: e.target.value })
                          }
                          placeholder="srv-prod-01"
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block mb-1">
                          Dirección gRPC del Agente <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={newRemoteForm.agentUrl}
                          onChange={(e) =>
                            setNewRemoteForm({ ...newRemoteForm, agentUrl: e.target.value })
                          }
                          placeholder="grpc://192.168.1.50:50051"
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block mb-1">
                          Llave compartida del Agente <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="password"
                          required
                          minLength={16}
                          value={newRemoteForm.agentToken}
                          onChange={(e) =>
                            setNewRemoteForm({ ...newRemoteForm, agentToken: e.target.value })
                          }
                          placeholder="otter_key_..."
                          className={inputClass}
                        />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        className="px-5 py-2.5 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-xs font-bold shadow-xs cursor-pointer"
                      >
                        Registrar Host Remoto gRPC
                      </button>
                    </div>
                  </form>
                </section>
              )}

              <section className="w-full space-y-3">
                {remoteHosts.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-yellow-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    No hay hosts remotos registrados todavía.
                  </div>
                ) : (
                  remoteHosts.map((rh) => (
                    <div
                      key={rh.id}
                      className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-5 shadow-xs space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                              rh.status === 'connected'
                                ? 'bg-yellow-400 text-slate-900'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <ServerIcon className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <h4 className="font-bold text-slate-900 dark:text-white truncate">
                              {rh.name}
                            </h4>
                            <p className="font-mono text-xs text-slate-500 dark:text-slate-400 truncate">
                              {rh.agentUrl} · Token: {rh.tokenPreview}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                              rh.status === 'connected'
                                ? 'bg-yellow-400 text-slate-900'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {rh.status === 'connected' ? 'Online' : 'Offline'}
                          </span>
                          {isAdmin && (
                            <div className="inline-flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => handleToggleRemoteInspect(rh, 'containers')}
                                title="Administrar recursos por gRPC"
                                aria-label="Gestionar"
                                className="p-1 text-yellow-500 hover:text-yellow-400 cursor-pointer transition"
                              >
                                <CubeIcon className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={testingRemoteId === rh.id}
                                onClick={() => handleTestRemoteHost(rh.id)}
                                title="Probar canal gRPC"
                                aria-label="Probar gRPC"
                                className="p-1 text-emerald-500 hover:text-emerald-400 cursor-pointer disabled:opacity-40 transition"
                              >
                                <LinkIcon className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteRemoteHost(rh.id)}
                                title={t('common.delete')}
                                aria-label={t('common.delete')}
                                className="p-1 text-red-500 hover:text-red-400 cursor-pointer transition"
                              >
                                <TrashIcon className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                      {rh.metrics && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                          <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-2.5">
                            <span className="text-[10px] uppercase text-slate-400 block">Docker</span>
                            <span className="font-mono font-bold text-slate-900 dark:text-white">
                              {rh.metrics.dockerVersion || '—'}
                            </span>
                          </div>
                          <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-2.5">
                            <span className="text-[10px] uppercase text-slate-400 block">CPU</span>
                            <span className="font-mono font-bold text-slate-900 dark:text-white">
                              {rh.metrics.cpus || 0}
                            </span>
                          </div>
                          <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-2.5">
                            <span className="text-[10px] uppercase text-slate-400 block">RAM</span>
                            <span className="font-mono font-bold text-slate-900 dark:text-white">
                              {rh.metrics.memTotal || '—'}
                            </span>
                          </div>
                          <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-2.5">
                            <span className="text-[10px] uppercase text-slate-400 block">
                              Contenedores
                            </span>
                            <span className="font-mono font-bold text-slate-900 dark:text-white">
                              {rh.metrics.containersRunning || 0} / {rh.metrics.containersTotal || 0}
                            </span>
                          </div>
                        </div>
                      )}

                      {expandedRemote.id === rh.id && (
                        <div className="rounded-xl border border-yellow-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-yellow-200 dark:border-slate-800 pb-2">
                            <div className="inline-flex items-center gap-1.5">
                              {[
                                { id: 'containers', label: `Contenedores (${expandedRemote.containers.length})` },
                                { id: 'images', label: `Imágenes (${expandedRemote.images.length})` },
                                { id: 'networks', label: `Redes (${expandedRemote.networks.length})` }
                              ].map((tb) => (
                                <button
                                  key={tb.id}
                                  type="button"
                                  onClick={() =>
                                    setExpandedRemote((prev) => ({ ...prev, tab: tb.id }))
                                  }
                                  className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                                    expandedRemote.tab === tb.id
                                      ? 'bg-yellow-400 text-slate-900'
                                      : 'text-slate-600 dark:text-slate-300 hover:bg-yellow-100 dark:hover:bg-slate-800'
                                  }`}
                                >
                                  {tb.label}
                                </button>
                              ))}
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedRemote({
                                  id: '',
                                  tab: 'containers',
                                  loading: false,
                                  containers: [],
                                  images: [],
                                  networks: []
                                })
                              }
                              className="p-1 text-slate-400 hover:text-white cursor-pointer"
                            >
                              <CloseIcon className="w-4 h-4" />
                            </button>
                          </div>

                          {expandedRemote.loading ? (
                            <p className="text-xs text-slate-400 py-4 text-center">
                              Consultando agente por canal seguro gRPC...
                            </p>
                          ) : expandedRemote.tab === 'containers' ? (
                            <div className="space-y-1.5 max-h-72 overflow-y-auto text-xs">
                              {expandedRemote.containers.map((c) => (
                                <div
                                  key={c.id}
                                  className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <span className="font-bold text-slate-900 dark:text-white">
                                      {c.name}
                                    </span>
                                    <span className="ml-2 font-mono text-[11px] text-slate-400">
                                      {c.image} · {c.status}
                                    </span>
                                  </div>
                                  {isAdmin && (
                                    <div className="inline-flex items-center gap-1.5 shrink-0">
                                      {c.status === 'running' ? (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleRemoteContainerAction(rh.id, c.id, 'restart')
                                            }
                                            title="Restart"
                                            className="p-1 text-slate-500 hover:text-yellow-500 cursor-pointer"
                                          >
                                            <RefreshIcon className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleRemoteContainerAction(rh.id, c.id, 'stop')
                                            }
                                            title="Stop"
                                            className="p-1 text-amber-500 hover:text-amber-400 cursor-pointer"
                                          >
                                            <StopIcon className="w-3.5 h-3.5" />
                                          </button>
                                        </>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleRemoteContainerAction(rh.id, c.id, 'start')
                                          }
                                          title="Start"
                                          className="p-1 text-emerald-500 hover:text-emerald-400 cursor-pointer"
                                        >
                                          <PlayIcon className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          ) : expandedRemote.tab === 'images' ? (
                            <div className="space-y-1.5 max-h-72 overflow-y-auto text-xs font-mono">
                              {expandedRemote.images.map((img) => (
                                <div
                                  key={img.id}
                                  className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2"
                                >
                                  <span className="text-slate-800 dark:text-slate-200 truncate">
                                    {img.repository}:{img.tag}
                                  </span>
                                  <span className="text-slate-400 shrink-0">{img.sizeLabel}</span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="space-y-1.5 max-h-72 overflow-y-auto text-xs font-mono">
                              {expandedRemote.networks.map((n) => (
                                <div
                                  key={n.id}
                                  className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2"
                                >
                                  <span className="text-slate-800 dark:text-slate-200">
                                    {n.name} ({n.driver})
                                  </span>
                                  <span className="text-slate-400">{n.subnet}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </section>
            </div>
          ) : activeTab === 'backup' ? (
            <div className="space-y-4 w-full">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <form
                  onSubmit={handleCreateBackup}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 shadow-xs p-5 space-y-4"
                >
                  <div>
                    <h3 className="font-bold text-slate-900 dark:text-white">
                      {t('backup.createTitle')}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {t('backup.createDesc')}
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      maxLength={60}
                      value={backupLabel}
                      onChange={(e) => setBackupLabel(e.target.value)}
                      placeholder={t('backup.labelPlaceholder')}
                      className={inputClass}
                    />
                    <button
                      type="submit"
                      className="shrink-0 px-5 py-2.5 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-xs font-bold shadow-xs cursor-pointer"
                    >
                      {t('backup.saveBtn')}
                    </button>
                  </div>
                </form>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 shadow-xs p-5 space-y-4">
                  <div>
                    <h3 className="font-bold text-slate-900 dark:text-white">
                      {t('backup.exportImportTitle')}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {t('backup.exportImportDesc')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadArchive('/api/backups/export', 'otter-dock-config.json')
                      }
                      title={t('backup.exportBtn')}
                      aria-label={t('backup.exportBtn')}
                      className="p-1.5 text-yellow-500 hover:text-yellow-400 cursor-pointer transition"
                    >
                      <DownloadIcon className="w-5 h-5" />
                    </button>
                    <label
                      title={importingBackup ? t('backup.importingBtn') : t('backup.importBtn')}
                      aria-label={t('backup.importBtn')}
                      className="p-1.5 text-slate-500 dark:text-slate-300 hover:text-yellow-500 cursor-pointer transition"
                    >
                      <RefreshIcon className={`w-5 h-5 ${importingBackup ? 'animate-spin' : ''}`} />
                      <input
                        type="file"
                        accept=".json,application/json"
                        disabled={importingBackup}
                        onChange={handleImportBackupFile}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>

              <section className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 shadow-xs overflow-hidden">
                <div className="px-5 py-3.5 border-b border-yellow-100 dark:border-slate-800 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {t('backup.savedTitle')} ({backups.length})
                  </h3>
                  <button
                    type="button"
                    onClick={loadData}
                    title="Actualizar"
                    className="p-1 text-slate-500 dark:text-slate-400 hover:text-yellow-500 cursor-pointer"
                  >
                    <RefreshIcon className="w-4 h-4" />
                  </button>
                </div>
                {/* Mobile Backup Cards */}
                <div className="md:hidden divide-y divide-yellow-100 dark:divide-slate-800">
                  {backups.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-400">
                      No hay puntos de backup guardados todavía.
                    </p>
                  ) : (
                    backups.map((b) => (
                      <div key={b.fileName} className="p-4 space-y-2 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-mono font-semibold text-slate-800 dark:text-slate-200 break-all">
                            {b.fileName}
                          </p>
                          <span className="shrink-0 px-2 py-0.5 rounded-full bg-yellow-100 dark:bg-yellow-400/20 text-slate-900 dark:text-yellow-300 font-bold">
                            {b.label}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-slate-400">
                          {new Date(b.createdAt).toLocaleString()} ·{' '}
                          {b.sizeBytes >= 1024
                            ? `${(b.sizeBytes / 1024).toFixed(1)} KB`
                            : `${b.sizeBytes} B`}
                        </p>
                        <div className="flex justify-end gap-3 pt-1">
                          <button
                            type="button"
                            onClick={() => setRestoreBackupTarget(b)}
                            className="p-1 text-emerald-600 dark:text-emerald-400 cursor-pointer"
                          >
                            <RefreshIcon className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleDownloadArchive(
                                `/api/backups/${encodeURIComponent(b.fileName)}/download`,
                                b.fileName
                              )
                            }
                            className="p-1 text-slate-500 dark:text-slate-400 cursor-pointer"
                          >
                            <DownloadIcon className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteBackupTarget(b)}
                            className="p-1 text-red-500 cursor-pointer"
                          >
                            <TrashIcon className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-yellow-50 dark:bg-slate-800/70 border-b border-yellow-100 dark:border-slate-800 text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
                        <th className="px-4 py-3">Archivo</th>
                        <th className="px-4 py-3">Etiqueta</th>
                        <th className="px-4 py-3">Fecha</th>
                        <th className="px-4 py-3">Contenido</th>
                        <th className="px-4 py-3">Tamaño</th>
                        <th className="px-4 py-3 text-right">{t('common.actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-yellow-100 dark:divide-slate-800 text-xs">
                      {backups.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                            No hay puntos de backup guardados todavía.
                          </td>
                        </tr>
                      ) : (
                        backups.map((b) => (
                          <tr
                            key={b.fileName}
                            className="hover:bg-yellow-50/40 dark:hover:bg-slate-800/40 transition"
                          >
                            <td className="px-4 py-3 font-mono font-semibold text-slate-800 dark:text-slate-200">
                              {b.fileName}
                            </td>
                            <td className="px-4 py-3">
                              <span className="px-2 py-0.5 rounded-full bg-yellow-100 dark:bg-yellow-400/20 text-slate-900 dark:text-yellow-300 font-bold">
                                {b.label}
                              </span>
                            </td>
                            <td className="px-4 py-3 font-mono text-slate-500 dark:text-slate-400">
                              {new Date(b.createdAt).toLocaleString()}
                            </td>
                            <td className="px-4 py-3 font-mono text-slate-500 dark:text-slate-400">
                              {b.counts?.hosts || 0} host · {b.counts?.remoteHosts || 0} remotos ·{' '}
                              {b.counts?.jobs || 0} cron · {b.counts?.users || 0} users ·{' '}
                              {b.counts?.groups || 0} grupos
                            </td>
                            <td className="px-4 py-3 font-mono text-slate-500 dark:text-slate-400">
                              {b.sizeBytes >= 1024
                                ? `${(b.sizeBytes / 1024).toFixed(1)} KB`
                                : `${b.sizeBytes} B`}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setRestoreBackupTarget(b)}
                                  title="Restaurar este punto de backup"
                                  className="p-1 text-emerald-600 dark:text-emerald-400 hover:text-emerald-500 cursor-pointer"
                                >
                                  <RefreshIcon className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleDownloadArchive(
                                      `/api/backups/${encodeURIComponent(b.fileName)}/download`,
                                      b.fileName
                                    )
                                  }
                                  title="Descargar backup (.json)"
                                  className="p-1 text-slate-500 dark:text-slate-400 hover:text-yellow-500 cursor-pointer"
                                >
                                  <DownloadIcon className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteBackupTarget(b)}
                                  title={t('common.delete')}
                                  className="p-1 text-red-500 hover:text-red-600 dark:text-red-400 cursor-pointer"
                                >
                                  <TrashIcon className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          ) : activeTab === 'secrets' && isAdmin ? (
            <SecretsVault />
          ) : activeTab === 'node-mode' ? (
            <section className="w-full space-y-4">
              {/* Node Mode: Master & Agent */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 shadow-xs p-5 sm:p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 shrink-0 rounded-xl bg-yellow-400 text-slate-900 flex items-center justify-center">
                    <ServerIcon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-slate-900 dark:text-white">
                        {t('nodeMode.title')}
                      </h3>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-700 dark:text-yellow-300 border border-amber-500/40">
                        {t('nodeMode.experimentalBadge')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {t('nodeMode.desc')}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-2.5 text-xs text-amber-800 dark:text-yellow-200 font-medium">
                  ⚠ {t('nodeMode.experimentalNotice')}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-4 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        {t('nodeMode.masterTitle')}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {t('nodeMode.masterDesc')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateNodeMode({ masterModeEnabled: !nodeMode.masterModeEnabled })
                      }
                      className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold transition cursor-pointer ${
                        nodeMode.masterModeEnabled
                          ? 'bg-yellow-400 text-slate-900'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {nodeMode.masterModeEnabled ? t('settings.active') : t('settings.inactive')}
                    </button>
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-4 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        {t('nodeMode.agentTitle')} (gRPC :{nodeMode.grpcPort || 50051})
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {t('nodeMode.agentDesc')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateNodeMode({ agentModeEnabled: !nodeMode.agentModeEnabled })
                      }
                      className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold transition cursor-pointer ${
                        nodeMode.agentModeEnabled
                          ? 'bg-yellow-400 text-slate-900'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {nodeMode.agentModeEnabled ? t('settings.active') : t('settings.inactive')}
                    </button>
                  </div>
                </div>

                {nodeMode.agentModeEnabled && (
                  <div className="rounded-xl bg-slate-950 text-slate-100 border border-yellow-400/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-[11px] uppercase font-bold text-yellow-400 block">
                        {t('nodeMode.tokenLabel')}
                      </span>
                      <code className="font-mono text-xs text-emerald-300 break-all select-all">
                        {nodeMode.agentToken}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUpdateNodeMode({ regenerateToken: true })}
                      className="shrink-0 px-3.5 py-2 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-xs font-bold cursor-pointer"
                    >
                      {t('nodeMode.regenerateBtn')}
                    </button>
                  </div>
                )}
              </div>
            </section>
          ) : activeTab === 'settings' || activeTab === 'native-logs' ? (
            <section className="w-full space-y-4">
              {(activeTab === 'native-logs'
                ? [
                    {
                      key: 'native-logs',
                      title: 'Docker Log Contenedor Nativo (docker logs)',
                      legend:
                        'Extrae los logs nativos (stdout/stderr) de cada contenedor en archivos separados dentro de config/log/docker_log_nativo/. Guarda el cursor del último log en SQLite y, si hay historial atrasado, realiza catch-up automático cada 20 segundos hasta quedar consolidado.',
                      ids: ['job-container-native-logs']
                    }
                  ]
                : [
                    {
                      key: 'system',
                      title: 'Sistema, Salud y Rotación de Logs',
                      legend:
                        'Verifica la disponibilidad de los hosts Docker y comprime automáticamente a .tar.gz los logs de días anteriores a la hora configurada.',
                      ids: ['job-host-health-check', 'job-log-rotation-compress']
                    },
                    {
                      key: 'stats',
                      title: 'Monitoreo de Recursos (docker stats)',
                      legend:
                        'Registra métricas de CPU, Memoria, Red y Disco por contenedor en config/log/conteiner_log/. Puedes usar captura por intervalo (cada N segundos) o Stream continuo con tolerancias.',
                      ids: ['job-container-stats-monitor', 'job-container-stats-stream']
                    }
                  ]
              ).map((section) => {
                const sectionJobs = jobs.filter((j) => section.ids.includes(j.id));
                if (sectionJobs.length === 0) return null;
                return (
                  <div key={section.key} className="space-y-3 pt-2">
                    <div className="rounded-xl bg-yellow-50/70 dark:bg-slate-900 border border-yellow-200 dark:border-slate-800 px-4 py-3">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-yellow-300">
                        {section.title}
                      </h4>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                        {section.legend}
                      </p>
                    </div>
                    {sectionJobs.map((job) => (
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

                  {job.id === 'job-container-stats-stream' ? (
                    <form onSubmit={handleSaveStatsTolerance} className="space-y-3">
                      <div className="rounded-xl bg-yellow-50/70 dark:bg-slate-800 border border-yellow-200 dark:border-slate-700 px-4 py-2.5 text-xs font-mono font-bold text-slate-700 dark:text-yellow-300">
                        Modo: Stream continuo (docker stats --stream → config/log/conteiner_log/)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
                        <div>
                          <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                            Tolerancia CPU (Δ %)
                          </label>
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            max={100}
                            value={statsTolerance.cpuPercent}
                            onChange={(e) =>
                              setStatsTolerance((prev) => ({ ...prev, cpuPercent: e.target.value }))
                            }
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                            Tolerancia Memoria (Δ MB)
                          </label>
                          <input
                            type="number"
                            step="1"
                            min={0}
                            max={102400}
                            value={statsTolerance.memoryMb}
                            onChange={(e) =>
                              setStatsTolerance((prev) => ({ ...prev, memoryMb: e.target.value }))
                            }
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                            Tolerancia Red (Δ KB)
                          </label>
                          <input
                            type="number"
                            step="10"
                            min={0}
                            max={10485760}
                            value={statsTolerance.networkKb}
                            onChange={(e) =>
                              setStatsTolerance((prev) => ({ ...prev, networkKb: e.target.value }))
                            }
                            className={inputClass}
                          />
                        </div>
                        <button
                          type="submit"
                          className="py-3 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-xs font-bold cursor-pointer"
                        >
                          {t('settings.saveInterval')}
                        </button>
                      </div>
                    </form>
                  ) : job.id === 'job-log-rotation-compress' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-7">
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          Hora de ejecución diaria (HH:MM)
                        </label>
                        <input
                          type="time"
                          value={jobTimes[job.id] ?? job.scheduleTime ?? '00:00'}
                          onChange={(e) =>
                            setJobTimes((prev) => ({ ...prev, [job.id]: e.target.value }))
                          }
                          className={inputClass}
                        />
                      </div>
                      <div className="sm:col-span-5 flex gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const scheduleTime = jobTimes[job.id] ?? job.scheduleTime ?? '00:00';
                              await api.updateJob(job.id, { scheduleTime });
                              toast.success(`Horario guardado: ${scheduleTime}`);
                              await loadData();
                            } catch (err) {
                              setError(err.message);
                            }
                          }}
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
                          className="p-2 text-yellow-500 hover:text-yellow-400 inline-flex items-center justify-center cursor-pointer disabled:opacity-40 transition"
                        >
                          <RefreshIcon
                            className={`w-4 h-4 ${runningJobId === job.id ? 'animate-spin' : ''}`}
                          />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-7">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                            {t('settings.intervalLabel')}
                          </label>
                          {(() => {
                            const sec = Number(jobIntervals[job.id] ?? job.intervalSeconds) || 0;
                            const mins = sec / 60;
                            const minStr = Number.isInteger(mins) ? String(mins) : mins.toFixed(2);
                            const hrs = sec >= 3600 ? ` · ${(sec / 3600).toFixed(1)} h` : '';
                            return (
                              <span className="text-[11px] font-mono font-bold text-amber-600 dark:text-yellow-400">
                                ≈ {minStr} min{hrs}
                              </span>
                            );
                          })()}
                        </div>
                        <input
                          type="number"
                          min={1}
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
                          className="p-2 text-yellow-500 hover:text-yellow-400 inline-flex items-center justify-center cursor-pointer disabled:opacity-40 transition"
                        >
                          <RefreshIcon
                            className={`w-4 h-4 ${runningJobId === job.id ? 'animate-spin' : ''}`}
                          />
                        </button>
                      </div>
                    </div>
                  )}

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
                    {job.enabled && job.nextRunAt && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">
                          Próxima ejecución
                        </span>
                        <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          {(() => {
                            const diffSec = Math.max(
                              0,
                              Math.ceil((new Date(job.nextRunAt).getTime() - settingsTick) / 1000)
                            );
                            const timeStr = new Date(job.nextRunAt).toLocaleTimeString();
                            if (diffSec >= 3600) {
                              const h = Math.floor(diffSec / 3600);
                              const m = Math.floor((diffSec % 3600) / 60);
                              return `en ${h}h ${m}m (${timeStr})`;
                            }
                            if (diffSec >= 60) {
                              const m = Math.floor(diffSec / 60);
                              const s = diffSec % 60;
                              return `en ${m}m ${s}s (${timeStr})`;
                            }
                            return `en ${diffSec}s (${timeStr})`;
                          })()}
                        </span>
                      </div>
                    )}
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

                  {job.id === 'job-container-native-logs' && (
                    <div className="space-y-3">
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold text-slate-800 dark:text-white">
                            Fecha de inicio de extracción (opcional)
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Configura desde qué fecha extraer antes de activar. Si ya existen logs guardados en disco para un contenedor, solo se extraerá lo que falta.
                          </p>
                        </div>
                        <div className="inline-flex flex-wrap items-center gap-2 shrink-0">
                          <input
                            type="date"
                            value={nativeStartDate}
                            onChange={(e) => setNativeStartDate(e.target.value)}
                            title="Fecha de inicio para backfill histórico"
                            className="rounded-lg border border-yellow-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-yellow-400"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await api.resetNativeLogCursors(nativeStartDate);
                                toast.success(
                                  nativeStartDate
                                    ? `Fecha de inicio guardada: ${nativeStartDate} (solo extraerá lo faltante).`
                                    : 'Configurado para extraer desde la creación de cada contenedor.'
                                );
                                await loadData();
                              } catch (err) {
                                setError(err.message);
                              }
                            }}
                            className="px-3 py-1.5 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-xs font-bold text-slate-900 cursor-pointer"
                          >
                            {nativeStartDate ? `Aplicar (${nativeStartDate})` : 'Desde creación'}
                          </button>
                        </div>
                      </div>

                      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold text-slate-800 dark:text-white">
                            Retención de logs nativos
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {nativeHistoricalComplete
                              ? 'Históricos completados al 100%. Puedes elegir Sin límite o Rotativo por días.'
                              : 'El modo Rotativo por días se habilitará automáticamente cuando los logs históricos estén completados al 100%.'}
                          </p>
                        </div>
                        <div className="inline-flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleUpdateNativeRetention('unlimited')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                              nativeRetentionMode === 'unlimited'
                                ? 'bg-yellow-400 text-slate-900'
                                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            Sin límite
                          </button>
                          <button
                            type="button"
                            disabled={!nativeHistoricalComplete}
                            onClick={() => handleUpdateNativeRetention('rotating')}
                            title={
                              nativeHistoricalComplete
                                ? 'Activar rotación por días'
                                : 'Disponible al completar históricos al 100%'
                            }
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                              !nativeHistoricalComplete
                                ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                                : nativeRetentionMode === 'rotating'
                                  ? 'bg-yellow-400 text-slate-900 cursor-pointer'
                                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer'
                            }`}
                          >
                            Rotativo por días
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {job.id === 'job-container-native-logs' && job.enabled && (
                    <div className="rounded-xl border border-yellow-200 dark:border-slate-800 overflow-hidden">
                      <div className="bg-yellow-50 dark:bg-slate-800/80 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-yellow-300">
                            Estado de extracción por contenedor ({nativeCursors.length})
                          </span>
                          {job.nextRunAt && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-mono text-[11px] font-bold">
                              Próxima ejecución: en{' '}
                              {Math.max(
                                0,
                                Math.ceil((new Date(job.nextRunAt).getTime() - settingsTick) / 1000)
                              )}
                              s
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={loadData}
                          title="Actualizar progreso"
                          className="p-1 text-slate-500 dark:text-slate-400 hover:text-yellow-500 cursor-pointer"
                        >
                          <RefreshIcon className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {nativeCursors.length === 0 ? (
                        <p className="text-xs text-slate-400 text-center py-4">
                          Aún no se ha ejecutado la primera extracción. Pulsa el botón de ejecutar para iniciar desde la creación de cada contenedor.
                        </p>
                      ) : (
                        <>
                          {/* Mobile Native Cursors Cards */}
                          <div className="md:hidden divide-y divide-yellow-100 dark:divide-slate-800">
                            {nativeCursors.map((cur) => (
                              <div
                                key={cur.containerName}
                                className={`p-3.5 space-y-2 text-xs ${
                                  cur.removed ? 'bg-red-500/5 opacity-80' : ''
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-slate-800 dark:text-white truncate">
                                    {cur.containerName}
                                  </span>
                                  <span
                                    className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                      cur.removed
                                        ? 'bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30'
                                        : cur.caughtUp
                                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                          : 'bg-yellow-400/20 text-amber-700 dark:text-yellow-300'
                                    }`}
                                  >
                                    {cur.lagLabel}
                                  </span>
                                </div>
                                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 space-y-0.5">
                                  <p>
                                    Creación:{' '}
                                    {cur.containerCreatedIso
                                      ? new Date(cur.containerCreatedIso).toLocaleDateString()
                                      : '—'}
                                  </p>
                                  <p>
                                    Desde:{' '}
                                    {cur.createdIso
                                      ? new Date(cur.createdIso).toLocaleDateString()
                                      : '—'}
                                  </p>
                                </div>
                                {cur.removed ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30">
                                    ✕ Eliminado · Sin extracción
                                  </span>
                                ) : cur.caughtUp || (cur.progressPercent ?? 0) >= 100 ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30">
                                    ✓ Consolidado
                                  </span>
                                ) : (
                                  <div className="flex items-center gap-2">
                                    <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                      <div
                                        className="h-full rounded-full bg-yellow-400"
                                        style={{ width: `${cur.progressPercent ?? 0}%` }}
                                      />
                                    </div>
                                    <span className="font-mono text-[11px] font-bold text-slate-700 dark:text-slate-200">
                                      {cur.progressPercent ?? 0}%
                                    </span>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>

                          <div className="hidden md:block overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="border-b border-yellow-100 dark:border-slate-800 text-[11px] uppercase text-slate-500 dark:text-slate-400">
                                  <th className="px-3.5 py-2">Contenedor</th>
                                <th className="px-3.5 py-2">Creación</th>
                                <th className="px-3.5 py-2">Desde (Log)</th>
                                <th className="px-3.5 py-2">Ahora</th>
                                <th className="px-3.5 py-2">Progreso histórico</th>
                                <th className="px-3.5 py-2 text-right">Diferencia</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-yellow-100 dark:divide-slate-800 font-mono">
                              {nativeCursors.map((cur) => (
                                <tr
                                  key={cur.containerName}
                                  className={
                                    cur.removed
                                      ? 'bg-red-500/5 opacity-75'
                                      : 'hover:bg-yellow-50/40 dark:hover:bg-slate-800/40'
                                  }
                                >
                                  <td className="px-3.5 py-2 font-sans font-bold text-slate-800 dark:text-white">
                                    <span className={cur.removed ? 'line-through text-slate-400' : ''}>
                                      {cur.containerName}
                                    </span>
                                  </td>
                                  <td className="px-3.5 py-2 text-slate-500 dark:text-slate-400">
                                    {cur.containerCreatedIso
                                      ? new Date(cur.containerCreatedIso).toLocaleString()
                                      : '—'}
                                  </td>
                                  <td className="px-3.5 py-2 text-slate-500 dark:text-slate-400">
                                    {cur.createdIso
                                      ? new Date(cur.createdIso).toLocaleString()
                                      : '—'}
                                  </td>
                                  <td className="px-3.5 py-2 text-slate-500 dark:text-slate-400">
                                    {new Date(cur.nowIso).toLocaleString()}
                                  </td>
                                  <td className="px-3.5 py-2">
                                    {cur.removed ? (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-sans font-bold bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30">
                                        ✕ Eliminado · Sin extracción
                                      </span>
                                    ) : cur.caughtUp || (cur.progressPercent ?? 0) >= 100 ? (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-sans font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30">
                                        ✓ Consolidado
                                      </span>
                                    ) : (
                                      <div className="flex items-center gap-2 min-w-[110px]">
                                        <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                          <div
                                            className="h-full rounded-full bg-yellow-400"
                                            style={{ width: `${cur.progressPercent ?? 0}%` }}
                                          />
                                        </div>
                                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 w-10 text-right">
                                          {cur.progressPercent ?? 0}%
                                        </span>
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-3.5 py-2 text-right">
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-sans font-bold ${
                                        cur.removed
                                          ? 'bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30'
                                          : cur.caughtUp
                                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                            : 'bg-yellow-400/20 text-amber-700 dark:text-yellow-300'
                                      }`}
                                    >
                                      {cur.lagLabel}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                              </tbody>
                            </table>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
                    ))}
                  </div>
                );
              })}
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

                  <div className="flex flex-wrap items-end gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadArchive(
                          '/api/logs/previous-day/download',
                          'otter-logs-previous-day.tar.gz'
                        )
                      }
                      title="Descargar logs del día anterior (.tar.gz)"
                      aria-label="Descargar logs del día anterior"
                      className="p-2 text-yellow-500 hover:text-yellow-400 cursor-pointer transition"
                    >
                      <DownloadIcon className="w-5 h-5" />
                    </button>
                    {isAdmin && (
                      <>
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
                      </>
                    )}
                  </div>
                </div>

                {isAdmin && (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-slate-900 dark:text-white">
                        Control de logs del sistema (por defecto todos detenidos al iniciar)
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Activa o detiene individualmente la escritura en disco de cada canal de log.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {[
                        { key: 'app', label: 'App' },
                        { key: 'docker', label: 'Docker' },
                        { key: 'health', label: 'Health' },
                        { key: 'cron', label: 'Cron' }
                      ].map((ch) => {
                        const active = Boolean(logChannels[ch.key]);
                        return (
                          <button
                            key={ch.key}
                            type="button"
                            onClick={() => handleToggleLogChannel(ch.key)}
                            className={`px-3 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
                              active
                                ? 'bg-yellow-400 text-slate-900'
                                : 'bg-slate-200 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                active ? 'bg-emerald-700' : 'bg-slate-400'
                              }`}
                            />
                            {ch.label}: {active ? t('settings.active') : t('settings.inactive')}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { id: 'all', label: `Todos (${logFiles.length})` },
                      ...Array.from(new Set(logFiles.map((f) => f.type)))
                        .sort()
                        .map((type) => ({
                          id: type,
                          label: `${
                          type === 'stats'
                            ? 'STATS (Contenedores)'
                            : type === 'nativo'
                              ? 'DOCKER LOG NATIVO'
                              : type.toUpperCase()
                        } (${logFiles.filter((f) => f.type === type).length})`
                        }))
                    ].map((pill) => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setLogTypeFilter(pill.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                          logTypeFilter === pill.id
                            ? 'bg-yellow-400 text-slate-900'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-yellow-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        {pill.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={loadData}
                      title="Actualizar lista"
                      aria-label="Actualizar lista"
                      className="ml-auto p-1 text-slate-500 dark:text-slate-400 hover:text-yellow-500 cursor-pointer transition"
                    >
                      <RefreshIcon className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <div className="relative flex-1">
                      <SearchIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={logSearch}
                        onChange={(e) => setLogSearch(e.target.value)}
                        placeholder="Filtrar por nombre de archivo, contenedor o fecha (YYYY-MM-DD)..."
                        className="w-full rounded-xl border border-yellow-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-yellow-400"
                      />
                    </div>
                    <div className="inline-flex items-center gap-1 shrink-0">
                      {[
                        { id: 'all', label: 'Todos' },
                        { id: 'current', label: 'Actual (Hoy)' },
                        { id: 'historical', label: 'Históricos' }
                      ].map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setLogPeriodFilter(p.id)}
                          className={`px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                            logPeriodFilter === p.id
                              ? 'bg-yellow-400 text-slate-900'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-yellow-100 dark:hover:bg-slate-700'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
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
                        {(() => {
                          const todayKey = new Date().toISOString().slice(0, 10);
                          const q = logSearch.trim().toLowerCase();
                          const filtered = logFiles.filter((f) => {
                            if (logTypeFilter !== 'all' && f.type !== logTypeFilter) return false;
                            const isCurrent = f.date === todayKey && !f.fileName.endsWith('.tar.gz');
                            if (logPeriodFilter === 'current' && !isCurrent) return false;
                            if (logPeriodFilter === 'historical' && isCurrent) return false;
                            if (
                              q &&
                              !f.fileName.toLowerCase().includes(q) &&
                              !f.date.includes(q) &&
                              !f.type.toLowerCase().includes(q)
                            ) {
                              return false;
                            }
                            return true;
                          });
                          const sorted = [...filtered].sort(
                            (a, b) =>
                              a.type.localeCompare(b.type) ||
                              b.date.localeCompare(a.date) ||
                              a.fileName.localeCompare(b.fileName)
                          );
                          let lastGroup = '';
                          return sorted.map((file) => {
                            const isCurrentFile =
                              file.date === todayKey && !file.fileName.endsWith('.tar.gz');
                            const showGroupHeader = file.type !== lastGroup;
                            lastGroup = file.type;
                            const groupCount = sorted.filter((f) => f.type === file.type).length;
                            const isExpanded = expandedLogFile.fileName === file.fileName;
                            return (
                              <React.Fragment key={file.fileName}>
                                {showGroupHeader && (
                                  <tr className="bg-slate-50 dark:bg-slate-800/90">
                                    <td
                                      colSpan={5}
                                      className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-yellow-300"
                                    >
                                      {file.type === 'stats'
                                        ? `STATS · conteiner_log/ (${groupCount})`
                                        : file.type === 'nativo'
                                          ? `DOCKER LOG NATIVO · docker_log_nativo/ (${groupCount})`
                                          : `${file.type.toUpperCase()} (${groupCount})`}
                                    </td>
                                  </tr>
                                )}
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
                                  <div className="inline-flex items-center gap-2">
                                    <span>{file.date}</span>
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-sans font-bold uppercase ${
                                        isCurrentFile
                                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30'
                                          : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                      }`}
                                    >
                                      {isCurrentFile
                                        ? 'Actual'
                                        : file.fileName.endsWith('.tar.gz')
                                          ? 'Histórico · .tar.gz'
                                          : 'Histórico'}
                                    </span>
                                  </div>
                                </td>
                                <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                                  {file.sizeBytes >= 1024
                                    ? `${(file.sizeBytes / 1024).toFixed(1)} KB`
                                    : `${file.sizeBytes} B`}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleLogFile(file)}
                                      title={isExpanded ? t('common.close') : t('settings.viewLogsBtn')}
                                      aria-label={isExpanded ? t('common.close') : t('settings.viewLogsBtn')}
                                      className={`p-1 transition cursor-pointer ${
                                        isExpanded
                                          ? 'text-yellow-500'
                                          : 'text-slate-500 dark:text-slate-400 hover:text-yellow-500 dark:hover:text-yellow-400'
                                      }`}
                                    >
                                      <FileTextIcon className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleDownloadArchive(
                                          `/api/logs/files/${encodeURIComponent(file.fileName)}/download`,
                                          `${file.fileName}.tar.gz`
                                        )
                                      }
                                      title={`Descargar ${file.fileName}.tar.gz`}
                                      aria-label={`Descargar ${file.fileName}.tar.gz`}
                                      className="p-1 text-slate-500 dark:text-slate-400 hover:text-yellow-500 dark:hover:text-yellow-400 transition cursor-pointer"
                                    >
                                      <DownloadIcon className="w-4 h-4" />
                                    </button>
                                  </div>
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
                        });
                        })()}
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

      {/* Restore Backup Dialog */}
      {restoreBackupTarget && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-700 shadow-2xl w-full max-w-md p-5 sm:p-6 space-y-4">
            <h3 className="font-bold text-slate-900 dark:text-white text-lg">
              Restaurar Punto de Backup
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              ¿Seguro que deseas restaurar toda la configuración desde{' '}
              <span className="font-bold font-mono text-slate-900 dark:text-yellow-300 break-all">
                {restoreBackupTarget.fileName}
              </span>
              ? Esto reemplazará ajustes, tareas Cron, hosts, remotos y grupos actuales.
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRestoreBackupTarget(null)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmRestoreBackup}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-sm font-bold cursor-pointer"
              >
                Restaurar ahora
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Backup Dialog */}
      {deleteBackupTarget && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-700 shadow-2xl w-full max-w-sm p-5 sm:p-6 space-y-4">
            <h3 className="font-bold text-slate-900 dark:text-white text-lg">
              Eliminar Punto de Backup
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              ¿Seguro que deseas eliminar{' '}
              <span className="font-bold font-mono text-slate-900 dark:text-white break-all">
                {deleteBackupTarget.fileName}
              </span>
              ?
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteBackupTarget(null)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteBackup}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold cursor-pointer"
              >
                {t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Network Modal */}
      {deleteNetworkTarget && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-700 shadow-2xl w-full max-w-sm p-5 sm:p-6 space-y-4">
            <h3 className="font-bold text-slate-900 dark:text-white text-lg">
              {t('networks.deleteTitle')}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t('networks.deleteConfirm')}{' '}
              <span className="font-bold font-mono text-slate-900 dark:text-white">
                {deleteNetworkTarget.name}
              </span>
              ?
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteNetworkTarget(null)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteNetwork}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold cursor-pointer"
              >
                {t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Image Modal */}
      {deleteImageTarget && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-700 shadow-2xl w-full max-w-sm p-5 sm:p-6 space-y-4">
            <h3 className="font-bold text-slate-900 dark:text-white text-lg">
              {t('images.deleteTitle')}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t('images.deleteConfirm')}{' '}
              <span className="font-bold font-mono text-slate-900 dark:text-white">
                {deleteImageTarget.repository}:{deleteImageTarget.tag}
              </span>
              ?
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteImageTarget(null)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteImage}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold cursor-pointer"
              >
                {t('common.delete')}
              </button>
            </div>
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
