import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
} from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext';

const SocketContext = createContext(null);

function getSocketBaseUrl() {
  if (import.meta.env.VITE_SOCKET_URL) {
    return import.meta.env.VITE_SOCKET_URL;
  }
  if (import.meta.env.DEV) {
    // Use Vite's same-origin websocket proxy during local development.
    return window.location.origin;
  }
  const apiBase =
    import.meta.env.VITE_API_BASE_URL ||
    'https://meeting-room-booking-ht53.onrender.com/api';
  return apiBase.replace(/\/api\/?$/, '');
}

export function SocketProvider({ children }) {
  const { isAuthenticated } = useAuth();
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const activeChannelRef = useRef({ roomName: null, date: null });

  useEffect(() => {
    const socketInstance = io(getSocketBaseUrl(), {
      transports: ['websocket', 'polling'],
      autoConnect: false,
    });

    socketInstance.on('connect', () => {
      setConnected(true);
      if (activeChannelRef.current.roomName) {
        socketInstance.emit('join:room', activeChannelRef.current);
      }
    });

    socketInstance.on('disconnect', () => {
      setConnected(false);
    });

    setSocket(socketInstance);
    // StrictMode runs an extra setup/cleanup cycle in development. Deferring
    // connect lets that discarded instance clean up before opening a socket.
    const connectTimer = window.setTimeout(() => {
      const token = localStorage.getItem('roomflow_token');
      if (token) {
        socketInstance.auth = { token };
        socketInstance.connect();
      }
    }, 0);

    return () => {
      window.clearTimeout(connectTimer);
      socketInstance.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!socket || !isAuthenticated) return;
    socket.auth = { token: localStorage.getItem('roomflow_token') };
    if (!socket.connected) socket.connect();
  }, [socket, isAuthenticated]);

  const joinRoomChannel = useCallback(
    (roomName, date) => {
      if (!socket || !roomName) return;
      const prev = activeChannelRef.current;
      if (prev.roomName && (prev.roomName !== roomName || prev.date !== date)) {
        socket.emit('leave:room', prev);
      }
      const next = { roomName, date };
      activeChannelRef.current = next;
      socket.emit('join:room', next);
    },
    [socket]
  );

  const leaveRoomChannel = useCallback(() => {
    if (!socket) return;
    if (activeChannelRef.current.roomName) {
      socket.emit('leave:room', activeChannelRef.current);
      activeChannelRef.current = { roomName: null, date: null };
    }
  }, [socket]);

  return (
    <SocketContext.Provider
      value={{ socket, connected, joinRoomChannel, leaveRoomChannel }}
    >
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  const ctx = useContext(SocketContext);
  if (!ctx) {
    throw new Error('useSocket must be used within a SocketProvider');
  }
  return ctx;
}
