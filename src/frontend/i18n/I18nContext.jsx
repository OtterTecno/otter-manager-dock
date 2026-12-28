import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';
import { translations } from './translations.js';

const STORAGE_KEY = 'otter_lang';
const SUPPORTED_LANGS = ['es', 'en'];

function getInitialLang() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved && SUPPORTED_LANGS.includes(saved)) return saved;
  } catch {
    // Ignore storage access issues
  }
  return 'es';
}

const I18nContext = createContext(null);

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(getInitialLang);

  const setLang = useCallback((nextLang) => {
    if (!SUPPORTED_LANGS.includes(nextLang)) return;
    setLangState(nextLang);
    try {
      window.localStorage.setItem(STORAGE_KEY, nextLang);
    } catch {
      // Ignore storage access issues
    }
    document.documentElement.lang = nextLang;
  }, []);

  const t = useCallback(
    (path) => {
      const keys = path.split('.');
      let current = translations[lang] || translations.es;
      for (const k of keys) {
        if (current && Object.prototype.hasOwnProperty.call(current, k)) {
          current = current[k];
        } else {
          return path;
        }
      }
      return typeof current === 'string' ? current : path;
    },
    [lang]
  );

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within I18nProvider');
  }
  return ctx;
}

export function LanguageSwitcher({ className = '' }) {
  const { lang, setLang } = useI18n();

  return (
    <div
      className={`inline-flex items-center rounded-xl border border-yellow-300 dark:border-slate-700 bg-yellow-50 dark:bg-slate-800 p-0.5 text-xs font-bold ${className}`}
      role="group"
      aria-label="Language"
    >
      {SUPPORTED_LANGS.map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => setLang(code)}
          className={`px-2.5 py-1 rounded-lg uppercase transition cursor-pointer ${
            lang === code
              ? 'bg-yellow-400 text-slate-900 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          {code}
        </button>
      ))}
    </div>
  );
}
