import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n/I18nContext.jsx';
import { useToast } from './ToastContext.jsx';
import {
  FileTextIcon,
  TerminalIcon,
  TrashIcon,
  LinkIcon,
  UnlinkIcon,
  CheckIcon,
  SearchIcon,
  ActivityIcon
} from './Icons.jsx';

const STORAGE_KEY = 'otter_saved_workspaces_v3';
const MAX_LINES = 500;

// Exact 6 Windows 11 Snap Layouts
const SNAP_LAYOUTS = [
  {
    id: 'split-50-50',
    label: '50% / 50%',
    zones: [
      { x: 0, y: 0, w: 50, h: 100 },
      { x: 50, y: 0, w: 50, h: 100 }
    ]
  },
  {
    id: 'split-67-33',
    label: '66% / 33%',
    zones: [
      { x: 0, y: 0, w: 66.6667, h: 100 },
      { x: 66.6667, y: 0, w: 33.3333, h: 100 }
    ]
  },
  {
    id: 'cols-3-equal',
    label: '33% / 33% / 33%',
    zones: [
      { x: 0, y: 0, w: 33.3333, h: 100 },
      { x: 33.3333, y: 0, w: 33.3333, h: 100 },
      { x: 66.6667, y: 0, w: 33.3333, h: 100 }
    ]
  },
  {
    id: 'left-two-right',
    label: '50% | 25% + 25%',
    zones: [
      { x: 0, y: 0, w: 50, h: 100 },
      { x: 50, y: 0, w: 50, h: 50 },
      { x: 50, y: 50, w: 50, h: 50 }
    ]
  },
  {
    id: 'quad-2x2',
    label: '2×2 (4 paneles)',
    zones: [
      { x: 0, y: 0, w: 50, h: 50 },
      { x: 50, y: 0, w: 50, h: 50 },
      { x: 0, y: 50, w: 50, h: 50 },
      { x: 50, y: 50, w: 50, h: 50 }
    ]
  },
  {
    id: 'cols-25-50-25',
    label: '25% / 50% / 25%',
    zones: [
      { x: 0, y: 0, w: 25, h: 100 },
      { x: 25, y: 0, w: 50, h: 100 },
      { x: 75, y: 0, w: 25, h: 100 }
    ]
  }
];

function loadSavedViews() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function applyTerminalChunk(prevText, chunk) {
  let text = prevText;
  let incoming = String(chunk || '');

  // Handle full-screen clear / cursor-home redraws (`clear`, `top`, `watch`, BusyBox top)
  const redrawRegex = /\u001b\[(?:2J|(?:1;1)?H(?:\u001b\[[02]?J)?)/g;
  let lastRedrawEnd = -1;
  let match;
  while ((match = redrawRegex.exec(incoming)) !== null) {
    lastRedrawEnd = match.index + match[0].length;
  }
  if (lastRedrawEnd !== -1) {
    text = '';
    incoming = incoming.slice(lastRedrawEnd);
  }

  // Strip OSC sequences, bell, and remaining CSI escape sequences
  incoming = incoming
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '')
    .replace(/\u0007/g, '')
    .replace(/\u001b\[[0-9;?]*[a-zA-Z]/g, '');

  const lines = text.split('\n');
  let curLine = lines.pop() ?? '';

  for (let i = 0; i < incoming.length; i += 1) {
    const ch = incoming[i];
    if (ch === '\r') {
      if (incoming[i + 1] === '\n') {
        lines.push(curLine);
        curLine = '';
        i += 1;
      } else {
        curLine = '';
      }
      continue;
    }
    if (ch === '\n') {
      lines.push(curLine);
      curLine = '';
      continue;
    }
    if (ch === '\b') {
      if (incoming[i + 1] === ' ' && incoming[i + 2] === '\b') {
        curLine = curLine.slice(0, -1);
        i += 2;
      } else {
        curLine = curLine.slice(0, -1);
      }
      continue;
    }
    curLine += ch;
  }

  lines.push(curLine);
  const capped = lines.length > MAX_LINES ? lines.slice(-MAX_LINES) : lines;
  return capped.join('\n');
}

function ContainerPicker({ containers, value, onChange }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef(null);
  const inputRef = useRef(null);

  const selected = containers.find((c) => c.id === value) || null;
  const sorted = [...containers].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );
  const filtered = query.trim()
    ? sorted.filter(
        (c) =>
          c.name.toLowerCase().includes(query.trim().toLowerCase()) ||
          String(c.status || '').toLowerCase().includes(query.trim().toLowerCase())
      )
    : sorted;

  useEffect(() => {
    if (!open) return undefined;
    window.setTimeout(() => inputRef.current?.focus(), 20);
    const onDocClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative min-w-0 flex-1">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-800 dark:text-white flex items-center justify-between gap-2 cursor-pointer hover:border-yellow-400 transition"
      >
        <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
          {selected && (
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                selected.status === 'running' ? 'bg-emerald-500' : 'bg-slate-400'
              }`}
            />
          )}
          <span className="truncate">
            {selected ? selected.name : t('workspace.selectContainer')}
          </span>
        </span>
        <span className="text-[10px] text-slate-400 shrink-0">▾</span>
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full mt-1 z-40 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-2xl overflow-hidden min-w-[200px]">
          <div className="p-1.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5">
            <SearchIcon className="w-3.5 h-3.5 text-slate-400 shrink-0 ml-1" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('workspace.filterContainer')}
              className="w-full bg-transparent text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none py-0.5"
            />
          </div>
          <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
            {filtered.length === 0 ? (
              <p className="px-3 py-2.5 text-[11px] text-slate-400 text-center">
                {t('workspace.noMatchingContainers')}
              </p>
            ) : (
              filtered.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onChange(c.id);
                    setOpen(false);
                    setQuery('');
                  }}
                  className={`w-full px-2.5 py-1.5 text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition ${
                    c.id === value
                      ? 'bg-yellow-400/20 text-slate-900 dark:text-yellow-300 font-bold'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        c.status === 'running' ? 'bg-emerald-500' : 'bg-slate-400'
                      }`}
                    />
                    <span className="truncate">{c.name}</span>
                  </span>
                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                    {c.status}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function TiledPanel({
  index,
  panel,
  zone,
  isExpanded,
  hostId,
  containers,
  readOnly,
  onChange,
  onToggleExpand
}) {
  const { t } = useI18n();
  const [logs, setLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [ttyOutput, setTtyOutput] = useState('');
  const [shell, setShell] = useState('sh');
  const [user, setUser] = useState('root');
  const [showResources, setShowResources] = useState(false);
  const [stats, setStats] = useState(null);
  const [terminalFocused, setTerminalFocused] = useState(false);
  const wsRef = useRef(null);
  const boxRef = useRef(null);

  const fontSize = panel.fontSize || 13;
  const selectedContainer = containers.find((c) => c.id === panel.containerId) || null;

  // Live Resource Stats Polling (only when user enables the Resources icon)
  useEffect(() => {
    if (!showResources || !hostId || !panel.containerId || selectedContainer?.status !== 'running') {
      setStats(null);
      return undefined;
    }

    let cancelled = false;
    const fetchStats = async () => {
      try {
        const res = await api.getHostContainerStats(hostId, panel.containerId);
        if (!cancelled) setStats(res.data || null);
      } catch {
        if (!cancelled) setStats(null);
      }
    };

    fetchStats();
    const timer = window.setInterval(fetchStats, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [showResources, hostId, panel.containerId, selectedContainer?.status]);

  // Live Logs Polling (strictly capped to last 500 lines)
  useEffect(() => {
    if (panel.mode !== 'logs' || !hostId || !panel.containerId) {
      setLogs([]);
      return undefined;
    }

    let cancelled = false;
    const fetchLogs = async (silent = false) => {
      if (!silent) setLogsLoading(true);
      try {
        const res = await api.getHostContainerLogs(hostId, panel.containerId, MAX_LINES, silent);
        if (!cancelled) {
          const items = Array.isArray(res.data) ? res.data : [];
          setLogs(items.length > MAX_LINES ? items.slice(-MAX_LINES) : items);
        }
      } catch {
        if (!cancelled) setLogs([]);
      } finally {
        if (!cancelled && !silent) setLogsLoading(false);
      }
    };

    fetchLogs(false);
    const timer = window.setInterval(() => fetchLogs(true), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [panel.mode, hostId, panel.containerId]);

  // Auto-scroll to bottom
  useEffect(() => {
    if (boxRef.current) {
      boxRef.current.scrollTop = boxRef.current.scrollHeight;
    }
  }, [logs, ttyOutput]);

  // WebSocket TTY Terminal (capped to last 500 lines)
  useEffect(() => {
    if (
      panel.mode !== 'terminal' ||
      readOnly ||
      !wsConnected ||
      !hostId ||
      !panel.containerId
    ) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return undefined;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/api/ws/exec?hostId=${encodeURIComponent(
      hostId
    )}&containerId=${encodeURIComponent(panel.containerId)}&shell=${encodeURIComponent(
      shell
    )}&user=${encodeURIComponent(user)}`;

    const ws = new WebSocket(url);
    wsRef.current = ws;
    setTtyOutput('');

    ws.onopen = () => {
      boxRef.current?.focus();
    };

    ws.onmessage = (ev) => {
      setTtyOutput((prev) => applyTerminalChunk(prev, ev.data));
    };

    ws.onclose = () => {
      setWsConnected(false);
      wsRef.current = null;
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [panel.mode, readOnly, wsConnected, hostId, panel.containerId, shell, user]);

  function handleTerminalKeyDown(e) {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (e.ctrlKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      ws.send('\x03');
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      ws.send('\x0c');
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      ws.send('\r');
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      ws.send('\x7f');
    } else if (e.key === 'Tab') {
      e.preventDefault();
      ws.send('\t');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      ws.send('\x1b');
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      ws.send('\x1b[A');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      ws.send('\x1b[B');
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      ws.send('\x1b[C');
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      ws.send('\x1b[D');
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      ws.send(e.key);
    }
  }

  const slotStyle = isExpanded
    ? {
        '--slot-x': '0%',
        '--slot-y': '0%',
        '--slot-w': '100%',
        '--slot-h': '100%',
        zIndex: 20
      }
    : {
        '--slot-x': `${zone.x}%`,
        '--slot-y': `${zone.y}%`,
        '--slot-w': `${zone.w}%`,
        '--slot-h': `${zone.h}%`
      };

  return (
    <div style={slotStyle} className="workspace-slot transition-all duration-150">
      <div className="h-[360px] lg:h-full w-full bg-white dark:bg-slate-900 rounded-xl border border-slate-300 dark:border-slate-700 shadow-xs flex flex-col overflow-hidden">
        {/* Panel Header */}
        <div className="px-2.5 py-2 bg-slate-100 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="px-1.5 py-0.5 rounded bg-yellow-400 text-slate-900 font-mono text-[10px] font-black shrink-0">
              #{index + 1}
            </span>
            <ContainerPicker
              containers={containers}
              value={panel.containerId}
              onChange={(nextId) => {
                setWsConnected(false);
                onChange({ ...panel, containerId: nextId });
              }}
            />
          </div>

          <div className="inline-flex items-center gap-2 shrink-0">
            <button
              type="button"
              title="Reducir texto"
              aria-label="Reducir texto"
              disabled={fontSize <= 10}
              onClick={() => onChange({ ...panel, fontSize: Math.max(10, fontSize - 1) })}
              className="p-1 font-mono text-[11px] font-bold text-slate-400 hover:text-yellow-500 cursor-pointer disabled:opacity-30 transition"
            >
              A-
            </button>
            <button
              type="button"
              title="Aumentar texto"
              aria-label="Aumentar texto"
              disabled={fontSize >= 22}
              onClick={() => onChange({ ...panel, fontSize: Math.min(22, fontSize + 1) })}
              className="p-1 font-mono text-xs font-bold text-slate-400 hover:text-yellow-500 cursor-pointer disabled:opacity-30 transition"
            >
              A+
            </button>
            <button
              type="button"
              title={t('workspace.showResources')}
              aria-label={t('workspace.showResources')}
              disabled={!panel.containerId}
              onClick={() => setShowResources((prev) => !prev)}
              className={`p-1 cursor-pointer disabled:opacity-35 transition ${
                showResources
                  ? 'text-emerald-500'
                  : 'text-slate-400 hover:text-yellow-500'
              }`}
            >
              <ActivityIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              title="Logs"
              aria-label="Logs"
              onClick={() => {
                setWsConnected(false);
                onChange({ ...panel, mode: 'logs' });
              }}
              className={`p-1 cursor-pointer transition ${
                panel.mode === 'logs'
                  ? 'text-yellow-500'
                  : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              <FileTextIcon className="w-4 h-4" />
            </button>
            {!readOnly && (
              <button
                type="button"
                title="Terminal"
                aria-label="Terminal"
                onClick={() => onChange({ ...panel, mode: 'terminal' })}
                className={`p-1 cursor-pointer transition ${
                  panel.mode === 'terminal'
                    ? 'text-yellow-500'
                    : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
              >
                <TerminalIcon className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onToggleExpand}
              title={isExpanded ? t('workspace.restore') : t('workspace.maximize')}
              aria-label={isExpanded ? t('workspace.restore') : t('workspace.maximize')}
              className="hidden lg:inline-flex p-1 text-slate-400 hover:text-yellow-500 cursor-pointer transition"
            >
              {isExpanded ? (
                <span className="relative block w-3 h-3">
                  <span className="absolute -top-0.5 right-0 w-2 h-2 border border-current" />
                  <span className="absolute bottom-0 left-0 w-2 h-2 border border-current bg-slate-100 dark:bg-slate-800" />
                </span>
              ) : (
                <span className="block w-3 h-3 border-[1.5px] border-current rounded-[1px]" />
              )}
            </button>
          </div>
        </div>

        {/* Live Resources Bar (CPU, RAM, Network, Disk) */}
        {showResources && panel.containerId && (
          <div className="px-2.5 py-2 bg-slate-50 dark:bg-slate-950/80 border-b border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono shrink-0">
            <div className="min-w-0">
              <span className="text-[10px] text-slate-400 block">CPU</span>
              <span className="font-bold text-yellow-500">
                {stats ? `${Number(stats.cpuPercent || 0).toFixed(2)}%` : '—'}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-[10px] text-slate-400 block">RAM</span>
              <span className="font-bold text-emerald-500 truncate block">
                {stats
                  ? `${Number(stats.memoryPercent || 0).toFixed(1)}% · ${stats.memoryUsed}`
                  : '—'}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-[10px] text-slate-400 block">{t('monitor.netLabel')}</span>
              <span className="text-slate-700 dark:text-slate-200 truncate block">
                {stats ? `${stats.networkRx} / ${stats.networkTx}` : '—'}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-[10px] text-slate-400 block">{t('monitor.diskLabel')}</span>
              <span className="text-slate-700 dark:text-slate-200 truncate block">
                {stats ? `${stats.diskRead} / ${stats.diskWrite}` : '—'}
              </span>
            </div>
          </div>
        )}

        {/* Terminal Controls */}
        {panel.mode === 'terminal' && !readOnly && panel.containerId && (
          <div className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="flex items-center gap-2">
              <select
                value={shell}
                disabled={wsConnected}
                onChange={(e) => setShell(e.target.value)}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-mono text-slate-800 dark:text-white"
              >
                <option value="sh">/bin/sh</option>
                <option value="bash">/bin/bash</option>
              </select>
              <select
                value={user}
                disabled={wsConnected}
                onChange={(e) => setUser(e.target.value)}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-mono text-slate-800 dark:text-white"
              >
                <option value="root">root</option>
                <option value="node">node</option>
                <option value="default">default</option>
              </select>
              <button
                type="button"
                disabled={selectedContainer?.status !== 'running'}
                onClick={() => setWsConnected((prev) => !prev)}
                title={wsConnected ? t('hosts.disconnect') : t('hosts.connect')}
                aria-label={wsConnected ? t('hosts.disconnect') : t('hosts.connect')}
                className={`p-1 cursor-pointer disabled:opacity-40 transition ${
                  wsConnected
                    ? 'text-red-500 hover:text-red-400'
                    : 'text-emerald-500 hover:text-emerald-400'
                }`}
              >
                {wsConnected ? <UnlinkIcon className="w-4 h-4" /> : <LinkIcon className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setTtyOutput('')}
              title={t('inspector.consoleClear')}
              aria-label={t('inspector.consoleClear')}
              className="p-1 text-slate-400 hover:text-yellow-500 cursor-pointer transition"
            >
              <TrashIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Panel Output */}
        {!panel.containerId ? (
          <div className="flex-1 flex items-center justify-center p-6 text-xs text-slate-400 text-center bg-slate-950/90">
            {t('workspace.assignHint')}
          </div>
        ) : panel.mode === 'logs' ? (
          <div
            ref={boxRef}
            style={{ fontSize: `${fontSize}px` }}
            className="flex-1 bg-slate-950 text-slate-200 p-3 font-mono overflow-y-auto space-y-0.5"
          >
            {logsLoading ? (
              <p className="text-slate-400 text-center py-6">{t('inspector.loadingLogs')}</p>
            ) : logs.length === 0 ? (
              <p className="text-slate-500 text-center py-6">{t('inspector.noLogs')}</p>
            ) : (
              logs.map((line, i) => (
                <p key={i} className="break-all leading-relaxed">
                  {line}
                </p>
              ))
            )}
          </div>
        ) : (
          <div
            ref={boxRef}
            tabIndex={0}
            onKeyDown={handleTerminalKeyDown}
            onFocus={() => setTerminalFocused(true)}
            onBlur={() => setTerminalFocused(false)}
            onClick={() => boxRef.current?.focus()}
            style={{ fontSize: `${fontSize}px` }}
            className="flex-1 bg-slate-950 text-emerald-300 p-3 font-mono overflow-y-auto whitespace-pre-wrap break-all cursor-text focus:outline-none focus:ring-2 focus:ring-inset focus:ring-yellow-400"
          >
            {selectedContainer?.status !== 'running' ? (
              <span className="text-slate-500">{t('inspector.consoleStopped')}</span>
            ) : !wsConnected ? (
              <span className="text-slate-500">{t('workspace.connectTerminalHint')}</span>
            ) : (
              <>
                {ttyOutput || ''}
                <span
                  aria-hidden="true"
                  className={terminalFocused ? 'terminal-cursor' : 'terminal-cursor-idle'}
                />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function MultiPanelWorkspace({ hostId, containers = [], readOnly = false }) {
  const { t } = useI18n();
  const toast = useToast();
  const [layoutId, setLayoutId] = useState('split-50-50');
  const [expandedIndex, setExpandedIndex] = useState(null);
  const [panels, setPanels] = useState([
    { containerId: '', mode: 'logs' },
    { containerId: '', mode: 'logs' },
    { containerId: '', mode: 'logs' },
    { containerId: '', mode: 'logs' }
  ]);
  const [savedViews, setSavedViews] = useState(loadSavedViews);
  const [viewName, setViewName] = useState('');

  const activeLayout = SNAP_LAYOUTS.find((l) => l.id === layoutId) || SNAP_LAYOUTS[0];

  function persistViews(next) {
    setSavedViews(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  function handleSaveView(e) {
    e.preventDefault();
    const trimmed = viewName.trim();
    if (!trimmed) return;
    const entry = {
      id: `view-${Date.now()}`,
      name: trimmed,
      layoutId,
      panels: panels.slice(0, activeLayout.zones.length).map((p) => ({
        containerId: p.containerId,
        containerName: containers.find((c) => c.id === p.containerId)?.name || '',
        mode: p.mode,
        fontSize: p.fontSize || 13
      }))
    };
    const next = [entry, ...savedViews.filter((v) => v.name !== trimmed)].slice(0, 12);
    persistViews(next);
    setViewName('');
    toast.success(`${t('workspace.viewSaved')}: ${trimmed}`);
  }

  function handleApplyView(view) {
    setExpandedIndex(null);
    setLayoutId(view.layoutId || 'split-50-50');
    const restored = [0, 1, 2, 3].map((idx) => {
      const saved = view.panels?.[idx];
      if (!saved) return { containerId: '', mode: 'logs' };
      const byId = containers.find((c) => c.id === saved.containerId);
      const byName =
        !byId && saved.containerName
          ? containers.find((c) => c.name === saved.containerName)
          : null;
      return {
        containerId: byId?.id || byName?.id || '',
        mode: readOnly ? 'logs' : saved.mode || 'logs',
        fontSize: saved.fontSize || 13
      };
    });
    setPanels(restored);
    toast.success(`${t('workspace.viewLoaded')}: ${view.name}`);
  }

  function handleDeleteView(id) {
    persistViews(savedViews.filter((v) => v.id !== id));
  }

  if (!hostId) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-yellow-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        {t('containers.noHostSelected')}
      </div>
    );
  }

  return (
    <div className="space-y-3 w-full">
      {/* Top Toolbar: Exact 6 Windows 11 Snap Layouts + Save View */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-3.5 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Exact 6 Windows 11 Snap Layouts (Icon-only) */}
          <div className="flex flex-wrap items-center gap-3">
            {SNAP_LAYOUTS.map((layout) => {
              const selected = layout.id === layoutId;
              return (
                <button
                  key={layout.id}
                  type="button"
                  onClick={() => {
                    setExpandedIndex(null);
                    setLayoutId(layout.id);
                  }}
                  title={layout.label}
                  aria-label={layout.label}
                  className={`p-0.5 cursor-pointer transition ${
                    selected
                      ? 'text-yellow-500 scale-105'
                      : 'text-slate-500 dark:text-slate-400 hover:text-yellow-500'
                  }`}
                >
                  <svg
                    className="w-8 h-5"
                    viewBox="0 0 36 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={selected ? '2' : '1.6'}
                  >
                    {layout.zones.map((z, idx) => (
                      <rect
                        key={idx}
                        x={(z.x / 100) * 34 + 1.5}
                        y={(z.y / 100) * 22 + 1.5}
                        width={(z.w / 100) * 34 - 2.2}
                        height={(z.h / 100) * 22 - 2.2}
                        rx="2"
                        fill={selected ? 'currentColor' : 'none'}
                        fillOpacity={selected ? '0.18' : '0'}
                      />
                    ))}
                  </svg>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSaveView} className="flex items-center gap-2">
            <input
              type="text"
              maxLength={40}
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              placeholder={t('workspace.savePlaceholder')}
              className="flex-1 sm:w-52 rounded-xl border border-yellow-300 dark:border-slate-700 bg-yellow-50/20 dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-yellow-400"
            />
            <button
              type="submit"
              disabled={!viewName.trim()}
              title={t('workspace.saveBtn')}
              aria-label={t('workspace.saveBtn')}
              className="p-1.5 text-yellow-500 hover:text-yellow-400 cursor-pointer disabled:opacity-35 shrink-0 transition"
            >
              <CheckIcon className="w-4 h-4" />
            </button>
          </form>
        </div>

        {/* Saved Quick Views */}
        {savedViews.length > 0 && (
          <div className="pt-2.5 border-t border-yellow-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
              {t('workspace.savedViews')}:
            </span>
            {savedViews.map((v) => (
              <div
                key={v.id}
                className="inline-flex items-center rounded-xl bg-yellow-50 dark:bg-slate-800 border border-yellow-200 dark:border-slate-700 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => handleApplyView(v)}
                  className="px-2.5 py-1 text-xs font-bold text-slate-800 dark:text-yellow-300 hover:bg-yellow-100 dark:hover:bg-slate-700 transition cursor-pointer"
                >
                  {v.name} ({v.panels?.length || 0})
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteView(v.id)}
                  title={t('common.delete')}
                  aria-label={t('common.delete')}
                  className="px-1.5 py-1 text-slate-400 hover:text-red-500 transition cursor-pointer"
                >
                  <TrashIcon className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Fixed Tiled Snap Layout Surface */}
      <section className="relative w-full space-y-3 lg:space-y-0 lg:h-[74vh] lg:min-h-[560px]">
        {activeLayout.zones.map((zone, idx) => {
          if (expandedIndex !== null && expandedIndex !== idx) return null;
          return (
            <TiledPanel
              key={idx}
              index={idx}
              panel={panels[idx]}
              zone={zone}
              isExpanded={expandedIndex === idx}
              hostId={hostId}
              containers={containers}
              readOnly={readOnly}
              onChange={(updated) =>
                setPanels((prev) => prev.map((item, i) => (i === idx ? updated : item)))
              }
              onToggleExpand={() =>
                setExpandedIndex((prev) => (prev === idx ? null : idx))
              }
            />
          );
        })}
      </section>
    </div>
  );
}
