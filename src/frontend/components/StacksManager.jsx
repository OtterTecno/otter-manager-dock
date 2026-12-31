import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n/I18nContext.jsx';
import { useToast } from './ToastContext.jsx';
import {
  LayersIcon,
  PlayIcon,
  StopIcon,
  RefreshIcon,
  EditIcon,
  TrashIcon,
  FileTextIcon,
  LockIcon,
  CloseIcon,
  PlusIcon,
  DownloadIcon
} from './Icons.jsx';

function parseDotEnvText(text) {
  const rows = [];
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed
      .slice(0, eqIdx)
      .replace(/^export\s+/, '')
      .trim()
      .replace(/[^A-Za-z0-9_]/g, '_');
    if (!key) continue;
    let value = trimmed.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    const looksSensitive = /(PASS|SECRET|TOKEN|KEY|PRIVATE|API_KEY|AUTH)/i.test(key);
    rows.push({
      key,
      value,
      isSecret: looksSensitive,
      secretRef: ''
    });
  }
  return rows;
}

const STARTER_TEMPLATES = {
  nginxRedis: `services:
  web:
    image: nginx:alpine
    restart: unless-stopped
    ports:
      - "8088:80"
    depends_on:
      - cache

  cache:
    image: redis:7-alpine
    restart: unless-stopped
`,
  postgresAdminer: `services:
  db:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: "{{secret.global.DB_PASSWORD}}"
      POSTGRES_DB: appdb
    volumes:
      - pg_data:/var/lib/postgresql/data

  adminer:
    image: adminer:latest
    restart: unless-stopped
    ports:
      - "8089:8080"
    depends_on:
      - db

volumes:
  pg_data:
`
};

export function StacksManager({ hostId, isAdmin = false, onChanged }) {
  const { t } = useI18n();
  const toast = useToast();
  const [stacks, setStacks] = useState([]);
  const [vaultSecrets, setVaultSecrets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [deployingId, setDeployingId] = useState('');
  const [showEditor, setShowEditor] = useState(false);

  const [form, setForm] = useState({
    name: '',
    description: '',
    composeYaml: STARTER_TEMPLATES.nginxRedis,
    envVars: []
  });
  const [editingStackName, setEditingStackName] = useState('');
  const [saving, setSaving] = useState(false);
  const [expandedLogId, setExpandedLogId] = useState('');
  const [expandedStackId, setExpandedStackId] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [removeContainersOnDelete, setRemoveContainersOnDelete] = useState(true);
  const yamlRef = useRef(null);

  async function loadStacks() {
    setLoading(true);
    try {
      const res = await api.getStacks();
      setStacks(res.data || []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStacks();
    if (isAdmin) {
      api
        .getSecrets()
        .then((res) => setVaultSecrets(res.data || []))
        .catch(() => setVaultSecrets([]));
    }
  }, [isAdmin]);

  function handleInsertText(snippet) {
    if (!snippet) return;
    const el = yamlRef.current;
    if (el && typeof el.selectionStart === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next =
        form.composeYaml.slice(0, start) + snippet + form.composeYaml.slice(end);
      setForm((prev) => ({ ...prev, composeYaml: next }));
      window.setTimeout(() => {
        el.focus();
        el.setSelectionRange(start + snippet.length, start + snippet.length);
      }, 20);
    } else {
      setForm((prev) => ({ ...prev, composeYaml: `${prev.composeYaml}\n${snippet}` }));
    }
  }

  async function handleUploadDotEnv(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseDotEnvText(text);
      if (parsed.length === 0) {
        toast.error('No se encontraron variables KEY=VALUE en el archivo.');
        return;
      }
      setForm((prev) => {
        const map = new Map(prev.envVars.map((item) => [item.key, item]));
        for (const item of parsed) {
          map.set(item.key, item);
        }
        return { ...prev, envVars: Array.from(map.values()) };
      });
      toast.success(`${t('stacks.envLoadedMsg')}: ${parsed.length}`);
    } catch (err) {
      toast.error(err.message || 'Error leyendo archivo .env');
    }
  }

  function handleAddEnvRow() {
    setForm((prev) => ({
      ...prev,
      envVars: [...prev.envVars, { key: '', value: '', isSecret: false, secretRef: '' }]
    }));
  }

  function handleUpdateEnvRow(idx, patch) {
    setForm((prev) => ({
      ...prev,
      envVars: prev.envVars.map((row, i) => (i === idx ? { ...row, ...patch } : row))
    }));
  }

  function handleRemoveEnvRow(idx) {
    setForm((prev) => ({
      ...prev,
      envVars: prev.envVars.filter((_, i) => i !== idx)
    }));
  }

  async function handleSubmit(deployNow) {
    const cleanName = form.name.trim().toLowerCase();
    if (!cleanName || !form.composeYaml.trim()) return;
    setSaving(true);
    try {
      const cleanEnvVars = form.envVars
        .filter((row) => row.key && row.key.trim())
        .map((row) => ({
          key: row.key.trim(),
          value: row.value || '',
          isSecret: Boolean(row.isSecret),
          secretRef: row.secretRef || ''
        }));

      const res = await api.saveStack({
        name: cleanName,
        hostId: hostId || '',
        description: form.description.trim(),
        composeYaml: form.composeYaml,
        envVars: cleanEnvVars,
        deployNow
      });
      toast.success(
        deployNow
          ? `${t('stacks.deployedMsg')}: ${cleanName} (${res.deploy?.servicesCount || 0})`
          : `${t('stacks.savedMsg')}: ${cleanName}`
      );
      if (res.data?.id && deployNow) {
        setExpandedLogId(res.data.id);
      }
      setEditingStackName('');
      setShowEditor(false);
      await loadStacks();
      if (isAdmin) {
        api
          .getSecrets()
          .then((r) => setVaultSecrets(r.data || []))
          .catch(() => {});
      }
      onChanged?.();
    } catch (err) {
      toast.error(err.message);
      await loadStacks();
    } finally {
      setSaving(false);
    }
  }

  async function handleDeploy(stk) {
    setDeployingId(stk.id);
    try {
      const res = await api.deployStack(stk.id);
      toast.success(`${t('stacks.deployedMsg')}: ${stk.name} (${res.data?.servicesCount || 0})`);
      setExpandedLogId(stk.id);
      await loadStacks();
      onChanged?.();
    } catch (err) {
      toast.error(err.message);
      setExpandedLogId(stk.id);
      await loadStacks();
    } finally {
      setDeployingId('');
    }
  }

  async function handleAction(stk, action) {
    setDeployingId(stk.id);
    try {
      await api.stackAction(stk.id, action);
      toast.success(`${stk.name}: ${action}`);
      await loadStacks();
      onChanged?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeployingId('');
    }
  }

  function handleEdit(stk) {
    setEditingStackName(stk.name);
    setForm({
      name: stk.name,
      description: stk.description || '',
      composeYaml: stk.composeYaml || '',
      envVars: Array.isArray(stk.envVars) ? stk.envVars : []
    });
    setShowEditor(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      await api.deleteStack(deleteTarget.id, removeContainersOnDelete);
      toast.success(`${t('stacks.deletedMsg')}: ${deleteTarget.name}`);
      setDeleteTarget(null);
      await loadStacks();
      onChanged?.();
    } catch (err) {
      toast.error(err.message);
    }
  }

  const inputClass =
    'w-full rounded-xl border border-yellow-300 dark:border-slate-700 bg-yellow-50/20 dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-yellow-400';

  return (
    <div className="space-y-4 w-full">
      {/* Top Action Bar */}
      <section className="flex items-center justify-between gap-3">
        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
          {stacks.length} {t('stacks.countLabel')}
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={loadStacks}
            title={t('inspector.refresh')}
            aria-label={t('inspector.refresh')}
            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-yellow-500 cursor-pointer transition"
          >
            <RefreshIcon className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                if (showEditor && editingStackName) {
                  setEditingStackName('');
                  setForm({
                    name: '',
                    description: '',
                    composeYaml: STARTER_TEMPLATES.nginxRedis,
                    envVars: []
                  });
                } else {
                  setShowEditor((prev) => !prev);
                }
              }}
              title={t('stacks.newBtn')}
              aria-label={t('stacks.newBtn')}
              className="p-1.5 text-yellow-500 hover:text-yellow-400 cursor-pointer transition"
            >
              <PlusIcon className="w-5 h-5" />
            </button>
          )}
        </div>
      </section>

      {/* Compose YAML Editor (Admin only) */}
      {isAdmin && showEditor && (
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-300 dark:border-slate-700 shadow-xs p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-yellow-400 text-slate-900 flex items-center justify-center shrink-0">
                <LayersIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-slate-900 dark:text-white truncate">
                  {editingStackName
                    ? `${t('stacks.editTitle')}: ${editingStackName}`
                    : t('stacks.createTitle')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('stacks.editorDesc')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowEditor(false);
                setEditingStackName('');
              }}
              title={t('common.close')}
              className="p-1 text-slate-400 hover:text-yellow-500 cursor-pointer"
            >
              <CloseIcon className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block mb-1">
                {t('stacks.fieldName')} <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                disabled={Boolean(editingStackName)}
                maxLength={49}
                value={form.name}
                onChange={(e) =>
                  setForm({
                    ...form,
                    name: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '')
                  })
                }
                placeholder="mi-stack-web"
                className={`${inputClass} font-mono disabled:opacity-60`}
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block mb-1">
                {t('stacks.fieldDescription')}
              </label>
              <input
                type="text"
                maxLength={240}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder={t('stacks.descPlaceholder')}
                className={inputClass}
              />
            </div>
          </div>

          {/* Side-by-side: Compose YAML (left) + Managed .env & Secrets (right) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* Left: Compose YAML Editor */}
            <div className="xl:col-span-7 space-y-2.5 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold text-slate-400 uppercase">
                    {t('stacks.templates')}:
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((p) => ({ ...p, composeYaml: STARTER_TEMPLATES.nginxRedis }))
                    }
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-yellow-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
                  >
                    Nginx + Redis
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((p) => ({ ...p, composeYaml: STARTER_TEMPLATES.postgresAdminer }))
                    }
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-yellow-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
                  >
                    PostgreSQL + Adminer
                  </button>
                </div>
              </div>

              <textarea
                ref={yamlRef}
                rows={16}
                spellCheck={false}
                value={form.composeYaml}
                onChange={(e) => setForm({ ...form, composeYaml: e.target.value })}
                placeholder="services:&#10;  app:&#10;    image: nginx:alpine"
                className="flex-1 w-full rounded-xl bg-slate-950 text-emerald-300 border border-slate-700 p-3.5 font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-yellow-400"
              />
            </div>

            {/* Right: .env File Loader & Managed Env/Secret List */}
            <div className="xl:col-span-5 rounded-xl border border-yellow-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                    {t('stacks.envTitle')} ({form.envVars.length})
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                    {t('stacks.envDesc')}
                  </p>
                </div>
                <div className="inline-flex items-center gap-2 shrink-0">
                  <label
                    title={t('stacks.uploadEnv')}
                    aria-label={t('stacks.uploadEnv')}
                    className="p-1 text-slate-500 dark:text-slate-300 hover:text-yellow-500 cursor-pointer transition"
                  >
                    <DownloadIcon className="w-4 h-4 rotate-180" />
                    <input
                      type="file"
                      accept=".env,.txt,text/plain"
                      onChange={handleUploadDotEnv}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleAddEnvRow}
                    title={t('stacks.addEnv')}
                    aria-label={t('stacks.addEnv')}
                    className="p-1 text-yellow-500 hover:text-yellow-400 cursor-pointer transition"
                  >
                    <PlusIcon className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 space-y-2 max-h-[340px] overflow-y-auto pr-0.5">
                {form.envVars.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-8">
                    {t('stacks.envEmpty')}
                  </p>
                ) : (
                  form.envVars.map((row, idx) => (
                    <div
                      key={idx}
                      className={`rounded-xl border p-2.5 space-y-2 transition ${
                        row.isSecret
                          ? 'bg-yellow-50/40 dark:bg-yellow-400/5 border-yellow-300 dark:border-yellow-500/40'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={row.key}
                          onChange={(e) =>
                            handleUpdateEnvRow(idx, {
                              key: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_')
                            })
                          }
                          placeholder="VAR_NAME"
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 font-mono text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-yellow-400"
                        />
                        {row.key && (
                          <button
                            type="button"
                            onClick={() => handleInsertText(`\${${row.key}}`)}
                            title={`${t('stacks.insertVarTitle')}: \${${row.key}}`}
                            className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 hover:bg-yellow-400 hover:text-slate-900 font-mono text-[10px] text-slate-600 dark:text-slate-300 cursor-pointer shrink-0 transition"
                          >
                            ${'{…}'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateEnvRow(idx, {
                              isSecret: !row.isSecret,
                              secretRef: !row.isSecret ? row.secretRef : ''
                            })
                          }
                          title={row.isSecret ? t('stacks.markAsSecret') : t('stacks.markAsPlain')}
                          aria-label={
                            row.isSecret ? t('stacks.markAsSecret') : t('stacks.markAsPlain')
                          }
                          className={`p-1 cursor-pointer shrink-0 transition ${
                            row.isSecret
                              ? 'text-yellow-500'
                              : 'text-slate-400 hover:text-yellow-500'
                          }`}
                        >
                          <LockIcon className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveEnvRow(idx)}
                          title={t('common.delete')}
                          aria-label={t('common.delete')}
                          className="p-1 text-red-500 hover:text-red-400 cursor-pointer shrink-0 transition"
                        >
                          <TrashIcon className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {row.isSecret ? (
                        <div className="space-y-1.5">
                          <select
                            value={row.secretRef || ''}
                            onChange={(e) =>
                              handleUpdateEnvRow(idx, {
                                secretRef: e.target.value,
                                value: e.target.value ? '' : row.value
                              })
                            }
                            className="w-full rounded-lg border border-yellow-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 font-mono text-[11px] text-slate-800 dark:text-yellow-300 focus:outline-none focus:ring-1 focus:ring-yellow-400"
                          >
                            <option value="">{t('stacks.pickVaultSecret')}</option>
                            {vaultSecrets.map((s) => (
                              <option key={s.id} value={`${s.namespace}.${s.key}`}>
                                Vault: {s.namespace}/{s.key} (v{s.version})
                              </option>
                            ))}
                          </select>
                          {!row.secretRef && (
                            <input
                              type="password"
                              value={row.value}
                              onChange={(e) => handleUpdateEnvRow(idx, { value: e.target.value })}
                              placeholder={t('stacks.newSecretValuePlaceholder')}
                              autoComplete="new-password"
                              className="w-full rounded-lg border border-yellow-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-yellow-400"
                            />
                          )}
                        </div>
                      ) : (
                        <input
                          type="text"
                          value={row.value}
                          onChange={(e) => handleUpdateEnvRow(idx, { value: e.target.value })}
                          placeholder="valor"
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 font-mono text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-yellow-400"
                        />
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={saving || !form.name.trim() || !form.composeYaml.trim()}
              onClick={() => handleSubmit(false)}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-yellow-400 text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              {t('stacks.saveDraftBtn')}
            </button>
            <button
              type="button"
              disabled={saving || !form.name.trim() || !form.composeYaml.trim()}
              onClick={() => handleSubmit(true)}
              className="px-5 py-2 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-xs font-bold shadow-xs cursor-pointer disabled:opacity-40"
            >
              {saving ? t('stacks.deployingBtn') : t('stacks.saveDeployBtn')}
            </button>
          </div>
        </section>
      )}

      {/* Stacks List */}
      <section className="space-y-3">
        {stacks.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-yellow-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {t('stacks.empty')}
          </div>
        ) : (
          stacks.map((stk) => {
            const busy = deployingId === stk.id;
            const logOpen = expandedLogId === stk.id;
            const isSelected = expandedStackId === stk.id;
            const isExternal = stk.source === 'external';
            return (
              <div
                key={stk.id}
                className={`bg-white dark:bg-slate-900 rounded-2xl border p-4 shadow-xs space-y-3 transition ${
                  isSelected
                    ? 'border-yellow-400 ring-1 ring-yellow-400/40'
                    : 'border-yellow-200 dark:border-slate-800 hover:border-yellow-300 dark:hover:border-slate-700'
                }`}
              >
                <div
                  onClick={() => setExpandedStackId(isSelected ? '' : stk.id)}
                  className="flex flex-wrap items-center justify-between gap-3 cursor-pointer select-none"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        stk.status === 'running'
                          ? isExternal
                            ? 'bg-sky-500/15 text-sky-500'
                            : 'bg-yellow-400 text-slate-900'
                          : stk.status === 'error'
                            ? 'bg-red-500/15 text-red-500'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <LayersIcon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-bold font-mono text-sm text-slate-900 dark:text-white truncate">
                          {stk.name}
                        </h4>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            isExternal
                              ? 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border border-sky-500/30'
                              : 'bg-yellow-400/20 text-amber-700 dark:text-yellow-300 border border-yellow-400/40'
                          }`}
                        >
                          {isExternal ? t('stacks.sourceExternal') : t('stacks.sourceOtter')}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            stk.status === 'running'
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30'
                              : stk.status === 'partial'
                                ? 'bg-yellow-400/20 text-amber-700 dark:text-yellow-300'
                                : stk.status === 'error'
                                  ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {stk.status}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {stk.containersRunning}/{stk.containersTotal || stk.serviceCount}{' '}
                          {t('stacks.servicesLabel')}
                        </span>
                      </div>
                      {stk.description && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {stk.description}
                        </p>
                      )}
                      {(stk.composeWorkingDir || stk.composeConfigFiles) && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {stk.composeWorkingDir && (
                            <span className="truncate">
                              <strong className="text-slate-600 dark:text-slate-300">
                                {t('stacks.composeFolder')}:
                              </strong>{' '}
                              {stk.composeWorkingDir}
                            </span>
                          )}
                          {stk.composeConfigFiles && (
                            <span className="truncate">
                              <strong className="text-slate-600 dark:text-slate-300">
                                {t('stacks.composeFile')}:
                              </strong>{' '}
                              {stk.composeConfigFiles}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Icon-only actions */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-2.5 shrink-0"
                  >
                    {!isExternal && stk.lastDeployLog && (
                      <button
                        type="button"
                        onClick={() => setExpandedLogId(logOpen ? '' : stk.id)}
                        title={t('stacks.viewLog')}
                        className={`p-1 cursor-pointer transition ${
                          logOpen ? 'text-yellow-500' : 'text-slate-400 hover:text-yellow-500'
                        }`}
                      >
                        <FileTextIcon className="w-4 h-4" />
                      </button>
                    )}
                    {isAdmin && (
                      <>
                        {!isExternal && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDeploy(stk)}
                            title={t('stacks.deployBtn')}
                            className="p-1 text-yellow-500 hover:text-yellow-400 cursor-pointer disabled:opacity-40 transition"
                          >
                            <RefreshIcon className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
                          </button>
                        )}
                        {stk.containersTotal > 0 && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAction(stk, 'start')}
                              title={t('containers.start')}
                              className="p-1 text-emerald-500 hover:text-emerald-400 cursor-pointer disabled:opacity-40 transition"
                            >
                              <PlayIcon className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAction(stk, 'stop')}
                              title={t('containers.stop')}
                              className="p-1 text-amber-500 hover:text-amber-400 cursor-pointer disabled:opacity-40 transition"
                            >
                              <StopIcon className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        {!isExternal && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleEdit(stk)}
                              title={t('stacks.editTitle')}
                              className="p-1 text-slate-400 hover:text-yellow-500 cursor-pointer transition"
                            >
                              <EditIcon className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRemoveContainersOnDelete(true);
                                setDeleteTarget(stk);
                              }}
                              title={t('common.delete')}
                              className="p-1 text-red-500 hover:text-red-400 cursor-pointer transition"
                            >
                              <TrashIcon className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Live Containers inside this Stack (shown when stack is selected) */}
                {isSelected && stk.containers?.length > 0 && (
                  <div className="pt-2 border-t border-yellow-100 dark:border-slate-800/80 space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                      {t('stacks.containersInStack')} ({stk.containers.length})
                    </span>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                      {stk.containers.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/70 px-3 py-2 flex items-center justify-between gap-2 font-mono text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  c.status === 'running' ? 'bg-emerald-500' : 'bg-slate-400'
                                }`}
                              />
                              <span className="font-bold text-slate-900 dark:text-white truncate">
                                {c.name}
                              </span>
                            </div>
                            <span className="text-[10px] text-slate-400 block truncate pl-3">
                              {c.image}
                              {c.ports && c.ports !== '—' ? ` · ${c.ports}` : ''}
                            </span>
                          </div>
                          <span
                            className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-sans font-bold ${
                              c.status === 'running'
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-300'
                            }`}
                          >
                            {c.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Deploy Output Log */}
                {logOpen && stk.lastDeployLog && (
                  <pre className="rounded-xl bg-slate-950 text-slate-200 p-3 font-mono text-[11px] overflow-x-auto max-h-56 whitespace-pre-wrap">
                    {stk.lastDeployLog}
                  </pre>
                )}
              </div>
            );
          })
        )}
      </section>

      {/* Styled In-App Delete Confirmation Dialog */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-red-200 dark:border-red-900/60 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                <TrashIcon className="w-4 h-4 text-red-500" />
                {t('stacks.deleteTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t('stacks.deleteConfirm')}{' '}
              <span className="font-mono font-bold text-slate-900 dark:text-white">
                {deleteTarget.name}
              </span>
              ?
            </p>
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={removeContainersOnDelete}
                onChange={(e) => setRemoveContainersOnDelete(e.target.checked)}
                className="rounded border-slate-300"
              />
              {t('stacks.removeContainersCheck')}
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
              >
                {t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
