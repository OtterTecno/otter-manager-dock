import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nContext.jsx';
import { ActivityIcon, PlayIcon, StopIcon } from './Icons.jsx';

function MiniSparkline({ values = [] }) {
  if (values.length < 2) {
    return <span className="text-[10px] font-mono text-slate-400">—</span>;
  }
  const maxVal = Math.max(5, ...values);
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * 80;
      const y = 20 - Math.min(1, v / maxVal) * 18;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg viewBox="0 0 80 22" className="w-20 h-5 overflow-visible">
      <polyline
        fill="none"
        stroke="#ffb000"
        strokeWidth="1.8"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={points}
      />
    </svg>
  );
}

export function LiveStatsMonitor({ hostId }) {
  const { t } = useI18n();
  const [connected, setConnected] = useState(false);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const [rows, setRows] = useState({});

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (!hostId) {
      setRows({});
      setConnected(false);
      return undefined;
    }

    let disposed = false;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(
      `${protocol}//${window.location.host}/api/ws/stats?hostId=${encodeURIComponent(hostId)}`
    );

    ws.onopen = () => {
      if (disposed) {
        ws.close();
        return;
      }
      setConnected(true);
    };

    ws.onmessage = (event) => {
      if (pausedRef.current) return;
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'stats:init' && Array.isArray(msg.containers)) {
          setRows((prev) => {
            const next = {};
            for (const c of msg.containers) {
              next[c.id] = prev[c.id] || {
                ...c,
                cpuPercent: 0,
                memoryPercent: 0,
                memoryUsed: '—',
                memoryLimit: '—',
                networkRx: '—',
                networkTx: '—',
                diskRead: '—',
                diskWrite: '—',
                pids: 0,
                cpuHistory: [],
                samples: 0,
                cpuMin: null,
                cpuMax: 0,
                cpuSum: 0
              };
            }
            return next;
          });
        } else if (msg.type === 'stats:frame' && msg.container) {
          const c = msg.container;
          setRows((prev) => {
            const existing = prev[c.id] || {
              cpuHistory: [],
              samples: 0,
              cpuMin: null,
              cpuMax: 0,
              cpuSum: 0
            };
            const cpu = Number(c.cpuPercent || 0);
            const cpuHistory = [...existing.cpuHistory, cpu].slice(-30);
            const samples = existing.samples + 1;
            const cpuMin = existing.cpuMin === null ? cpu : Math.min(existing.cpuMin, cpu);
            const cpuMax = Math.max(existing.cpuMax, cpu);
            const cpuSum = existing.cpuSum + cpu;

            return {
              ...prev,
              [c.id]: {
                ...c,
                cpuHistory,
                samples,
                cpuMin,
                cpuMax,
                cpuSum
              }
            };
          });
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      if (!disposed) setConnected(false);
    };

    return () => {
      disposed = true;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    };
  }, [hostId]);

  const list = Object.values(rows).sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );

  if (!hostId) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-yellow-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        {t('monitor.noHost')}
      </div>
    );
  }

  return (
    <div className="space-y-4 w-full">
      <section className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 px-5 py-3.5 shadow-xs">
        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${
              connected && !paused
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                connected && !paused ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
              }`}
            />
            {paused ? t('monitor.paused') : connected ? t('monitor.streaming') : t('monitor.connecting')}
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
            {list.length} {t('monitor.activeContainers')} · docker stats --stream
          </span>
        </div>

        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          title={paused ? t('monitor.resumeBtn') : t('monitor.pauseBtn')}
          aria-label={paused ? t('monitor.resumeBtn') : t('monitor.pauseBtn')}
          className={`p-1.5 cursor-pointer transition ${
            paused
              ? 'text-emerald-500 hover:text-emerald-400'
              : 'text-amber-500 hover:text-amber-400'
          }`}
        >
          {paused ? <PlayIcon className="w-4 h-4" /> : <StopIcon className="w-4 h-4" />}
        </button>
      </section>

      {/* Mobile Cards */}
      <section className="space-y-3 md:hidden">
        {list.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            {t('monitor.empty')}
          </div>
        ) : (
          list.map((c) => {
            const avg = c.samples > 0 ? (c.cpuSum / c.samples).toFixed(2) : '0.00';
            return (
              <div
                key={c.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 shadow-xs space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <ActivityIcon className="w-4 h-4 text-yellow-500 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-slate-900 dark:text-white truncate">
                        {c.name}
                      </p>
                      <p className="font-mono text-[10px] text-slate-400">{c.shortId}</p>
                    </div>
                  </div>
                  <span className="font-mono font-black text-sm text-slate-900 dark:text-yellow-400 shrink-0">
                    {Number(c.cpuPercent || 0).toFixed(2)}% CPU
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  <MiniSparkline values={c.cpuHistory} />
                  <span>
                    Min {c.cpuMin !== null ? c.cpuMin.toFixed(1) : '0.0'}% · Prom {avg}% · Max{' '}
                    {c.cpuMax.toFixed(1)}%
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-slate-600 dark:text-slate-300 font-bold">
                      RAM {Number(c.memoryPercent || 0).toFixed(1)}%
                    </span>
                    <span className="text-slate-400">{c.memoryUsed}</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                      style={{ width: `${Math.min(100, c.memoryPercent || 0)}%` }}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px] font-mono pt-1 border-t border-yellow-100 dark:border-slate-800">
                  <div>
                    <span className="text-[10px] text-slate-400 block">Red</span>
                    <span className="text-slate-700 dark:text-slate-300">
                      {c.networkRx}/{c.networkTx}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Disco</span>
                    <span className="text-slate-700 dark:text-slate-300">
                      {c.diskRead}/{c.diskWrite}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-400 block">PIDs</span>
                    <span className="text-slate-700 dark:text-slate-200 font-bold">{c.pids}</span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* Desktop Table */}
      <section className="hidden md:block bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-yellow-50 dark:bg-slate-800/70 border-b border-yellow-200 dark:border-slate-800 text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
                <th className="px-4 py-3">{t('monitor.colContainer')}</th>
                <th className="px-4 py-3">{t('monitor.colCpu')}</th>
                <th className="px-4 py-3">{t('monitor.colTrend')}</th>
                <th className="px-4 py-3">{t('monitor.colMinAvgMax')}</th>
                <th className="px-4 py-3">{t('monitor.colRam')}</th>
                <th className="px-4 py-3">{t('monitor.colNet')}</th>
                <th className="px-4 py-3">{t('monitor.colDisk')}</th>
                <th className="px-4 py-3 text-right">{t('monitor.colPids')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-yellow-100 dark:divide-slate-800 text-xs font-mono">
              {list.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-8 text-center font-sans text-sm text-slate-500 dark:text-slate-400"
                  >
                    {t('monitor.empty')}
                  </td>
                </tr>
              ) : (
                list.map((c) => {
                  const avg = c.samples > 0 ? (c.cpuSum / c.samples).toFixed(2) : '0.00';
                  return (
                    <tr
                      key={c.id}
                      className="hover:bg-yellow-50/40 dark:hover:bg-slate-800/50 transition"
                    >
                      <td className="px-4 py-3 font-sans">
                        <div className="flex items-center gap-2">
                          <ActivityIcon className="w-4 h-4 text-yellow-500 shrink-0" />
                          <div className="min-w-0">
                            <span className="font-bold text-slate-900 dark:text-white block truncate max-w-[200px]">
                              {c.name}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {c.shortId}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-black text-slate-900 dark:text-yellow-400">
                        {Number(c.cpuPercent || 0).toFixed(2)}%
                      </td>
                      <td className="px-4 py-3">
                        <MiniSparkline values={c.cpuHistory} />
                      </td>
                      <td className="px-4 py-3 text-[11px] text-slate-600 dark:text-slate-300">
                        {c.cpuMin !== null ? c.cpuMin.toFixed(1) : '0.0'}% / {avg}% /{' '}
                        {c.cpuMax.toFixed(1)}%
                      </td>
                      <td className="px-4 py-3">
                        <div className="w-36 space-y-1">
                          <div className="flex justify-between text-[11px]">
                            <span className="text-slate-700 dark:text-slate-200 font-bold">
                              {Number(c.memoryPercent || 0).toFixed(1)}%
                            </span>
                            <span className="text-slate-400">{c.memoryUsed}</span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                              style={{ width: `${Math.min(100, c.memoryPercent || 0)}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        {c.networkRx} / {c.networkTx}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        {c.diskRead} / {c.diskWrite}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-200 font-bold">
                        {c.pids}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
