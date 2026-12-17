import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from '../hooks/useAuth';
import { SocketContext } from './contexts';

const SOCKET_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(
  /\/api\/?$/,
  ''
);

export function SocketProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.id ?? user?._id ?? null;
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!userId || !token) return undefined;

    const client = io(SOCKET_URL, {
      auth: { token },
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });

    let toastTimer = null;

    const handleConnect = () => {
      setSocket(client);
      setConnected(true);
    };
    const handleDisconnect = () => setConnected(false);
    const handleRegenerated = (payload) => {
      const versionText = payload?.version ? ` (v${payload.version})` : '';
      const timingText =
        payload?.generationTimeMs != null ? ` in ${payload.generationTimeMs} ms` : '';
      setToast({
        id: Date.now(),
        title: `Schedule regenerated${versionText}`,
        detail: `Your study blocks have been updated${timingText}.`,
      });
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => setToast(null), 4000);
    };

    client.on('connect', handleConnect);
    client.on('disconnect', handleDisconnect);
    client.on('schedule:regenerated', handleRegenerated);


    return () => {
      if (toastTimer) clearTimeout(toastTimer);
      client.off('connect', handleConnect);
      client.off('disconnect', handleDisconnect);
      client.off('schedule:regenerated', handleRegenerated);
      client.disconnect();
      setToast(null);
      setSocket(null);
      setConnected(false);
    };
  }, [userId]);

  return (
    <SocketContext.Provider value={{ socket, connected }}>
      {children}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 max-w-sm bg-white dark:bg-[#111827]/95 backdrop-blur-xl border border-teal-300 dark:border-teal-500/40 shadow-[0_18px_45px_rgba(15,23,42,0.18)] dark:shadow-[0_18px_45px_rgba(0,0,0,0.65)] rounded-2xl px-4 py-3.5 flex items-start gap-3"
        >
          <span className="mt-1 w-2.5 h-2.5 rounded-full bg-teal-500 shadow-[0_0_10px_rgba(20,184,166,0.7)] shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">{toast.title}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{toast.detail}</p>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white text-base leading-none shrink-0 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}
    </SocketContext.Provider>
  );
}
