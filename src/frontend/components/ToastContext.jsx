import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { CloseIcon } from './Icons.jsx';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (type, message) => {
      if (!message) return;
      const id = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
      setToasts((prev) => [...prev.slice(-4), { id, type, message: String(message) }]);
      const duration = type === 'error' ? 5500 : 3800;
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    },
    []
  );

  const api = useMemo(
    () => ({
      success: (msg) => push('success', msg),
      error: (msg) => push('error', msg),
      info: (msg) => push('info', msg)
    }),
    [push]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        className="fixed top-4 right-4 z-[100] flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
      >
        {toasts.map((toast) => {
          const style =
            toast.type === 'success'
              ? 'bg-emerald-600 text-white border-emerald-500 shadow-lg shadow-emerald-950/20'
              : toast.type === 'error'
                ? 'bg-red-600 text-white border-red-500 shadow-lg shadow-red-950/20'
                : 'bg-yellow-400 text-slate-900 border-yellow-300 shadow-lg';
          const icon = toast.type === 'success' ? '✓' : toast.type === 'error' ? '✕' : 'i';
          return (
            <div
              key={toast.id}
              className={`pointer-events-auto rounded-xl border px-4 py-3 text-xs font-semibold flex items-start justify-between gap-3 transition-all ${style}`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="w-5 h-5 rounded-full bg-black/15 flex items-center justify-center shrink-0 font-bold text-[11px]">
                  {icon}
                </span>
                <span className="break-words leading-snug pt-0.5">{toast.message}</span>
              </div>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                aria-label="Close"
                className="shrink-0 opacity-80 hover:opacity-100 cursor-pointer pt-0.5"
              >
                <CloseIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return { success: () => {}, error: () => {}, info: () => {} };
  }
  return ctx;
}
