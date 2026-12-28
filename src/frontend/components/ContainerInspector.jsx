import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n/I18nContext.jsx';
import { CubeIcon, CloseIcon, RefreshIcon } from './Icons.jsx';

const TAB_IDS = [
  'logs',
  'overview',
  'network',
  'mounts',
  'env',
  'labels',
  'security',
  'resources',
  'health'
];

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
  onClose
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState(initialTab);
  const [showJson, setShowJson] = useState(false);
  const [logs, setLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, details?.id]);

  const loadLogs = useCallback(async () => {
    if (!hostId || !details?.id) return;
    setLogsLoading(true);
    setLogsError('');
    try {
      const res = await api.getHostContainerLogs(hostId, details.id, 150);
      setLogs(res.data || []);
    } catch (err) {
      setLogsError(err.message || 'No se pudieron cargar los logs');
    } finally {
      setLogsLoading(false);
    }
  }, [hostId, details?.id]);

  useEffect(() => {
    if (tab === 'logs' && details?.id) {
      loadLogs();
    }
  }, [tab, details?.id, loadLogs]);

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
          {TAB_IDS.map((tabId) => (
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
          ))}
        </div>
      )}

      {/* Content */}
      <div className="p-4">
        {showJson ? (
          <pre className="rounded-xl bg-slate-950 text-slate-100 border border-slate-800 p-4 text-xs font-mono overflow-x-auto max-h-96">
            {JSON.stringify(details, null, 2)}
          </pre>
        ) : tab === 'overview' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <StatTile label={t('inspector.fields.containerId')} value={details.shortId} />
            <StatTile label={t('inspector.fields.image')} value={details.image} />
            <StatTile label={t('inspector.fields.status')} value={details.state.status} />
            <StatTile label={t('inspector.fields.pid')} value={String(details.state.pid)} />
            <StatTile label={t('inspector.fields.stack')} value={details.stack || '—'} />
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
          </div>
        ) : tab === 'logs' ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                {t('inspector.logsHeader')}
              </span>
              <button
                type="button"
                onClick={loadLogs}
                disabled={logsLoading}
                className="px-2.5 py-1 rounded-lg bg-yellow-100 dark:bg-slate-800 hover:bg-yellow-200 dark:hover:bg-slate-700 text-slate-900 dark:text-yellow-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshIcon className={`w-3.5 h-3.5 ${logsLoading ? 'animate-spin' : ''}`} />
                {t('inspector.refresh')}
              </button>
            </div>
            {logsError && (
              <p className="text-xs text-red-500">{logsError}</p>
            )}
            <div className="rounded-xl bg-slate-950 text-slate-100 border border-slate-800 p-3.5 max-h-80 overflow-y-auto font-mono text-xs space-y-1">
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
            <div className="space-y-2">
              {details.mounts.map((m, idx) => (
                <div
                  key={`${m.destination}-${idx}`}
                  className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 px-3.5 py-2.5 text-xs font-mono flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="break-all text-slate-700 dark:text-slate-200">
                    <span className="text-yellow-600 dark:text-yellow-400 font-bold uppercase mr-2">
                      [{m.type}]
                    </span>
                    {m.source} → {m.destination}
                  </div>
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
              ))}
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
