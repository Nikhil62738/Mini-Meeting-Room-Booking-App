import { useState, useEffect, useCallback } from 'react';
import { bookingService } from '../services/bookingService';
import { extractApiError } from '../services/api';
import { useSocket } from '../context/SocketContext';

export function useRooms(date) {
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const { socket } = useSocket();

  const fetchRooms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await bookingService.getRooms(date);
      setRooms(res.data || []);
    } catch (err) {
      const parsed = extractApiError(err);
      setError(parsed.message);
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    fetchRooms();
  }, [fetchRooms]);

  useEffect(() => {
    if (!socket) return;
    const handleSync = () => fetchRooms();

    socket.on('booking:created', handleSync);
    socket.on('booking:updated', handleSync);
    socket.on('booking:cancelled', handleSync);
    socket.on('booking:reviewed', handleSync);
    socket.on('room:updated', handleSync);

    return () => {
      socket.off('booking:created', handleSync);
      socket.off('booking:updated', handleSync);
      socket.off('booking:cancelled', handleSync);
      socket.off('booking:reviewed', handleSync);
      socket.off('room:updated', handleSync);
    };
  }, [socket, fetchRooms]);

  return {
    rooms,
    loading,
    error,
    refetch: fetchRooms,
  };
}
