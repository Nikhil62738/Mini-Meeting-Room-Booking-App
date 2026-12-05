import { useState, useEffect, useCallback } from 'react';
import { History, RefreshCw, Filter } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import Pagination from '../components/Pagination';
import { bookingService } from '../services/bookingService';
import { useRooms } from '../hooks/useRooms';
import { useSocket } from '../context/SocketContext';
import { extractApiError } from '../services/api';
import { useToast } from '../components/ToastProvider';
import { formatReadableDate, formatTime12h } from '../utils/dateUtils';

const ACTION_BADGES = {
  CREATED: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  RESCHEDULED: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  UPDATED: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  APPROVED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  REJECTED: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  CANCELLED: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  DELETED: 'bg-rose-100 text-rose-800 ring-rose-600/20',
};

export default function BookingHistoryPage() {
  const toast = useToast();
  const { socket } = useSocket();
  const { rooms } = useRooms();

  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [roomFilter, setRoomFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1 });

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await bookingService.getBookingHistory({
        room: roomFilter,
        action: actionFilter,
        date: dateFilter,
        page,
        limit,
      });
      setEntries(res.data || []);
      setMeta({
        total: res.total ?? (res.data || []).length,
        totalPages: res.totalPages ?? 1,
      });
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [roomFilter, actionFilter, dateFilter, page, limit, toast]);

  useEffect(() => {
    setPage(1);
  }, [roomFilter, actionFilter, dateFilter]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  useEffect(() => {
    if (!socket) return;
    const sync = () => fetchHistory();
    socket.on('booking:created', sync);
    socket.on('booking:updated', sync);
    socket.on('booking:cancelled', sync);
    socket.on('booking:reviewed', sync);
    return () => {
      socket.off('booking:created', sync);
      socket.off('booking:updated', sync);
      socket.off('booking:cancelled', sync);
      socket.off('booking:reviewed', sync);
    };
  }, [socket, fetchHistory]);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Filter className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <select
              value={roomFilter}
              onChange={(e) => setRoomFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900"
            >
              <option value="">All Rooms</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.name}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900"
            >
              <option value="">All Actions</option>
              <option value="CREATED">Created</option>
              <option value="RESCHEDULED">Rescheduled</option>
              <option value="UPDATED">Updated</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900"
            />
          </div>

          <div className="flex justify-end md:col-span-2">
            <button
              type="button"
              onClick={fetchHistory}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-14 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <EmptyState
          title="No booking history recorded"
          description="Booking creations, reschedules, approvals, rejections, and cancellations are logged here automatically."
        />
      ) : (
        <div className="space-y-3">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card"
            >
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                  <History className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                        ACTION_BADGES[entry.action] || ACTION_BADGES.UPDATED
                      }`}
                    >
                      {entry.action}
                    </span>
                    <span className="text-sm font-semibold text-slate-900">
                      {entry.roomName}
                    </span>
                    <span className="text-xs text-slate-500">
                      {formatReadableDate(entry.bookingDate)} ·{' '}
                      {formatTime12h(entry.startTime)} –{' '}
                      {formatTime12h(entry.endTime)}
                    </span>
                  </div>

                  <p className="mt-1 text-xs text-slate-600">
                    Performed by <strong>{entry.actorName}</strong> (
                    {entry.actorRole})
                    {entry.bookingOwnerName &&
                      entry.bookingOwnerName !== entry.actorName &&
                      ` · Owner: ${entry.bookingOwnerName}`}
                  </p>

                  {entry.reason && (
                    <p className="mt-1 rounded-lg bg-slate-50 px-2.5 py-1 text-xs text-slate-600">
                      Note: {entry.reason}
                    </p>
                  )}

                  {entry.previousState && entry.newState && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Changed from{' '}
                      <span className="font-medium">
                        {entry.previousState.bookingDate}{' '}
                        {entry.previousState.startTime}–{entry.previousState.endTime}
                      </span>{' '}
                      to{' '}
                      <span className="font-medium text-indigo-700">
                        {entry.newState.bookingDate}{' '}
                        {entry.newState.startTime}–{entry.newState.endTime}
                      </span>
                    </p>
                  )}
                </div>
              </div>

              <span className="text-[11px] text-slate-400">
                {new Date(entry.createdAt).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      )}

      {!loading && meta.total > 0 && (
        <Pagination
          page={page}
          totalPages={meta.totalPages}
          total={meta.total}
          limit={limit}
          onPageChange={setPage}
          onLimitChange={(nextLimit) => {
            setLimit(nextLimit);
            setPage(1);
          }}
        />
      )}
    </div>
  );
}
