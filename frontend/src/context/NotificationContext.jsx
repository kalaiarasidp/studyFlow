import { useCallback, useEffect, useRef } from 'react';
import { useResource } from '../hooks/useResource';
import notificationService from '../services/notificationService';
import { useAuth } from '../hooks/useAuth';
import { useSocketEvent } from '../hooks/useSocket';
import { NotificationContext } from './contexts';

export function NotificationProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.id ?? user?._id ?? null;

  const load = useCallback(() => userId ? notificationService.getAll({ limit: 30 }) : null, [userId]);
  const { data, loading, refetch: fetchNotifications } = useResource(userId ? load : null, 'Failed to load notifications');
  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unreadCount ?? 0;

  // The server counts all unread items, including those outside this page.
  const refreshTimer = useRef(null);
  const cancelRefresh = useCallback(() => clearTimeout(refreshTimer.current), []);
  useEffect(() => cancelRefresh, [cancelRefresh, userId]);
  useSocketEvent(['notification:new', 'notification:read', 'connect'], () => {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(fetchNotifications, 100);
  });

  const markRead = useCallback(
    async (id) => {
      try {
        await notificationService.markRead(id);
      } catch { /* Reconcile with the server even after an interrupted write. */ }
      await fetchNotifications();
    },
    [fetchNotifications]
  );

  const markAllRead = useCallback(async () => {
    try {
      await notificationService.markAllRead();
    } catch { /* Reconcile with the server even after an interrupted write. */ }
    await fetchNotifications();
  }, [fetchNotifications]);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        loading,
        markRead,
        markAllRead,
        refetch: fetchNotifications,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}
