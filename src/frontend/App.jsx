import React, { useEffect, useState } from 'react';
import { api, setCsrfToken } from './api.js';
import { useI18n } from './i18n/I18nContext.jsx';
import { LoginView } from './components/LoginView.jsx';
import { AdminDashboard } from './components/AdminDashboard.jsx';
import { ToastProvider } from './components/ToastContext.jsx';

export default function App() {
  const { t } = useI18n();
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    api
      .me()
      .then((res) => {
        setCsrfToken(res.csrfToken);
        setUser(res.user);
      })
      .catch(() => {
        setUser(null);
      })
      .finally(() => {
        setChecking(false);
      });
  }, []);

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-yellow-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 font-semibold">
        {t('loadingApp')}
      </div>
    );
  }

  return (
    <ToastProvider>
      {!user ? <LoginView onAuthenticated={setUser} /> : <AdminDashboard user={user} />}
    </ToastProvider>
  );
}
