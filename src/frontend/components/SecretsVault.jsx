import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n/I18nContext.jsx';
import { useToast } from './ToastContext.jsx';
import {
  LockIcon,
  SearchIcon,
  RefreshIcon,
  EyeIcon,
  CopyIcon,
  CheckIcon,
  EditIcon,
  TrashIcon,
  CloseIcon,
  HelpCircleIcon
} from './Icons.jsx';

function VaultFieldLabel({ label, required = false, help }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-1">
      <div className="flex items-center gap-1.5">
        <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
          {label}
          {required && <span className="text-red-500 ml-0.5">*</span>}
        </label>
        {help && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            title={help}
            aria-label={help}
            className={`p-0.5 transition cursor-pointer ${
              open ? 'text-yellow-500' : 'text-slate-400 hover:text-yellow-500'
            }`}
          >
            <HelpCircleIcon className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {help && open && (
        <p className="mt-1 rounded-lg bg-yellow-50 dark:bg-slate-800 border border-yellow-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
          {help}
        </p>
      )}
    </div>
  );
}

export function SecretsVault() {
  const { t } = useI18n();
  const toast = useToast();
  const [secrets, setSecrets] = useState([]);
  const [namespaces, setNamespaces] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [nsFilter, setNsFilter] = useState('all');

  // Create / Edit form state
  const [editingSecret, setEditingSecret] = useState(null);
  const [form, setForm] = useState({
    namespace: 'global',
    key: '',
    value: '',
    description: ''
  });
  const [showInputValue, setShowInputValue] = useState(false);
  const [nsDropdownOpen, setNsDropdownOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const nsWrapRef = useRef(null);
  const valueInputRef = useRef(null);

  const allNamespaceOptions = Array.from(new Set(['global', ...namespaces])).sort();
  const filteredNamespaceOptions = form.namespace.trim()
    ? allNamespaceOptions.filter((ns) =>
        ns.toLowerCase().includes(form.namespace.trim().toLowerCase())
      )
    : allNamespaceOptions;

  useEffect(() => {
    if (!nsDropdownOpen) return undefined;
    const onDocClick = (e) => {
      if (nsWrapRef.current && !nsWrapRef.current.contains(e.target)) {
        setNsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [nsDropdownOpen]);

  // Ephemeral revealed values map { [id]: plaintext } auto-cleared after 15s
  const [revealedMap, setRevealedMap] = useState({});
  const [copiedId, setCopiedId] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [historyState, setHistoryState] = useState({
    secretId: '',
    loading: false,
    versions: []
  });
  const [revealedVersionMap, setRevealedVersionMap] = useState({});
  const timersRef = useRef({});

  async function loadSecrets(q = search, ns = nsFilter) {
    setLoading(true);
    try {
      const res = await api.getSecrets({ search: q, namespace: ns });
      setSecrets(res.data || []);
      setNamespaces(res.namespaces || []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadSecrets(search, nsFilter);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [search, nsFilter]);

  useEffect(() => {
    return () => {
      for (const id of Object.keys(timersRef.current)) {
        window.clearTimeout(timersRef.current[id]);
      }
    };
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    if (!form.key.trim()) return;
    if (!editingSecret && !form.value) return;
    setSaving(true);
    try {
      const payload = {
        namespace: form.namespace.trim() || 'global',
        key: form.key.trim(),
        value: form.value,
        description: form.description.trim()
      };
      const res = editingSecret
        ? await api.updateSecret(editingSecret.id, payload)
        : await api.saveSecret(payload);
      toast.success(
        res.data?.updated
          ? `${t('secrets.updatedMsg')}: ${res.data.namespace}/${res.data.key} (v${res.data.version})`
          : `${t('secrets.createdMsg')}: ${res.data.namespace}/${res.data.key}`
      );
      setEditingSecret(null);
      setForm({ namespace: form.namespace.trim() || 'global', key: '', value: '', description: '' });
      setShowInputValue(false);
      await loadSecrets();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleReveal(sec) {
    if (revealedMap[sec.id] !== undefined) {
      window.clearTimeout(timersRef.current[sec.id]);
      delete timersRef.current[sec.id];
      setRevealedMap((prev) => {
        const next = { ...prev };
        delete next[sec.id];
        return next;
      });
      return;
    }

    try {
      const res = await api.revealSecret(sec.id);
      const val = res.data?.value ?? '';
      setRevealedMap((prev) => ({ ...prev, [sec.id]: val }));
      // Auto-hide after 15 seconds for security
      timersRef.current[sec.id] = window.setTimeout(() => {
        setRevealedMap((prev) => {
          const next = { ...prev };
          delete next[sec.id];
          return next;
        });
        delete timersRef.current[sec.id];
      }, 15000);
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function handleCopyValue(sec) {
    try {
      let val = revealedMap[sec.id];
      if (val === undefined) {
        const res = await api.revealSecret(sec.id);
        val = res.data?.value ?? '';
      }
      await navigator.clipboard.writeText(val);
      setCopiedId(`val-${sec.id}`);
      toast.success(t('secrets.copiedValue'));
      window.setTimeout(() => setCopiedId(''), 1500);
    } catch (err) {
      toast.error(err.message || 'No se pudo copiar');
    }
  }

  async function handleCopyRef(sec) {
    try {
      await navigator.clipboard.writeText(sec.ref);
      setCopiedId(`ref-${sec.id}`);
      toast.success(`${t('secrets.copiedRef')}: ${sec.ref}`);
      window.setTimeout(() => setCopiedId(''), 1500);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleStartEdit(sec) {
    setEditingSecret(sec);
    let currentValue = revealedMap[sec.id] ?? '';
    if (!currentValue) {
      try {
        const res = await api.revealSecret(sec.id);
        currentValue = res.data?.value ?? '';
      } catch (err) {
        toast.error(err.message);
      }
    }
    setForm({
      namespace: sec.namespace,
      key: sec.key,
      value: currentValue,
      description: sec.description || ''
    });
    setShowInputValue(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    window.setTimeout(() => valueInputRef.current?.focus(), 100);
  }

  function handleCancelEdit() {
    setEditingSecret(null);
    setForm({ namespace: 'global', key: '', value: '', description: '' });
    setShowInputValue(false);
  }

  async function handleToggleHistory(sec) {
    if (historyState.secretId === sec.id) {
      setHistoryState({ secretId: '', loading: false, versions: [] });
      return;
    }
    setHistoryState({ secretId: sec.id, loading: true, versions: [] });
    try {
      const res = await api.getSecretVersions(sec.id);
      setHistoryState({ secretId: sec.id, loading: false, versions: res.data || [] });
    } catch (err) {
      toast.error(err.message);
      setHistoryState({ secretId: '', loading: false, versions: [] });
    }
  }

  async function handleToggleRevealVersion(secretId, version) {
    const key = `${secretId}:v${version}`;
    if (revealedVersionMap[key] !== undefined) {
      window.clearTimeout(timersRef.current[key]);
      delete timersRef.current[key];
      setRevealedVersionMap((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      return;
    }

    try {
      const res = await api.revealSecretVersion(secretId, version);
      const val = res.data?.value ?? '';
      setRevealedVersionMap((prev) => ({ ...prev, [key]: val }));
      timersRef.current[key] = window.setTimeout(() => {
        setRevealedVersionMap((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
        delete timersRef.current[key];
      }, 15000);
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function handleCopyVersionValue(secretId, version) {
    const key = `${secretId}:v${version}`;
    try {
      let val = revealedVersionMap[key];
      if (val === undefined) {
        const res = await api.revealSecretVersion(secretId, version);
        val = res.data?.value ?? '';
      }
      await navigator.clipboard.writeText(val);
      setCopiedId(key);
      toast.success(t('secrets.copiedValue'));
      window.setTimeout(() => setCopiedId(''), 1500);
    } catch (err) {
      toast.error(err.message || 'No se pudo copiar');
    }
  }

  function renderHistoryPanel(sec) {
    if (historyState.secretId !== sec.id) return null;
    return (
      <div className="rounded-xl bg-slate-50 dark:bg-slate-950/80 border border-yellow-200 dark:border-slate-700 p-3.5 space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-slate-800 dark:text-yellow-300">
            {t('secrets.historyTitle')} · {sec.namespace}/{sec.key}
          </span>
          <button
            type="button"
            onClick={() => setHistoryState({ secretId: '', loading: false, versions: [] })}
            title={t('common.close')}
            className="p-0.5 text-slate-400 hover:text-yellow-500 cursor-pointer"
          >
            <CloseIcon className="w-3.5 h-3.5" />
          </button>
        </div>

        {historyState.loading ? (
          <p className="text-slate-400 py-2 text-center">{t('secrets.loadingHistory')}</p>
        ) : (
          <div className="space-y-1.5">
            {historyState.versions.map((ver) => {
              const vKey = `${sec.id}:v${ver.version}`;
              const revealedVal = revealedVersionMap[vKey];
              return (
                <div
                  key={ver.id || ver.version}
                  className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-black text-slate-900 dark:text-white">
                        v{ver.version}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          ver.isCurrent
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30'
                            : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {ver.isCurrent
                          ? t('secrets.activeVersion')
                          : t('secrets.historicalVersion')}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {t('secrets.validFrom')}: {new Date(ver.validFrom).toLocaleString()} →{' '}
                        {t('secrets.validUntil')}:{' '}
                        {ver.validUntil
                          ? new Date(ver.validUntil).toLocaleString()
                          : t('secrets.activeVersion')}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
                      <span
                        className={
                          revealedVal !== undefined
                            ? 'text-emerald-600 dark:text-emerald-300 break-all'
                            : 'text-slate-400 tracking-widest'
                        }
                      >
                        {revealedVal !== undefined ? revealedVal : ver.maskedValue}
                      </span>
                      <span className="text-slate-400">
                        {t('secrets.changedBy')}: {ver.changedBy}
                      </span>
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={() => handleToggleRevealVersion(sec.id, ver.version)}
                      title={revealedVal !== undefined ? t('secrets.hide') : t('secrets.reveal')}
                      className={`p-1 cursor-pointer ${
                        revealedVal !== undefined
                          ? 'text-yellow-500'
                          : 'text-slate-400 hover:text-yellow-500'
                      }`}
                    >
                      <EyeIcon className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyVersionValue(sec.id, ver.version)}
                      title={t('secrets.copyValue')}
                      className="p-1 text-slate-400 hover:text-yellow-500 cursor-pointer"
                    >
                      {copiedId === vKey ? (
                        <CheckIcon className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <CopyIcon className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      await api.deleteSecret(deleteTarget.id);
      toast.success(`${t('secrets.deletedMsg')}: ${deleteTarget.namespace}/${deleteTarget.key}`);
      setDeleteTarget(null);
      await loadSecrets();
    } catch (err) {
      toast.error(err.message);
    }
  }

  const inputClass =
    'w-full rounded-xl border border-yellow-300 dark:border-slate-700 bg-yellow-50/20 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-yellow-400';

  return (
    <div className="space-y-4 w-full">
      {/* Create / Update Encrypted Secret Form */}
      <form
        onSubmit={handleSave}
        className={`bg-white dark:bg-slate-900 rounded-2xl border shadow-xs p-5 space-y-4 transition ${
          editingSecret
            ? 'border-yellow-400 ring-1 ring-yellow-400/50'
            : 'border-yellow-200 dark:border-slate-800'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-yellow-400 text-slate-900 flex items-center justify-center">
              <LockIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-bold text-slate-900 dark:text-white">
                  {editingSecret
                    ? `${t('secrets.rotate')}: ${editingSecret.namespace}/${editingSecret.key}`
                    : t('secrets.formTitle')}
                </h3>
                {editingSecret && (
                  <span className="px-2 py-0.5 rounded-full bg-yellow-400/20 text-amber-700 dark:text-yellow-300 font-mono text-[10px] font-bold">
                    v{editingSecret.version} → v{editingSecret.version + 1}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {t('secrets.formDesc')}
              </p>
            </div>
          </div>
          {editingSecret && (
            <button
              type="button"
              onClick={handleCancelEdit}
              title={t('common.cancel')}
              aria-label={t('common.cancel')}
              className="p-1 text-slate-400 hover:text-yellow-500 cursor-pointer shrink-0"
            >
              <CloseIcon className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div ref={nsWrapRef} className="relative">
            <VaultFieldLabel
              label={t('secrets.fieldNamespace')}
              help={t('secrets.helpNamespace')}
            />
            <input
              type="text"
              maxLength={64}
              value={form.namespace}
              onFocus={() => setNsDropdownOpen(true)}
              onChange={(e) => {
                setForm({ ...form, namespace: e.target.value });
                setNsDropdownOpen(true);
              }}
              placeholder="global"
              autoComplete="off"
              className={`${inputClass} font-mono`}
            />
            {nsDropdownOpen && filteredNamespaceOptions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-xl max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {filteredNamespaceOptions.map((ns) => (
                  <button
                    key={ns}
                    type="button"
                    onClick={() => {
                      setForm({ ...form, namespace: ns });
                      setNsDropdownOpen(false);
                    }}
                    className={`w-full px-3 py-1.5 text-left font-mono text-xs flex items-center justify-between cursor-pointer transition ${
                      ns === form.namespace
                        ? 'bg-yellow-400/20 text-slate-900 dark:text-yellow-300 font-bold'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{ns}</span>
                    {ns === 'global' && (
                      <span className="font-sans text-[10px] text-slate-400">compartido</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div>
            <VaultFieldLabel
              label={t('secrets.fieldKey')}
              required
              help={t('secrets.helpKey')}
            />
            <input
              type="text"
              required
              maxLength={64}
              value={form.key}
              onChange={(e) => setForm({ ...form, key: e.target.value.toUpperCase() })}
              placeholder="DB_PASSWORD"
              className={`${inputClass} font-mono`}
            />
          </div>
          <div>
            <VaultFieldLabel
              label={t('secrets.fieldValue')}
              required
              help={t('secrets.helpValue')}
            />
            <div className="relative">
              <input
                ref={valueInputRef}
                type={showInputValue ? 'text' : 'password'}
                required={!editingSecret}
                value={form.value}
                onChange={(e) => setForm({ ...form, value: e.target.value })}
                placeholder="••••••••••••"
                autoComplete="new-password"
                className={`${inputClass} font-mono pr-9`}
              />
              <button
                type="button"
                onClick={() => setShowInputValue((v) => !v)}
                title={showInputValue ? t('secrets.hide') : t('secrets.reveal')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-yellow-500 cursor-pointer"
              >
                <EyeIcon className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div>
            <VaultFieldLabel
              label={t('secrets.fieldDescription')}
              help={t('secrets.helpDescription')}
            />
            <input
              type="text"
              maxLength={240}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder={t('secrets.descPlaceholder')}
              className={inputClass}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-[11px] font-mono text-slate-400">
            AES-256-GCM · AAD(namespace:key) · {t('secrets.stackReadyHint')}
          </span>
          <button
            type="submit"
            disabled={saving || !form.key.trim() || (!editingSecret && !form.value)}
            className="px-5 py-2 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50 shrink-0"
          >
            {saving ? t('secrets.savingBtn') : t('secrets.saveBtn')}
          </button>
        </div>
      </form>

      {/* Search & Namespace Filters */}
      <section className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <SearchIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('secrets.searchPlaceholder')}
            className="w-full rounded-xl border border-yellow-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-yellow-400"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setNsFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
              nsFilter === 'all'
                ? 'bg-yellow-400 text-slate-900'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            {t('containers.filterAll')} ({secrets.length})
          </button>
          {namespaces.map((ns) => (
            <button
              key={ns}
              type="button"
              onClick={() => setNsFilter(ns)}
              className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold cursor-pointer transition ${
                nsFilter === ns
                  ? 'bg-yellow-400 text-slate-900'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {ns}
            </button>
          ))}
          <button
            type="button"
            onClick={() => loadSecrets()}
            title={t('inspector.refresh')}
            aria-label={t('inspector.refresh')}
            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-yellow-500 cursor-pointer transition"
          >
            <RefreshIcon className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </section>

      {/* Mobile Cards */}
      <section className="space-y-3 md:hidden">
        {secrets.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-6 text-center text-sm text-slate-400">
            {t('secrets.empty')}
          </div>
        ) : (
          secrets.map((sec) => {
            const revealed = revealedMap[sec.id];
            return (
              <div
                key={sec.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-yellow-200 dark:border-slate-800 p-4 shadow-xs space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full bg-yellow-100 dark:bg-yellow-400/20 text-slate-900 dark:text-yellow-300 font-mono text-[10px] font-bold">
                        {sec.namespace}
                      </span>
                      <span className="font-mono font-bold text-sm text-slate-900 dark:text-white truncate">
                        {sec.key}
                      </span>
                    </div>
                    {sec.description && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {sec.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleHistory(sec)}
                    title={t('secrets.viewHistory')}
                    className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 cursor-pointer transition ${
                      historyState.secretId === sec.id
                        ? 'bg-yellow-400 text-slate-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 hover:text-yellow-500'
                    }`}
                  >
                    v{sec.version}
                  </button>
                </div>

                <div className="rounded-lg bg-slate-100 dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-800 dark:text-emerald-300 break-all">
                  {revealed !== undefined ? revealed : sec.maskedValue}
                </div>

                {renderHistoryPanel(sec)}

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => handleCopyRef(sec)}
                    title={t('secrets.copyRefTitle')}
                    className="font-mono text-[10px] text-slate-400 hover:text-yellow-500 truncate max-w-[60%] cursor-pointer"
                  >
                    {sec.ref}
                  </button>
                  <div className="inline-flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleToggleReveal(sec)}
                      title={revealed !== undefined ? t('secrets.hide') : t('secrets.reveal')}
                      className={`p-1 cursor-pointer ${
                        revealed !== undefined ? 'text-yellow-500' : 'text-slate-400 hover:text-yellow-500'
                      }`}
                    >
                      <EyeIcon className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyValue(sec)}
                      title={t('secrets.copyValue')}
                      className="p-1 text-slate-400 hover:text-yellow-500 cursor-pointer"
                    >
                      {copiedId === `val-${sec.id}` ? (
                        <CheckIcon className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <CopyIcon className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartEdit(sec)}
                      title={t('secrets.rotate')}
                      className="p-1 text-slate-400 hover:text-yellow-500 cursor-pointer"
                    >
                      <EditIcon className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(sec)}
                      title={t('common.delete')}
                      className="p-1 text-red-500 hover:text-red-400 cursor-pointer"
                    >
                      <TrashIcon className="w-4 h-4" />
                    </button>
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
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-yellow-50 dark:bg-slate-800/70 border-b border-yellow-100 dark:border-slate-800 text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
                <th className="px-4 py-3">{t('secrets.colNamespace')}</th>
                <th className="px-4 py-3">{t('secrets.colKey')}</th>
                <th className="px-4 py-3">{t('secrets.colValue')}</th>
                <th className="px-4 py-3">{t('secrets.colRef')}</th>
                <th className="px-4 py-3">{t('secrets.colVersion')}</th>
                <th className="px-4 py-3 text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-yellow-100 dark:divide-slate-800 text-xs">
              {secrets.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                    {t('secrets.empty')}
                  </td>
                </tr>
              ) : (
                secrets.map((sec) => {
                  const revealed = revealedMap[sec.id];
                  return (
                    <React.Fragment key={sec.id}>
                    <tr
                      className="hover:bg-yellow-50/40 dark:hover:bg-slate-800/40 transition"
                    >
                      <td className="px-4 py-3">
                        <span className="px-2.5 py-0.5 rounded-full bg-yellow-100 dark:bg-yellow-400/20 text-slate-900 dark:text-yellow-300 font-mono text-[11px] font-bold">
                          {sec.namespace}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono font-bold text-slate-900 dark:text-white">
                          {sec.key}
                        </p>
                        {sec.description && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                            {sec.description}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono">
                        <span
                          className={
                            revealed !== undefined
                              ? 'text-emerald-600 dark:text-emerald-300 break-all'
                              : 'text-slate-400 tracking-widest'
                          }
                        >
                          {revealed !== undefined ? revealed : sec.maskedValue}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => handleCopyRef(sec)}
                          title={t('secrets.copyRefTitle')}
                          className="font-mono text-[11px] text-slate-500 dark:text-slate-400 hover:text-yellow-500 inline-flex items-center gap-1 cursor-pointer transition"
                        >
                          <span>{sec.ref}</span>
                          {copiedId === `ref-${sec.id}` ? (
                            <CheckIcon className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <CopyIcon className="w-3 h-3 opacity-60" />
                          )}
                        </button>
                      </td>
                      <td className="px-4 py-3 font-mono">
                        <button
                          type="button"
                          onClick={() => handleToggleHistory(sec)}
                          title={t('secrets.viewHistory')}
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold cursor-pointer transition ${
                            historyState.secretId === sec.id
                              ? 'bg-yellow-400 text-slate-900'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-yellow-500'
                          }`}
                        >
                          v{sec.version}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => handleToggleReveal(sec)}
                            title={revealed !== undefined ? t('secrets.hide') : t('secrets.reveal')}
                            aria-label={revealed !== undefined ? t('secrets.hide') : t('secrets.reveal')}
                            className={`p-1 cursor-pointer transition ${
                              revealed !== undefined
                                ? 'text-yellow-500'
                                : 'text-slate-400 hover:text-yellow-500'
                            }`}
                          >
                            <EyeIcon className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyValue(sec)}
                            title={t('secrets.copyValue')}
                            aria-label={t('secrets.copyValue')}
                            className="p-1 text-slate-400 hover:text-yellow-500 cursor-pointer transition"
                          >
                            {copiedId === `val-${sec.id}` ? (
                              <CheckIcon className="w-4 h-4 text-emerald-500" />
                            ) : (
                              <CopyIcon className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStartEdit(sec)}
                            title={t('secrets.rotate')}
                            aria-label={t('secrets.rotate')}
                            className="p-1 text-slate-400 hover:text-yellow-500 cursor-pointer transition"
                          >
                            <EditIcon className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(sec)}
                            title={t('common.delete')}
                            aria-label={t('common.delete')}
                            className="p-1 text-red-500 hover:text-red-400 cursor-pointer transition"
                          >
                            <TrashIcon className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {historyState.secretId === sec.id && (
                      <tr>
                        <td colSpan={6} className="px-4 py-3 bg-slate-50/50 dark:bg-slate-950/40">
                          {renderHistoryPanel(sec)}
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

      {/* Styled In-App Delete Confirmation Dialog */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-red-200 dark:border-red-900/60 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                <TrashIcon className="w-4 h-4 text-red-500" />
                {t('secrets.deleteTitle')}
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
              {t('secrets.deleteConfirm')}{' '}
              <span className="font-mono font-bold text-slate-900 dark:text-white">
                {deleteTarget.namespace}/{deleteTarget.key}
              </span>
              ?
            </p>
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
