import { useState, useEffect, useCallback } from 'react';
import { bookingService } from '../services/bookingService';
import { extractApiError } from '../services/api';
import { useSocket } from '../context/SocketContext';
import { useAuth } from '../context/AuthContext';

export function useBookings(filters = {}) {
  const [bookings, setBookings] = useState([]);
  const [meta, setMeta] = useState({
    total: 0,
    page: 1,
    limit: 20,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const { socket } = useSocket();
  const { user: currentUser } = useAuth();

  const {
    date = '',
    room = '',
    user = '',
    status = '',
    priority = '',
    page,
    limit,
  } = filters;

  const fetchBookings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await bookingService.getBookings({
        date,
        room,
        user,
        status,
        priority,
        page,
        limit,
      });
      setBookings(res.data || []);
      setMeta({
        total: res.total ?? (res.data || []).length,
        page: res.page ?? 1,
        limit: res.limit ?? (limit || 20),
        totalPages: res.totalPages ?? 1,
      });
    } catch (err) {
      const parsed = extractApiError(err);
      setError(parsed.message);
    } finally {
      setLoading(false);
    }
  }, [date, room, user, status, priority, page, limit, currentUser?.id]);

  useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  // Keep calendar & booking lists synced in real time via Socket.IO
  useEffect(() => {
    if (!socket) return;
    const handleSync = () => fetchBookings();

    socket.on('booking:created', handleSync);
    socket.on('booking:updated', handleSync);
    socket.on('booking:cancelled', handleSync);
    socket.on('booking:reviewed', handleSync);

    return () => {
      socket.off('booking:created', handleSync);
      socket.off('booking:updated', handleSync);
      socket.off('booking:cancelled', handleSync);
      socket.off('booking:reviewed', handleSync);
    };
  }, [socket, fetchBookings]);

  return {
    bookings,
    meta,
    loading,
    error,
    refetch: fetchBookings,
  };
}
