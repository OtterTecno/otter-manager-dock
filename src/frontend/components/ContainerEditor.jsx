import React, { useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n/I18nContext.jsx';
import { PlusIcon, TrashIcon } from './Icons.jsx';

function parseInitialPorts(ports = []) {
  return (ports || []).map((entry) => {
    const arrowMatch = /^(?:.*?:)?(\d+)\s*→\s*(\d+)\/(tcp|udp)$/i.exec(entry);
    if (arrowMatch) {
      return {
        hostPort: arrowMatch[1],
        containerPort: arrowMatch[2],
        protocol: arrowMatch[3].toLowerCase()
      };
    }
    const singleMatch = /^(\d+)\/(tcp|udp)$/i.exec(entry);
    if (singleMatch) {
      return {
        hostPort: '',
        containerPort: singleMatch[1],
        protocol: singleMatch[2].toLowerCase()
      };
    }
    return { hostPort: '', containerPort: '', protocol: 'tcp' };
  });
}

function parseInitialEnv(envList = []) {
  return (envList || []).map((item) => {
    const idx = String(item).indexOf('=');
    if (idx === -1) return { key: item, value: '' };
    return { key: item.slice(0, idx), value: item.slice(idx + 1) };
  });
}

export function ContainerEditor({ hostId, details, onUpdated, onCancel }) {
  const { t } = useI18n();
  const [name, setName] = useState(details.name || '');
  const [image, setImage] = useState(details.image || '');
  const [cmd, setCmd] = useState(details.cmd || '');
  const [entrypoint, setEntrypoint] = useState(details.entrypoint || '');
  const [workingDir, setWorkingDir] = useState(details.workingDir || '');
  const [restartPolicy, setRestartPolicy] = useState(details.restartPolicy || 'unless-stopped');
  const [networkMode, setNetworkMode] = useState(details.networkMode || 'bridge');
  const [pullImage, setPullImage] = useState(false);
  const [startAfterUpdate, setStartAfterUpdate] = useState(Boolean(details.state?.running));
  const [privileged, setPrivileged] = useState(Boolean(details.security?.privileged));
  const [memoryMb, setMemoryMb] = useState('');
  const [cpus, setCpus] = useState('');
  const [ports, setPorts] = useState(() => parseInitialPorts(details.ports));
  const [volumes, setVolumes] = useState(() =>
    (details.mounts || []).map((m) => ({
      source: m.source === '—' ? '' : m.source,
      destination: m.destination === '—' ? '' : m.destination,
      rw: Boolean(m.rw)
    }))
  );
  const [env, setEnv] = useState(() => parseInitialEnv(details.env));
  const [labels, setLabels] = useState(() =>
    Object.entries(details.labels || {}).map(([key, value]) => ({ key, value: String(value) }))
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const isRunning = Boolean(details.state?.running);

  const fieldCls =
    'w-full rounded-xl border border-yellow-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-yellow-400';

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.recreateHostContainer(hostId, details.id, {
        name: name.trim(),
        image: image.trim(),
        cmd: cmd.trim(),
        entrypoint: entrypoint.trim(),
        workingDir: workingDir.trim(),
        restartPolicy,
        networkMode: networkMode.trim() || 'bridge',
        pullImage,
        startAfterUpdate,
        privileged,
        memoryMb: memoryMb ? Number(memoryMb) : null,
        cpus: cpus ? Number(cpus) : null,
        ports: ports.filter((p) => p.containerPort),
        volumes: volumes.filter((v) => v.source && v.destination),
        env: env.filter((item) => item.key && item.value !== '••••••••'),
        labels: labels.filter((item) => item.key)
      });
      onUpdated?.();
    } catch (err) {
      setError(err.message || 'No se pudo actualizar el contenedor');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5 text-xs">
      {isRunning && (
        <div className="rounded-xl bg-yellow-100 dark:bg-yellow-500/15 border border-yellow-300 dark:border-yellow-500/40 px-4 py-3 text-slate-900 dark:text-yellow-200 font-semibold">
          {t('inspector.editor.mustBeStopped')}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Basic Settings */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 p-4 space-y-3">
        <h4 className="font-bold text-slate-800 dark:text-yellow-300 uppercase text-[11px]">
          {t('inspector.editor.basicSettings')}
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
              {t('inspector.editor.containerName')} <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={fieldCls}
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
              {t('inspector.editor.image')} <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={image}
              onChange={(e) => setImage(e.target.value)}
              className={fieldCls}
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
              {t('inspector.editor.command')}
            </label>
            <input
              type="text"
              value={cmd}
              onChange={(e) => setCmd(e.target.value)}
              placeholder="npm run dev"
              className={fieldCls}
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
              {t('inspector.editor.entrypoint')}
            </label>
            <input
              type="text"
              value={entrypoint}
              onChange={(e) => setEntrypoint(e.target.value)}
              placeholder="docker-entrypoint.sh"
              className={fieldCls}
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
              {t('inspector.editor.restartPolicy')}
            </label>
            <select
              value={restartPolicy}
              onChange={(e) => setRestartPolicy(e.target.value)}
              className={fieldCls}
            >
              <option value="no">No</option>
              <option value="always">Always</option>
              <option value="unless-stopped">Unless stopped</option>
              <option value="on-failure">On failure</option>
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
              {t('inspector.editor.networkMode')}
            </label>
            <input
              type="text"
              value={networkMode}
              onChange={(e) => setNetworkMode(e.target.value)}
              placeholder="bridge / host / none / nombre-red"
              className={fieldCls}
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
              {t('inspector.editor.workingDir')}
            </label>
            <input
              type="text"
              value={workingDir}
              onChange={(e) => setWorkingDir(e.target.value)}
              placeholder="/app"
              className={fieldCls}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-4">
            <button
              type="button"
              onClick={() => setPullImage((p) => !p)}
              className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                pullImage
                  ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 border border-emerald-500/40'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
              }`}
            >
              {t('inspector.editor.pullImage')}: {pullImage ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => setStartAfterUpdate((p) => !p)}
              className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                startAfterUpdate
                  ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 border border-emerald-500/40'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
              }`}
            >
              {t('inspector.editor.startAfter')}: {startAfterUpdate ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
      </div>

      {/* Port Mappings */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="font-bold text-slate-800 dark:text-yellow-300 uppercase text-[11px]">
            {t('inspector.editor.portMappings')}
          </h4>
          <button
            type="button"
            onClick={() =>
              setPorts((prev) => [...prev, { hostPort: '', containerPort: '', protocol: 'tcp' }])
            }
            className="px-2.5 py-1 rounded-lg bg-yellow-100 dark:bg-slate-800 text-slate-900 dark:text-yellow-300 font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <PlusIcon className="w-3.5 h-3.5" /> {t('inspector.editor.add')}
          </button>
        </div>
        {ports.map((p, idx) => (
          <div key={idx} className="grid grid-cols-12 gap-2 items-center">
            <input
              type="text"
              placeholder="Host (4001)"
              value={p.hostPort}
              onChange={(e) =>
                setPorts((prev) =>
                  prev.map((item, i) => (i === idx ? { ...item, hostPort: e.target.value } : item))
                )
              }
              className={`col-span-4 ${fieldCls}`}
            />
            <input
              type="text"
              placeholder="Container (4001)"
              value={p.containerPort}
              onChange={(e) =>
                setPorts((prev) =>
                  prev.map((item, i) =>
                    i === idx ? { ...item, containerPort: e.target.value } : item
                  )
                )
              }
              className={`col-span-4 ${fieldCls}`}
            />
            <div className="col-span-3 flex gap-1">
              {['tcp', 'udp'].map((proto) => (
                <button
                  key={proto}
                  type="button"
                  onClick={() =>
                    setPorts((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, protocol: proto } : item))
                    )
                  }
                  className={`flex-1 py-1.5 rounded-lg font-bold uppercase cursor-pointer ${
                    p.protocol === proto
                      ? 'bg-yellow-400 text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  {proto}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPorts((prev) => prev.filter((_, i) => i !== idx))}
              className="col-span-1 p-1 text-red-500 hover:text-red-400 flex justify-center cursor-pointer"
            >
              <TrashIcon className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>

      {/* Volume Mappings */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="font-bold text-slate-800 dark:text-yellow-300 uppercase text-[11px]">
            {t('inspector.editor.volumeMappings')}
          </h4>
          <button
            type="button"
            onClick={() =>
              setVolumes((prev) => [...prev, { source: '', destination: '', rw: true }])
            }
            className="px-2.5 py-1 rounded-lg bg-yellow-100 dark:bg-slate-800 text-slate-900 dark:text-yellow-300 font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <PlusIcon className="w-3.5 h-3.5" /> {t('inspector.editor.add')}
          </button>
        </div>
        {volumes.map((v, idx) => (
          <div key={idx} className="grid grid-cols-12 gap-2 items-center">
            <input
              type="text"
              placeholder="Host path / volume"
              value={v.source}
              onChange={(e) =>
                setVolumes((prev) =>
                  prev.map((item, i) => (i === idx ? { ...item, source: e.target.value } : item))
                )
              }
              className={`col-span-5 ${fieldCls}`}
            />
            <input
              type="text"
              placeholder="Container path"
              value={v.destination}
              onChange={(e) =>
                setVolumes((prev) =>
                  prev.map((item, i) =>
                    i === idx ? { ...item, destination: e.target.value } : item
                  )
                )
              }
              className={`col-span-4 ${fieldCls}`}
            />
            <button
              type="button"
              onClick={() =>
                setVolumes((prev) =>
                  prev.map((item, i) => (i === idx ? { ...item, rw: !item.rw } : item))
                )
              }
              className={`col-span-2 py-1.5 rounded-lg font-bold uppercase cursor-pointer ${
                v.rw
                  ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
              }`}
            >
              {v.rw ? 'RW' : 'RO'}
            </button>
            <button
              type="button"
              onClick={() => setVolumes((prev) => prev.filter((_, i) => i !== idx))}
              className="col-span-1 p-1 text-red-500 hover:text-red-400 flex justify-center cursor-pointer"
            >
              <TrashIcon className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>

      {/* Environment & Labels + Resources */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-800 dark:text-yellow-300 uppercase text-[11px]">
              {t('inspector.editor.envVars')}
            </h4>
            <button
              type="button"
              onClick={() => setEnv((prev) => [...prev, { key: '', value: '' }])}
              className="px-2.5 py-1 rounded-lg bg-yellow-100 dark:bg-slate-800 text-slate-900 dark:text-yellow-300 font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <PlusIcon className="w-3.5 h-3.5" /> {t('inspector.editor.add')}
            </button>
          </div>
          <div className="max-h-40 overflow-y-auto space-y-2 pr-1">
            {env.map((item, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  placeholder="KEY"
                  value={item.key}
                  onChange={(e) =>
                    setEnv((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, key: e.target.value } : x))
                    )
                  }
                  className={`col-span-5 ${fieldCls}`}
                />
                <input
                  type="text"
                  placeholder="VALUE"
                  value={item.value}
                  onChange={(e) =>
                    setEnv((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x))
                    )
                  }
                  className={`col-span-6 ${fieldCls}`}
                />
                <button
                  type="button"
                  onClick={() => setEnv((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 p-1 text-red-500 flex justify-center cursor-pointer"
                >
                  <TrashIcon className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-slate-900 border border-yellow-100 dark:border-slate-800 p-4 space-y-3">
          <h4 className="font-bold text-slate-800 dark:text-yellow-300 uppercase text-[11px]">
            {t('inspector.editor.resourcesSecurity')}
          </h4>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                {t('inspector.editor.memoryLimit')}
              </label>
              <input
                type="number"
                min={0}
                placeholder="0 = unlimited"
                value={memoryMb}
                onChange={(e) => setMemoryMb(e.target.value)}
                className={fieldCls}
              />
            </div>
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                {t('inspector.editor.cpusLimit')}
              </label>
              <input
                type="number"
                min={0}
                step="0.5"
                placeholder="0 = unlimited"
                value={cpus}
                onChange={(e) => setCpus(e.target.value)}
                className={fieldCls}
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPrivileged((p) => !p)}
            className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
              privileged
                ? 'bg-red-500/20 text-red-500 border border-red-500/40'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
            }`}
          >
            {t('inspector.editor.privileged')}: {privileged ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      {/* Footer */}
      <div className="flex justify-end gap-2 pt-2 border-t border-yellow-100 dark:border-slate-800">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
        >
          {t('common.cancel')}
        </button>
        <button
          type="submit"
          disabled={saving || isRunning}
          className="px-5 py-2 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 font-bold shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? t('inspector.editor.updating') : t('inspector.editor.updateBtn')}
        </button>
      </div>
    </form>
  );
}
