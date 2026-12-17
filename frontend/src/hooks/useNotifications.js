import { useContext } from 'react';
import { NotificationContext } from '../context/contexts';

export function useNotifications() {
  return (
    useContext(NotificationContext) ?? {
      notifications: [],
      unreadCount: 0,
      loading: false,
      markRead: async () => {},
      markAllRead: async () => {},
      refetch: async () => {},
    }
  );
}
