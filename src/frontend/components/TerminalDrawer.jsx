import React, { useState, useRef, useEffect } from 'react';
import { api } from '../api.js';
import { TerminalIcon, CloseIcon, TrashIcon } from './Icons.jsx';

export function TerminalDrawer({ hostId, session, onClose }) {
  const [command, setCommand] = useState('');
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState([]);
  const boxRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    setHistory([]);
    setCommand('');
    window.setTimeout(() => inputRef.current?.focus(), 50);
  }, [session?.container?.id, session?.shell, session?.user]);

  useEffect(() => {
    if (boxRef.current) {
      boxRef.current.scrollTop = boxRef.current.scrollHeight;
    }
  }, [history]);

  if (!session?.container) return null;

  async function handleRun(e) {
    e.preventDefault();
    const trimmed = command.trim();
    if (!trimmed || running) return;

    if (trimmed === 'clear') {
      setHistory([]);
      setCommand('');
      return;
    }

    setRunning(true);
    setCommand('');
    try {
      const res = await api.execHostContainer(hostId, session.container.id, {
        command: trimmed,
        shell: session.shell,
        user: session.user
      });
      setHistory((prev) => [
        ...prev,
        {
          cmd: trimmed,
          output: res.data?.output || '',
          exitCode: res.data?.exitCode ?? 0
        }
      ]);
    } catch (err) {
      setHistory((prev) => [
        ...prev,
        {
          cmd: trimmed,
          output: err.message || 'Error ejecutando comando',
          exitCode: 1
        }
      ]);
    } finally {
      setRunning(false);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }

  return (
    <div className="fixed bottom-0 left-0 md:left-64 right-0 z-40 bg-slate-950 text-slate-100 border-t-2 border-yellow-400 shadow-2xl flex flex-col h-72 sm:h-80">
      {/* Header */}
      <div className="px-4 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0 text-xs">
          <TerminalIcon className="w-4 h-4 text-yellow-400 shrink-0" />
          <span className="text-slate-400">Terminal:</span>
          <span className="font-bold text-white truncate">{session.container.name}</span>
          <span className="inline-flex items-center gap-1.5 text-emerald-400 font-semibold">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Connected
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setHistory([])}
            title="Limpiar terminal"
            className="p-1 text-slate-400 hover:text-yellow-400 cursor-pointer"
          >
            <TrashIcon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Cerrar terminal"
            className="p-1 text-slate-400 hover:text-white cursor-pointer"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Output */}
      <div
        ref={boxRef}
        onClick={() => inputRef.current?.focus()}
        className="flex-1 overflow-y-auto px-4 py-3 font-mono text-xs space-y-2 cursor-text"
      >
        <div className="text-slate-500">
          <p>Connecting to {session.container.name}...</p>
          <p>
            Shell: /bin/{session.shell}, User: {session.user}
          </p>
        </div>

        {history.map((item, idx) => (
          <div key={idx} className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-yellow-400 font-bold">
                # {item.cmd}
              </span>
              {item.exitCode !== 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 font-bold">
                  exit {item.exitCode}
                </span>
              )}
            </div>
            {item.output && (
              <pre className="whitespace-pre-wrap break-all text-slate-200 leading-relaxed">
                {item.output}
              </pre>
            )}
          </div>
        ))}

        {/* Prompt Input */}
        <form onSubmit={handleRun} className="flex items-center gap-2 pt-1">
          <span className="text-yellow-400 font-bold shrink-0">#</span>
          <input
            ref={inputRef}
            type="text"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            disabled={running}
            placeholder={running ? 'Ejecutando...' : 'ls -la'}
            className="flex-1 bg-transparent text-slate-100 placeholder:text-slate-600 focus:outline-none font-mono text-xs"
          />
        </form>
      </div>
    </div>
  );
}
