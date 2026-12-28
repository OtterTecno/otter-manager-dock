import React, { useState } from 'react';
import { api, setCsrfToken } from '../api.js';
import { useI18n, LanguageSwitcher } from '../i18n/I18nContext.jsx';
import { ThemeToggle } from '../theme/ThemeContext.jsx';
import { MailIcon, LockIcon, ServerIcon } from './Icons.jsx';

export function LoginView({ onAuthenticated }) {
  const { t } = useI18n();
  const [email, setEmail] = useState('admin@otterdock.local');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.login(email, password);
      setCsrfToken(res.csrfToken);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message || t('login.invalidCredentials'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-yellow-50 via-white to-amber-100 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 p-4 transition-colors">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-yellow-200 dark:border-slate-800 overflow-hidden">
        <div className="bg-yellow-400 px-6 sm:px-8 py-5 border-b border-yellow-300 dark:border-yellow-500/30 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-white text-yellow-600 font-black flex items-center justify-center shadow-sm">
              <ServerIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                {t('appName')}
              </h1>
              <p className="text-xs font-medium text-slate-800/80 truncate">
                {t('login.subtitle')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <ThemeToggle />
            <LanguageSwitcher />
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-5">
          {error && (
            <div className="rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 px-4 py-3 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="email"
              className="block text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1.5"
            >
              {t('login.emailLabel')} <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                <MailIcon className="w-4 h-4" />
              </span>
              <input
                id="email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-yellow-300 dark:border-slate-700 bg-yellow-50/30 dark:bg-slate-800 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-yellow-400 focus:bg-white dark:focus:bg-slate-800 transition"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1.5"
            >
              {t('login.passwordLabel')} <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                <LockIcon className="w-4 h-4" />
              </span>
              <input
                id="password"
                type="password"
                required
                minLength={8}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full rounded-xl border border-yellow-300 dark:border-slate-700 bg-yellow-50/30 dark:bg-slate-800 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-yellow-400 focus:bg-white dark:focus:bg-slate-800 transition"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-yellow-400 hover:bg-yellow-500 active:bg-yellow-600 text-slate-900 font-bold py-2.5 px-4 shadow-sm transition disabled:opacity-60 cursor-pointer"
          >
            {loading ? t('login.submitting') : t('login.submit')}
          </button>

          <p className="text-xs text-center text-slate-500 dark:text-slate-400">
            {t('login.hintPrefix')}{' '}
            <code className="bg-yellow-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-slate-800 dark:text-yellow-300">
              ADMIN_PASSWORD
            </code>{' '}
            {t('login.hintSuffix')}
          </p>
        </form>
      </div>
    </div>
  );
}
