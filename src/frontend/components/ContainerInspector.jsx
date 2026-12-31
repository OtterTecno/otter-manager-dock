import React, { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n/I18nContext.jsx';
import {
  CubeIcon,
  CloseIcon,
  RefreshIcon,
  CopyIcon,
  CheckIcon,
  LinkIcon,
  UnlinkIcon,
  TrashIcon,
  PlayIcon,
  StopIcon
} from './Icons.jsx';
import { ContainerEditor } from './ContainerEditor.jsx';

const TAB_IDS = [
  'logs',
  'console',
  'overview',
  'edit',
  'image',
  'processes',
  'network',
  'mounts',
  'env',
  'labels',
  'security',
  'resources',
  'health'
];

const ANSI_COLORS = {
  30: 'text-slate-500',
  31: 'text-red-400',
  32: 'text-emerald-400',
  33: 'text-yellow-300',
  34: 'text-sky-400',
  35: 'text-fuchsia-400',
  36: 'text-cyan-400',
  37: 'text-slate-100',
  90: 'text-slate-400',
  91: 'text-red-300',
  92: 'text-emerald-300',
  93: 'text-yellow-200',
  94: 'text-sky-300',
  95: 'text-fuchsia-300',
  96: 'text-cyan-300',
  97: 'text-white'
};

function applyTerminalChunk(prevText, chunk) {
  let text = prevText;

  // Handle full-screen clear (`clear` or `top` redraw)
  const clearMatch = chunk.lastIndexOf('\u001b[2J');
  const homeClearMatch = chunk.lastIndexOf('\u001b[H\u001b[J');
  let incoming = chunk;
  if (clearMatch !== -1 || homeClearMatch !== -1) {
    const cutAt = Math.max(clearMatch + 4, homeClearMatch + 6);
    text = '';
    incoming = chunk.slice(cutAt);
  }

  // Strip bell and non-SGR/non-erase control sequences
  incoming = incoming
    .replace(/\u0007/g, '')
    .replace(/\u001b\[[0-9;?]*[A-GI-JL-Za-z]/g, (seq) => (seq.endsWith('m') || seq.endsWith('K') ? seq : ''));

  const lines = text.split('\n');
  let curLine = lines.pop() ?? '';

  let i = 0;
  while (i < incoming.length) {
    const ch = incoming[i];

    if (ch === '\r') {
      if (incoming[i + 1] === '\n') {
        lines.push(curLine);
        curLine = '';
        i += 2;
      } else {
        // Carriage return: reset current line for overwrite (used by Tab autocomplete & progress bars)
        curLine = '';
        i += 1;
      }
      continue;
    }

    if (ch === '\n') {
      lines.push(curLine);
      curLine = '';
      i += 1;
      continue;
    }

    if (ch === '\b') {
      if (incoming[i + 1] === ' ' && incoming[i + 2] === '\b') {
        curLine = curLine.slice(0, -1);
        i += 3;
      } else {
        curLine = curLine.slice(0, -1);
        i += 1;
      }
      continue;
    }

    if (ch === '\u001b' && incoming[i + 1] === '[') {
      const m = /^\u001b\[[0-9;]*[mK]/.exec(incoming.slice(i));
      if (m) {
        if (m[0].endsWith('m')) {
          curLine += m[0];
        }
        // \x1b[K (erase to end of line) is already handled by curLine slice
        i += m[0].length;
        continue;
      }
    }

    curLine += ch;
    i += 1;
  }

  lines.push(curLine);
  const result = lines.join('\n');
  return result.length > 30000 ? result.slice(-30000) : result;
}

function AnsiOutput({ text, showCursor = false, focused = false }) {
  // Strip non-SGR ANSI sequences and normalize CRLF
  const cleaned = String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\u001b\[[0-9;?]*[A-LN-Za-z]/g, '');

  const parts = cleaned.split(/(\u001b\[[0-9;]*m)/g);
  let colorClass = 'text-slate-200';
  let bold = false;

  return (
    <pre className="whitespace-pre-wrap break-all leading-relaxed">
      {parts.map((part, idx) => {
        const match = /^\u001b\[([0-9;]*)m$/.exec(part);
        if (match) {
          const codes = (match[1] || '0').split(';').map((n) => Number(n || 0));
          for (const code of codes) {
            if (code === 0) {
              colorClass = 'text-slate-200';
              bold = false;
            } else if (code === 1) {
              bold = true;
            } else if (ANSI_COLORS[code]) {
              colorClass = ANSI_COLORS[code];
            }
          }
          return null;
        }
        if (!part) return null;
        return (
          <span key={idx} className={`${colorClass}${bold ? ' font-bold' : ''}`}>
            {part}
          </span>
        );
      })}
      {showCursor && (
        <span
          aria-hidden="true"
          className={focused ? 'terminal-cursor' : 'terminal-cursor-idle'}
        />
      )}
    </pre>
  );
}

function StatTile({ label, value, badge = null }) {
  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 px-3.5 py-3">
      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{label}</p>
      <div className="mt-1">
        {badge ? (
          badge
        ) : (
          <p className="text-sm font-bold font-mono text-slate-900 dark:text-white break-all">
            {value}
          </p>
        )}
      </div>
    </div>
  );
}

export function ContainerInspector({
  hostId,
  details,
  loading,
  initialTab = 'logs',
  initialConsoleConfig = null,
  readOnly = false,
  onUpdated,
  onClose
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState(initialTab);
  const [showJson, setShowJson] = useState(false);
  const [logs, setLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState('');
  const [liveLogs, setLiveLogs] = useState(true);
  const [liveStats, setLiveStats] = useState(null);
  const [cpuHistory, setCpuHistory] = useState([]);
  const [topData, setTopData] = useState({ titles: [], processes: [] });
  const [topLoading, setTopLoading] = useState(false);
  const [topError, setTopError] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [expandedLayer, setExpandedLayer] = useState(null);
  const [consoleShell, setConsoleShell] = useState(initialConsoleConfig?.shell || 'sh');
  const [consoleUser, setConsoleUser] = useState(initialConsoleConfig?.user || 'root');
  const [consoleConnected, setConsoleConnected] = useState(Boolean(initialConsoleConfig));
  const [consoleFocused, setConsoleFocused] = useState(false);
  const [ttyOutput, setTtyOutput] = useState('');
  const logsBoxRef = useRef(null);
  const consoleBoxRef = useRef(null);
  const consoleWsRef = useRef(null);

  useEffect(() => {
    if (initialConsoleConfig) {
      setConsoleShell(initialConsoleConfig.shell || 'sh');
      setConsoleUser(initialConsoleConfig.user || 'root');
      setConsoleConnected(true);
    }
  }, [initialConsoleConfig]);

  useEffect(() => {
    if (tab !== 'console' || !consoleConnected || !hostId || !details?.id || !details.state?.running) {
      if (consoleWsRef.current && consoleWsRef.current.readyState === WebSocket.OPEN) {
        consoleWsRef.current.close();
      }
      consoleWsRef.current = null;
      return;
    }

    let disposed = false;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const qs = new URLSearchParams({
      hostId,
      containerId: details.id,
      shell: consoleShell,
      user: consoleUser
    });
    const ws = new WebSocket(`${proto}//${window.location.host}/api/ws/exec?${qs.toString()}`);
    consoleWsRef.current = ws;
    setTtyOutput(`Connecting to ${details.name} (/bin/${consoleShell}, user=${consoleUser})...\n`);

    ws.onopen = () => {
      if (disposed) {
        ws.close();
        return;
      }
      consoleBoxRef.current?.focus();
    };

    ws.onmessage = (event) => {
      if (disposed) return;
      const chunk = String(event.data || '');
      setTtyOutput((prev) => applyTerminalChunk(prev, chunk));
    };

    ws.onclose = () => {
      if (!disposed) {
        setConsoleConnected(false);
        setTtyOutput((prev) => `${prev}\n[Sesión cerrada]\n`);
      }
    };

    return () => {
      disposed = true;
      if (ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
      if (consoleWsRef.current === ws) {
        consoleWsRef.current = null;
      }
    };
  }, [tab, consoleConnected, hostId, details?.id, details?.name, details?.state?.running, consoleShell, consoleUser]);

  useEffect(() => {
    if (tab === 'console' && consoleBoxRef.current) {
      consoleBoxRef.current.scrollTop = consoleBoxRef.current.scrollHeight;
    }
  }, [ttyOutput, tab]);

  function handleConsoleKeyDown(e) {
    const ws = consoleWsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    if (e.ctrlKey && !e.altKey && !e.metaKey) {
      const key = e.key.toLowerCase();
      if (key === 'c') {
        e.preventDefault();
        ws.send('\x03');
        return;
      }
      if (key === 'd') {
        e.preventDefault();
        ws.send('\x04');
        return;
      }
      if (key === 'l') {
        e.preventDefault();
        ws.send('\x0c');
        setTtyOutput('');
        return;
      }
      return;
    }

    if (e.metaKey || e.altKey) return;

    const special = {
      Enter: '\r',
      Backspace: '\x7f',
      Tab: '\t',
      Escape: '\x1b',
      ArrowUp: '\x1b[A',
      ArrowDown: '\x1b[B',
      ArrowRight: '\x1b[C',
      ArrowLeft: '\x1b[D'
    };

    if (special[e.key]) {
      e.preventDefault();
      ws.send(special[e.key]);
    } else if (e.key.length === 1) {
      e.preventDefault();
      ws.send(e.key);
    }
  }

  function handleCopyText(key, text) {
    if (!text || text === '—') return;
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? '' : prev));
      }, 1500);
    });
  }

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, details?.id]);

  const loadLogs = useCallback(
    async ({ silent = false } = {}) => {
      if (!hostId || !details?.id) return;
      if (!silent) setLogsLoading(true);
      setLogsError('');
      try {
        const res = await api.getHostContainerLogs(hostId, details.id, 200, silent);
        setLogs(res.data || []);
      } catch (err) {
        setLogsError(err.message || 'No se pudieron cargar los logs');
      } finally {
        if (!silent) setLogsLoading(false);
      }
    },
    [hostId, details?.id]
  );

  useEffect(() => {
    if (tab !== 'logs' || !details?.id) return;
    loadLogs({ silent: false });

    if (!liveLogs) return;
    const timer = window.setInterval(() => {
      loadLogs({ silent: true });
    }, 2000);

    return () => window.clearInterval(timer);
  }, [tab, details?.id, liveLogs, loadLogs]);

  useEffect(() => {
    if (tab === 'logs' && liveLogs && logsBoxRef.current) {
      logsBoxRef.current.scrollTop = logsBoxRef.current.scrollHeight;
    }
  }, [logs, tab, liveLogs]);

  useEffect(() => {
    if (tab !== 'overview' || !hostId || !details?.id || !details.state?.running) {
      setLiveStats(null);
      setCpuHistory([]);
      return;
    }

    let cancelled = false;
    async function pollStats() {
      try {
        const res = await api.getHostContainerStats(hostId, details.id);
        if (cancelled || !res?.data) return;
        setLiveStats(res.data);
        setCpuHistory((prev) => [...prev.slice(-11), res.data.cpuPercent]);
      } catch {
        // Ignore transient polling errors
      }
    }

    pollStats();
    const timer = window.setInterval(pollStats, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [tab, hostId, details?.id, details?.state?.running]);

  const loadProcesses = useCallback(async () => {
    if (!hostId || !details?.id || !details.state?.running) {
      setTopData({ titles: [], processes: [] });
      return;
    }
    setTopLoading(true);
    setTopError('');
    try {
      const res = await api.getHostContainerProcesses(hostId, details.id);
      setTopData(res.data || { titles: [], processes: [] });
    } catch (err) {
      setTopError(err.message || 'No se pudieron cargar los procesos');
    } finally {
      setTopLoading(false);
    }
  }, [hostId, details?.id, details?.state?.running]);

  useEffect(() => {
    if (tab === 'processes' && details?.id) {
      loadProcesses();
    }
  }, [tab, details?.id, loadProcesses]);

  if (loading) {
    return (
      <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
        {t('inspector.loading')}
      </div>
    );
  }

  if (!details) return null;

  const labelEntries = Object.entries(details.labels || {});

  return (
    <div className="rounded-2xl bg-slate-50 dark:bg-slate-950 border border-yellow-200 dark:border-slate-800 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 bg-yellow-50/80 dark:bg-slate-900 border-b border-yellow-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <CubeIcon className="w-4 h-4 text-yellow-500 shrink-0" />
          <span className="text-sm font-bold text-slate-900 dark:text-white">
            {t('inspector.title')}
          </span>
          <span className="text-sm font-mono text-slate-600 dark:text-slate-300 truncate">
            {details.name}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowJson((prev) => !prev)}
            className={`px-2.5 py-1 rounded-lg border text-xs font-mono font-bold transition cursor-pointer ${
              showJson
                ? 'bg-yellow-400 text-slate-900 border-yellow-500'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-yellow-200 dark:border-slate-700 hover:border-yellow-400'
            }`}
          >
            {'<>'} JSON
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tabs Bar */}
      {!showJson && (
        <div className="px-3 py-2 bg-white dark:bg-slate-900/60 border-b border-yellow-100 dark:border-slate-800 flex items-center gap-1 overflow-x-auto">
          {TAB_IDS.filter((id) => !(readOnly && (id === 'console' || id === 'edit'))).map(
            (tabId) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setTab(tabId)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  tab === tabId
                    ? 'bg-yellow-400 text-slate-900 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-yellow-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t(`inspector.tabs.${tabId}`)}
              </button>
            )
          )}
        </div>
      )}

      {/* Content */}
      <div className="p-4">
        {showJson ? (
          <pre className="rounded-xl bg-slate-950 text-slate-100 border border-slate-800 p-4 text-xs font-mono overflow-x-auto max-h-96">
            {JSON.stringify(details, null, 2)}
          </pre>
        ) : tab === 'console' ? (
          !details.state?.running ? (
            <p className="text-xs text-slate-400 text-center py-6">
              {t('inspector.consoleStopped')}
            </p>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={consoleShell}
                    disabled={consoleConnected}
                    onChange={(e) => setConsoleShell(e.target.value)}
                    className="rounded-lg border border-yellow-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-yellow-400 disabled:opacity-60"
                  >
                    <option value="sh">Shell (/bin/sh)</option>
                    <option value="bash">Bash (/bin/bash)</option>
                  </select>
                  <select
                    value={consoleUser}
                    disabled={consoleConnected}
                    onChange={(e) => setConsoleUser(e.target.value)}
                    className="rounded-lg border border-yellow-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-yellow-400 disabled:opacity-60"
                  >
                    <option value="root">User: root</option>
                    <option value="node">User: node</option>
                    <option value="default">User: default</option>
                  </select>
                  {consoleConnected ? (
                    <button
                      type="button"
                      onClick={() => setConsoleConnected(false)}
                      title={t('hosts.disconnect')}
                      aria-label={t('hosts.disconnect')}
                      className="p-1 text-red-500 hover:text-red-400 cursor-pointer transition"
                    >
                      <UnlinkIcon className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConsoleConnected(true)}
                      title={t('hosts.connect')}
                      aria-label={t('hosts.connect')}
                      className="p-1 text-emerald-500 hover:text-emerald-400 cursor-pointer transition"
                    >
                      <LinkIcon className="w-4 h-4" />
                    </button>
                  )}
                  {consoleConnected && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      {t('hosts.statusConnected')}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setTtyOutput('')}
                  title={t('inspector.consoleClear')}
                  aria-label={t('inspector.consoleClear')}
                  className="p-1 text-slate-400 hover:text-yellow-500 cursor-pointer transition"
                >
                  <TrashIcon className="w-4 h-4" />
                </button>
              </div>

              <div
                ref={consoleBoxRef}
                tabIndex={0}
                onKeyDown={handleConsoleKeyDown}
                onFocus={() => setConsoleFocused(true)}
                onBlur={() => setConsoleFocused(false)}
                onClick={() => consoleBoxRef.current?.focus()}
                className="rounded-xl bg-slate-950 text-slate-100 border border-slate-800 focus:border-yellow-400 focus:outline-none p-4 h-72 overflow-y-auto font-mono text-xs cursor-text"
              >
                {!consoleConnected ? (
                  <p className="text-slate-500">
                    Selecciona Shell y User y haz clic en {t('hosts.connect')} para iniciar la consola interactiva (soporta top, Ctrl+C, q, cd, etc.).
                  </p>
                ) : (
                  <div className="inline">
                    <AnsiOutput text={ttyOutput} showCursor focused={consoleFocused} />
                  </div>
                )}
              </div>
            </div>
          )
        ) : tab === 'overview' ? (
          <div className="space-y-4">
            {/* Live Monitoring Cards */}
            {details.state?.running && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {/* CPU Card */}
                <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-200 dark:border-slate-800 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-yellow-400 animate-pulse" />
                      CPU
                    </span>
                    <span className="font-mono font-black text-slate-900 dark:text-white">
                      {liveStats ? `${liveStats.cpuPercent}%` : '—'}
                    </span>
                  </div>
                  <svg viewBox="0 0 120 28" className="w-full h-7 overflow-visible">
                    <polyline
                      fill="none"
                      stroke="#facc15"
                      strokeWidth="2"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={
                        cpuHistory.length > 1
                          ? cpuHistory
                              .map((val, idx) => {
                                const x = (idx / Math.max(1, cpuHistory.length - 1)) * 120;
                                const y = 26 - Math.min(100, val) * 0.24;
                                return `${x.toFixed(1)},${y.toFixed(1)}`;
                              })
                              .join(' ')
                          : '0,26 120,26'
                      }
                    />
                  </svg>
                </div>

                {/* Memory Card */}
                <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-200 dark:border-slate-800 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-600 dark:text-slate-300">
                      {t('inspector.fields.memory')}
                    </span>
                    <span className="font-mono font-black text-slate-900 dark:text-white">
                      {liveStats ? `${liveStats.memoryPercent}%` : '—'}
                    </span>
                  </div>
                  <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, liveStats?.memoryPercent || 0)}%`
                      }}
                    />
                  </div>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {liveStats ? `${liveStats.memoryUsed} / ${liveStats.memoryLimit}` : '—'}
                  </p>
                </div>

                {/* Network I/O Card */}
                <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-200 dark:border-slate-800 p-3.5 space-y-1.5 text-xs">
                  <span className="font-bold text-slate-600 dark:text-slate-300 block">
                    Network I/O
                  </span>
                  <div className="flex items-center justify-between font-mono">
                    <span className="text-slate-400">RX:</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {liveStats ? liveStats.networkRx : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-mono">
                    <span className="text-slate-400">TX:</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {liveStats ? liveStats.networkTx : '—'}
                    </span>
                  </div>
                </div>

                {/* Disk I/O Card */}
                <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-200 dark:border-slate-800 p-3.5 space-y-1.5 text-xs">
                  <span className="font-bold text-slate-600 dark:text-slate-300 block">
                    Disk I/O
                  </span>
                  <div className="flex items-center justify-between font-mono">
                    <span className="text-slate-400">Read:</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {liveStats ? liveStats.diskRead : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-mono">
                    <span className="text-slate-400">Write:</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {liveStats ? liveStats.diskWrite : '—'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <StatTile label={t('inspector.fields.containerId')} value={details.shortId} />
              <StatTile label={t('inspector.fields.image')} value={details.image} />
              <StatTile label={t('inspector.fields.status')} value={details.state.status} />
              <StatTile label={t('inspector.fields.pid')} value={String(details.state.pid)} />
              <StatTile label={t('inspector.fields.stack')} value={details.stack || '—'} />
              {details.composeWorkingDir && (
                <StatTile
                  label={t('inspector.fields.composeWorkingDir')}
                  value={details.composeWorkingDir}
                />
              )}
              {details.composeConfigFiles && (
                <StatTile
                  label={t('inspector.fields.composeConfigFiles')}
                  value={details.composeConfigFiles}
                />
              )}
              <StatTile
                label={t('inspector.fields.restartPolicy')}
                value={`${details.restartPolicy} (${details.state.restartCount})`}
              />
              <StatTile label={t('inspector.fields.hostname')} value={details.hostname} />
              <StatTile label={t('inspector.fields.workingDir')} value={details.workingDir} />
              <StatTile
                label={t('inspector.fields.created')}
                value={details.created ? new Date(details.created).toLocaleString() : '—'}
              />
              <StatTile
                label={t('inspector.fields.startedAt')}
                value={
                  details.state.startedAt
                    ? new Date(details.state.startedAt).toLocaleString()
                    : '—'
                }
              />
              <StatTile label={t('inspector.fields.entrypoint')} value={details.entrypoint || '—'} />
              <StatTile label={t('inspector.fields.cmd')} value={details.cmd || '—'} />
              <div className="sm:col-span-2 rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 px-3.5 py-3">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  {t('inspector.fields.ports')}
                </p>
                {Array.isArray(details.ports) && details.ports.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {details.ports.map((p, idx) => (
                      <span
                        key={`${p}-${idx}`}
                        className="px-2.5 py-1 rounded-lg bg-yellow-100 dark:bg-yellow-400/20 text-slate-900 dark:text-yellow-300 font-mono text-xs font-bold"
                      >
                        {p}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm font-mono font-bold text-slate-400">—</p>
                )}
              </div>

              <div className="sm:col-span-2 rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 px-3.5 py-3">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  {t('inspector.tabs.network')} / IP
                </p>
                {Array.isArray(details.networks) && details.networks.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {details.networks.map((n) => (
                      <span
                        key={n.name}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-mono text-xs font-bold"
                      >
                        <span className="text-yellow-600 dark:text-yellow-400">{n.name}:</span>{' '}
                        {n.ip}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm font-mono font-bold text-slate-400">—</p>
                )}
              </div>
            </div>
          </div>
        ) : tab === 'logs' ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                {t('inspector.logsHeader')}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLiveLogs((prev) => !prev)}
                  title={liveLogs ? 'LIVE (Pausar)' : 'PAUSED (Reanudar)'}
                  aria-label={liveLogs ? 'Pause live logs' : 'Resume live logs'}
                  className={`p-1 transition cursor-pointer ${
                    liveLogs
                      ? 'text-emerald-500 hover:text-emerald-400'
                      : 'text-slate-400 hover:text-yellow-500'
                  }`}
                >
                  {liveLogs ? <StopIcon className="w-4 h-4" /> : <PlayIcon className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => loadLogs({ silent: false })}
                  disabled={logsLoading}
                  title={t('inspector.refresh')}
                  aria-label={t('inspector.refresh')}
                  className="p-1 text-slate-500 dark:text-slate-400 hover:text-yellow-500 cursor-pointer disabled:opacity-40 transition"
                >
                  <RefreshIcon className={`w-4 h-4 ${logsLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
            {logsError && (
              <p className="text-xs text-red-500">{logsError}</p>
            )}
            <div
              ref={logsBoxRef}
              className="rounded-xl bg-slate-950 text-slate-100 border border-slate-800 p-3.5 max-h-80 overflow-y-auto font-mono text-xs space-y-1"
            >
              {logsLoading ? (
                <p className="text-slate-400 text-center py-4">{t('inspector.loadingLogs')}</p>
              ) : logs.length === 0 ? (
                <p className="text-slate-400 text-center py-4">{t('inspector.noLogs')}</p>
              ) : (
                logs.map((line, idx) => (
                  <p key={idx} className="break-all leading-relaxed text-slate-200">
                    {line}
                  </p>
                ))
              )}
            </div>
          </div>
        ) : tab === 'edit' ? (
          <ContainerEditor
            hostId={hostId}
            details={details}
            onUpdated={() => {
              onUpdated?.();
              onClose?.();
            }}
            onCancel={() => setTab('overview')}
          />
        ) : tab === 'image' ? (
          details.imageDetails ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <StatTile label={t('inspector.fields.image')} value={details.image} />
                <StatTile label="Image ID" value={details.imageDetails.shortId} />
                <StatTile
                  label="OS / Arch"
                  value={`${details.imageDetails.os} / ${details.imageDetails.architecture}`}
                />
                <StatTile label="Size" value={details.imageDetails.size} />
                <StatTile
                  label={t('inspector.fields.created')}
                  value={
                    details.imageDetails.created
                      ? new Date(details.imageDetails.created).toLocaleString()
                      : '—'
                  }
                />
                <StatTile label="Docker Version" value={details.imageDetails.dockerVersion} />
                <StatTile label="Author" value={details.imageDetails.author} />
                <StatTile
                  label="Layers"
                  value={String(details.imageDetails.layers.length)}
                />
              </div>

              {details.imageDetails.repoTags.length > 0 && (
                <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 px-3.5 py-3">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                    Tags
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {details.imageDetails.repoTags.map((tag) => (
                      <span
                        key={tag}
                        className="px-2.5 py-1 rounded-lg bg-yellow-100 dark:bg-yellow-400/20 text-slate-900 dark:text-yellow-300 font-mono text-xs font-bold"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              )}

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

              {/* Layer Stack History */}
              {Array.isArray(details.imageDetails.history) &&
                details.imageDetails.history.length > 0 && (
                  <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 p-3.5 space-y-2">
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      {t('inspector.layerStackTitle')}
                    </p>
                    <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
                      {(() => {
                        const maxBytes = Math.max(
                          1,
                          ...details.imageDetails.history.map((h) => h.sizeBytes || 0)
                        );
                        return details.imageDetails.history.map((layer) => {
                          const isOpen = expandedLayer === layer.index;
                          const pct =
                            layer.sizeBytes > 0
                              ? Math.max(8, Math.round((layer.sizeBytes / maxBytes) * 100))
                              : 12;
                          const barColor =
                            layer.instruction === 'RUN'
                              ? 'bg-sky-500'
                              : layer.instruction === 'COPY' || layer.instruction === 'ADD'
                                ? 'bg-violet-500'
                                : layer.instruction === 'CMD' || layer.instruction === 'ENTRYPOINT'
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500';

                          return (
                            <div
                              key={layer.index}
                              className="rounded-xl border border-slate-100 dark:border-slate-800 overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedLayer(isOpen ? null : layer.index)
                                }
                                className="w-full px-3 py-2 bg-slate-50/70 dark:bg-slate-800/50 hover:bg-yellow-50/60 dark:hover:bg-slate-800 flex items-center gap-3 text-xs cursor-pointer transition"
                              >
                                <span className="text-slate-400 font-mono w-7 text-left shrink-0">
                                  #{layer.index}
                                </span>
                                <div className="flex-1 h-6 rounded-md bg-slate-200/70 dark:bg-slate-900 overflow-hidden relative">
                                  <div
                                    className={`h-full ${barColor} rounded-md flex items-center px-2 text-[11px] font-mono font-bold text-white whitespace-nowrap`}
                                    style={{ width: `${pct}%` }}
                                  >
                                    {layer.size} · {layer.instruction}
                                  </div>
                                </div>
                                <span className="font-mono text-slate-600 dark:text-slate-300 w-20 text-right shrink-0">
                                  {layer.size}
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
                                <div className="px-3.5 py-2.5 bg-slate-950 text-slate-200 font-mono text-[11px] flex items-start justify-between gap-2">
                                  <span className="break-all leading-relaxed">
                                    {layer.command}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCopyText(`hist-${layer.index}`, layer.command)
                                    }
                                    title="Copiar comando"
                                    className={`p-1 shrink-0 cursor-pointer ${
                                      copiedKey === `hist-${layer.index}`
                                        ? 'text-emerald-400'
                                        : 'text-slate-400 hover:text-yellow-400'
                                    }`}
                                  >
                                    {copiedKey === `hist-${layer.index}` ? (
                                      <CheckIcon className="w-3.5 h-3.5" />
                                    ) : (
                                      <CopyIcon className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>
                )}

              {details.imageDetails.layers.length > 0 && (
                <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 p-3.5 space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    RootFS Layers ({details.imageDetails.layers.length})
                  </p>
                  <div className="max-h-48 overflow-y-auto font-mono text-[11px] space-y-1 text-slate-600 dark:text-slate-300">
                    {details.imageDetails.layers.map((layer, idx) => (
                      <div
                        key={`${layer}-${idx}`}
                        className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-1 last:border-b-0"
                      >
                        <span className="truncate" title={layer}>
                          <span className="text-slate-400 mr-2">#{idx + 1}</span>
                          {layer}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyText(`layer-${idx}`, layer)}
                          title="Copiar SHA"
                          className={`p-1 shrink-0 cursor-pointer ${
                            copiedKey === `layer-${idx}`
                              ? 'text-emerald-500'
                              : 'text-slate-400 hover:text-yellow-500'
                          }`}
                        >
                          {copiedKey === `layer-${idx}` ? (
                            <CheckIcon className="w-3 h-3" />
                          ) : (
                            <CopyIcon className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-400 text-center py-6">—</p>
          )
        ) : tab === 'processes' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                {topData.processes.length} {t('inspector.processesCount')}
              </span>
              <button
                type="button"
                onClick={loadProcesses}
                disabled={topLoading}
                className="px-2.5 py-1 rounded-lg bg-yellow-100 dark:bg-slate-800 hover:bg-yellow-200 dark:hover:bg-slate-700 text-slate-900 dark:text-yellow-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshIcon className={`w-3.5 h-3.5 ${topLoading ? 'animate-spin' : ''}`} />
                {t('inspector.refresh')}
              </button>
            </div>
            {topError && <p className="text-xs text-red-500">{topError}</p>}
            {topLoading ? (
              <p className="text-xs text-slate-400 text-center py-6">Cargando procesos...</p>
            ) : topData.processes.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">
                {t('inspector.noProcesses')}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-yellow-100 dark:border-slate-800 bg-white dark:bg-slate-900">
                <table className="w-full text-left border-collapse font-mono text-xs">
                  <thead>
                    <tr className="bg-yellow-50 dark:bg-slate-800/70 border-b border-yellow-100 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                      <th className="px-3 py-2.5">#</th>
                      {topData.titles.map((title) => (
                        <th key={title} className="px-3 py-2.5 whitespace-nowrap">
                          {title}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-yellow-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                    {topData.processes.map((row, idx) => (
                      <tr
                        key={idx}
                        className="hover:bg-yellow-50/40 dark:hover:bg-slate-800/40 transition"
                      >
                        <td className="px-3 py-2 text-slate-400">{idx + 1}</td>
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className={`px-3 py-2 ${
                              cIdx === row.length - 1 ? 'break-all' : 'whitespace-nowrap'
                            }`}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : tab === 'network' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <StatTile label={t('inspector.fields.networkMode')} value={details.networkMode} />
              <StatTile label={t('inspector.fields.hostname')} value={details.hostname} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {details.networks.map((n) => (
                <div
                  key={n.name}
                  className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 p-3.5 text-xs space-y-1"
                >
                  <p className="font-bold text-yellow-600 dark:text-yellow-400">{n.name}</p>
                  <p className="font-mono text-slate-700 dark:text-slate-300">IP: {n.ip}</p>
                  <p className="font-mono text-slate-500 dark:text-slate-400">
                    Gateway: {n.gateway} · MAC: {n.mac}
                  </p>
                </div>
              ))}
            </div>
          </div>
        ) : tab === 'mounts' ? (
          details.mounts.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">{t('inspector.noMounts')}</p>
          ) : (
            <div className="space-y-2.5">
              {details.mounts.map((m, idx) => {
                const srcKey = `src-${idx}`;
                const dstKey = `dst-${idx}`;
                return (
                  <div
                    key={`${m.destination}-${idx}`}
                    className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 p-3.5 text-xs space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-yellow-100 dark:bg-yellow-400/20 text-slate-900 dark:text-yellow-300 font-bold uppercase text-[10px]">
                          {m.type}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-bold text-[10px] uppercase ${
                            m.rw
                              ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {m.rw ? 'RW' : 'RO'}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        Propagation:{' '}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {m.propagation || 'rprivate'}
                        </strong>
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono">
                      <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block text-[10px] font-sans font-bold uppercase text-slate-400">
                            Source
                          </span>
                          <span className="block truncate text-slate-700 dark:text-slate-200" title={m.source}>
                            {m.source}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyText(srcKey, m.source)}
                          title="Copiar origen"
                          aria-label="Copiar origen"
                          className={`p-1 shrink-0 transition cursor-pointer ${
                            copiedKey === srcKey
                              ? 'text-emerald-500'
                              : 'text-slate-400 hover:text-yellow-500'
                          }`}
                        >
                          {copiedKey === srcKey ? (
                            <CheckIcon className="w-3.5 h-3.5" />
                          ) : (
                            <CopyIcon className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block text-[10px] font-sans font-bold uppercase text-slate-400">
                            Destination
                          </span>
                          <span
                            className="block truncate text-slate-700 dark:text-slate-200"
                            title={m.destination}
                          >
                            {m.destination}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyText(dstKey, m.destination)}
                          title="Copiar destino"
                          aria-label="Copiar destino"
                          className={`p-1 shrink-0 transition cursor-pointer ${
                            copiedKey === dstKey
                              ? 'text-emerald-500'
                              : 'text-slate-400 hover:text-yellow-500'
                          }`}
                        >
                          {copiedKey === dstKey ? (
                            <CheckIcon className="w-3.5 h-3.5" />
                          ) : (
                            <CopyIcon className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : tab === 'env' ? (
          details.env.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">{t('inspector.noEnv')}</p>
          ) : (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 p-3.5 max-h-64 overflow-y-auto font-mono text-xs space-y-1 text-slate-700 dark:text-slate-300">
              {details.env.map((e, idx) => (
                <p key={idx} className="break-all">
                  {e}
                </p>
              ))}
            </div>
          )
        ) : tab === 'labels' ? (
          labelEntries.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">{t('inspector.noLabels')}</p>
          ) : (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 p-3.5 max-h-64 overflow-y-auto font-mono text-xs space-y-1.5">
              {labelEntries.map(([k, v]) => (
                <div key={k} className="break-all">
                  <span className="text-yellow-600 dark:text-yellow-400 font-bold">{k}:</span>{' '}
                  <span className="text-slate-700 dark:text-slate-300">{String(v)}</span>
                </div>
              ))}
            </div>
          )
        ) : tab === 'security' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <StatTile
              label={t('inspector.fields.privileged')}
              badge={
                <span
                  className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-bold ${
                    details.security.privileged
                      ? 'bg-red-500/20 text-red-500'
                      : 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300'
                  }`}
                >
                  {details.security.privileged ? t('inspector.enabled') : t('inspector.disabled')}
                </span>
              }
            />
            <StatTile
              label={t('inspector.fields.readonlyRootfs')}
              value={details.security.readonlyRootfs ? t('inspector.yes') : t('inspector.no')}
            />
            <StatTile label={t('inspector.fields.user')} value={details.security.user} />
            <StatTile
              label={t('inspector.fields.capAdd')}
              value={details.security.capAdd.length ? details.security.capAdd.join(', ') : 'none'}
            />
            <StatTile
              label={t('inspector.fields.capDrop')}
              value={details.security.capDrop.length ? details.security.capDrop.join(', ') : 'none'}
            />
            <StatTile
              label={t('inspector.fields.securityOpt')}
              value={
                details.security.securityOpt.length
                  ? details.security.securityOpt.join(', ')
                  : 'default'
              }
            />
          </div>
        ) : tab === 'resources' ? (
          <div className="space-y-4">
            <div>
              <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2.5">
                {t('inspector.resourceLimits')}
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <StatTile label={t('inspector.fields.cpuShares')} value={details.resources.cpuShares} />
                <StatTile label={t('inspector.fields.cpus')} value={details.resources.cpus} />
                <StatTile label={t('inspector.fields.memory')} value={details.resources.memory} />
                <StatTile label={t('inspector.fields.memorySwap')} value={details.resources.memorySwap} />
                <StatTile
                  label={t('inspector.fields.memoryReservation')}
                  value={details.resources.memoryReservation}
                />
                <StatTile label={t('inspector.fields.pidsLimit')} value={details.resources.pidsLimit} />
                <StatTile
                  label={t('inspector.fields.oomKill')}
                  badge={
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-bold ${
                        details.resources.oomKillDisabled
                          ? 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          : 'bg-yellow-400 text-slate-900'
                      }`}
                    >
                      {details.resources.oomKillDisabled
                        ? t('inspector.disabled')
                        : t('inspector.enabled')}
                    </span>
                  }
                />
                <StatTile
                  label={t('inspector.fields.cpuPeriodQuota')}
                  value={details.resources.cpuPeriodQuota}
                />
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2.5">
                {t('inspector.cgroupSettings')}
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <StatTile label={t('inspector.fields.cgroup')} value={details.resources.cgroup} />
                <StatTile
                  label={t('inspector.fields.cgroupParent')}
                  value={details.resources.cgroupParent}
                />
                <StatTile
                  label={t('inspector.fields.cgroupnsMode')}
                  value={details.resources.cgroupnsMode}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <StatTile label={t('inspector.fields.healthStatus')} value={details.health.status} />
              <StatTile
                label={t('inspector.fields.failingStreak')}
                value={String(details.health.failingStreak)}
              />
              <StatTile label={t('inspector.fields.testCommand')} value={details.health.test} />
            </div>
            {details.health.log.length > 0 && (
              <div className="rounded-xl bg-slate-950 text-slate-100 border border-slate-800 p-3 font-mono text-xs space-y-1.5 max-h-48 overflow-y-auto">
                {details.health.log.map((item, idx) => (
                  <div key={idx} className="border-b border-slate-800 pb-1.5 last:border-b-0">
                    <span className="text-slate-400 mr-2">
                      {item.End ? new Date(item.End).toLocaleString() : ''}
                    </span>
                    <span
                      className={item.ExitCode === 0 ? 'text-emerald-400' : 'text-red-400'}
                    >
                      [exit {item.ExitCode}]
                    </span>{' '}
                    <span className="text-slate-200 break-all">{item.Output}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
