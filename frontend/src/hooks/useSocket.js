import { useContext, useEffect, useRef, useLayoutEffect } from 'react';
import { SocketContext } from '../context/contexts';

export function useSocket() {
  return useContext(SocketContext) ?? { socket: null, connected: false };
}

/**
 * Subscribe to one or more Socket.IO events on the authenticated socket,
 * automatically cleaning up listeners on unmount or when socket changes.
 */
export function useSocketEvent(events, handler) {
  const { socket } = useSocket();
  const handlerRef = useRef(handler);
  useLayoutEffect(() => { handlerRef.current = handler; }, [handler]);

  const eventList = Array.isArray(events) ? events : [events];
  const eventKey = eventList.join('|');

  useEffect(() => {
    if (!socket || !eventKey) return undefined;

    const names = eventKey.split('|').filter(Boolean);
    const listener = (payload) => handlerRef.current(payload);

    for (const name of names) {
      socket.on(name, listener);
    }

    return () => {
      for (const name of names) {
        socket.off(name, listener);
      }
    };
  }, [socket, eventKey]);
}
