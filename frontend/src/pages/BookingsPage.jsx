import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Filter,
  ArrowUpDown,
  Trash2,
  Pencil,
  QrCode,
  FileSpreadsheet,
  FileText,
  X,
  RefreshCw,
  AlertCircle,
  CalendarPlus,
  Video,
} from 'lucide-react';
import StatusBadge, { PriorityBadge } from '../components/StatusBadge';
import ConfirmModal from '../components/ConfirmModal';
import EditBookingModal from '../components/EditBookingModal';
import QrCheckInModal from '../components/QrCheckInModal';
import Pagination from '../components/Pagination';
import EmptyState from '../components/EmptyState';
import { useBookings } from '../hooks/useBookings';
import { useRooms } from '../hooks/useRooms';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ToastProvider';
import { bookingService } from '../services/bookingService';
import { extractApiError } from '../services/api';
import {
  formatReadableDate,
  formatTime12h,
  getTodayDateString,
} from '../utils/dateUtils';

export default function BookingsPage() {
  const navigate = useNavigate();
  const { user, isManager, isAdmin } = useAuth();
  const toast = useToast();

  const [dateFilter, setDateFilter] = useState('');
  const [roomFilter, setRoomFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [userSearchInput, setUserSearchInput] = useState('');
  const [debouncedUserSearch, setDebouncedUserSearch] = useState('');
  const [sortOrder, setSortOrder] = useState('asc');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  const [editingBooking, setEditingBooking] = useState(null);
  const [qrBooking, setQrBooking] = useState(null);
  const [bookingToCancel, setBookingToCancel] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  const canManageBooking = (booking) => {
    if (!user) return true;
    if (isAdmin || isManager) return true;
    if (booking.userId && booking.userId === user.id) return true;
    return !booking.userId && booking.userName?.toLowerCase() === user.name?.toLowerCase();
  };

  const canJoinVideo = (booking) => {
    if (booking.approvalStatus !== 'Approved' || !booking.meetingRoomId) return false;
    if (canManageBooking(booking)) return true;
    return (
      Array.isArray(booking.attendees) &&
      booking.attendees.some((a) => a.userId === user?.id)
    );
  };

  // Debounce user search input so API queries stay smooth
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedUserSearch(userSearchInput);
    }, 250);
    return () => clearTimeout(timer);
  }, [userSearchInput]);

  const { rooms } = useRooms();
  const { bookings, meta, loading, error, refetch } = useBookings({
    date: dateFilter,
    room: roomFilter,
    user: debouncedUserSearch,
    status: statusFilter,
    priority: priorityFilter,
    page,
    limit,
  });

  // Reset to page 1 when filters change
  useEffect(() => {
    setPage(1);
  }, [dateFilter, roomFilter, debouncedUserSearch, statusFilter, priorityFilter]);

  const sortedBookings = useMemo(() => {
    const copy = [...bookings];
    copy.sort((a, b) => {
      const cmpDate = a.bookingDate.localeCompare(b.bookingDate);
      const cmp =
        cmpDate !== 0 ? cmpDate : a.startMinutes - b.startMinutes;
      return sortOrder === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [bookings, sortOrder]);

  const hasActiveFilters = Boolean(
    dateFilter || roomFilter || userSearchInput || statusFilter || priorityFilter
  );

  const clearFilters = () => {
    setDateFilter('');
    setRoomFilter('');
    setStatusFilter('');
    setPriorityFilter('');
    setUserSearchInput('');
    setDebouncedUserSearch('');
  };

  const handleConfirmCancel = async (reason) => {
    if (!bookingToCancel) return;
    setCancelling(true);
    try {
      await bookingService.cancelBookingWithReason(bookingToCancel.id, reason);
      toast.success(
        `Booking for ${bookingToCancel.roomName} on ${bookingToCancel.bookingDate} was cancelled.`
      );
      setBookingToCancel(null);
      await refetch();
    } catch (err) {
      const parsed = extractApiError(err);
      toast.error(parsed.message);
      if (parsed.status === 404) {
        setBookingToCancel(null);
        await refetch();
      }
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Filter & Search Bar */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          {/* Search by User Name */}
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={userSearchInput}
              onChange={(e) => setUserSearchInput(e.target.value)}
              placeholder="Search by user name..."
              aria-label="Search bookings by user name"
              className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-all focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          {/* Filter by Room */}
          <div className="relative md:col-span-3">
            <Filter className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <select
              value={roomFilter}
              onChange={(e) => setRoomFilter(e.target.value)}
              aria-label="Filter by room name"
              className="w-full appearance-none rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-8 text-sm text-slate-900 outline-none transition-all focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="">All Rooms</option>
              {rooms.map((room) => (
                <option key={room.id} value={room.name}>
                  {room.name}
                </option>
              ))}
            </select>
          </div>

          {/* Filter by Date */}
          <div className="flex items-center gap-2 md:col-span-3">
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filter by date"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-all focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
            />
            <button
              type="button"
              onClick={() => setDateFilter(getTodayDateString())}
              className="shrink-0 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
            >
              Today
            </button>
          </div>

          {/* Sort Order */}
          <div className="flex items-center justify-end gap-2 md:col-span-2">
            <button
              type="button"
              onClick={() =>
                setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))
              }
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <ArrowUpDown className="h-3.5 w-3.5 text-slate-500" />
              {sortOrder === 'asc' ? 'Earliest First' : 'Latest First'}
            </button>
          </div>
        </div>

        {/* Status & Priority Filter Row */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by booking status"
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option>
            <option value="Cancelled">Cancelled</option>
            <option value="Completed">Completed</option>
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label="Filter by priority"
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="">All Priorities</option>
            <option value="Low">Low</option>
            <option value="Normal">Normal</option>
            <option value="High">High</option>
            <option value="Urgent">Urgent</option>
          </select>
        </div>

        {/* Active filter bar */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <span>
            Showing <strong className="text-slate-800">{sortedBookings.length}</strong>{' '}
            {sortedBookings.length === 1 ? 'booking' : 'bookings'}
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                bookingService
                  .downloadExport('excel', {
                    date: dateFilter,
                    room: roomFilter,
                    approvalStatus: ['Approved', 'Pending', 'Rejected', 'Cancelled'].includes(statusFilter)
                      ? statusFilter
                      : undefined,
                  })
                  .catch((err) => toast.error(extractApiError(err).message))
              }
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 font-medium text-emerald-700 hover:bg-emerald-600 hover:text-white"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel
            </button>
            <button
              type="button"
              onClick={() =>
                bookingService
                  .downloadExport('pdf', {
                    date: dateFilter,
                    room: roomFilter,
                    approvalStatus: ['Approved', 'Pending', 'Rejected', 'Cancelled'].includes(statusFilter)
                      ? statusFilter
                      : undefined,
                  })
                  .catch((err) => toast.error(extractApiError(err).message))
              }
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1 font-medium text-rose-700 hover:bg-rose-600 hover:text-white"
            >
              <FileText className="h-3.5 w-3.5" />
              PDF
            </button>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-200"
              >
                <X className="h-3.5 w-3.5" />
                Clear filters
              </button>
            )}
            <button
              type="button"
              onClick={refetch}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-600 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-5 w-5 text-rose-600" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={refetch}
            className="rounded-lg bg-white px-3 py-1 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100"
          >
            Retry
          </button>
        </div>
      )}

      {/* Bookings Content */}
      {loading ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-14 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      ) : sortedBookings.length === 0 ? (
        <EmptyState
          title={hasActiveFilters ? 'No matching bookings' : 'No bookings yet'}
          description={
            hasActiveFilters
              ? 'Try adjusting or clearing your date, room, or user filters.'
              : 'Your meeting room schedule is completely open. Create the first booking now.'
          }
          actionLabel={hasActiveFilters ? 'Clear Filters' : 'Book a Room'}
          onAction={hasActiveFilters ? clearFilters : () => navigate('/book')}
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card md:block">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200/80 text-left text-sm">
                <thead className="bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3.5">Booking ID</th>
                    <th className="px-5 py-3.5">Room Name</th>
                    <th className="px-5 py-3.5">Date</th>
                    <th className="px-5 py-3.5">Start Time</th>
                    <th className="px-5 py-3.5">End Time</th>
                    <th className="px-5 py-3.5">User Name</th>
                    <th className="px-5 py-3.5">Priority</th>
                    <th className="px-5 py-3.5">Status</th>
                    <th className="px-5 py-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {sortedBookings.map((booking) => (
                    <tr
                      key={booking.id}
                      className="transition-colors hover:bg-slate-50/70"
                    >
                      <td
                        className="whitespace-nowrap px-5 py-3.5 font-mono text-xs text-slate-500"
                        title={booking.id}
                      >
                        #{booking.id.slice(-8)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 font-semibold text-slate-900">
                        <div>{booking.roomName}</div>
                        {(booking.topic || booking.purpose) && (
                          <div className="max-w-[180px] truncate text-[11px] font-normal text-slate-500">
                            {booking.topic || booking.purpose}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-slate-600">
                        {formatReadableDate(booking.bookingDate)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-slate-700">
                        {formatTime12h(booking.startTime)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-slate-700">
                        {formatTime12h(booking.endTime)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-slate-700">
                        {booking.userName}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5">
                        <PriorityBadge priority={booking.priority} />
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5">
                        <StatusBadge status={booking.bookingStatus} />
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-right">
                        {!['Cancelled', 'Rejected'].includes(booking.approvalStatus) &&
                        (canManageBooking(booking) || canJoinVideo(booking)) ? (
                          <div className="inline-flex items-center gap-1.5">
                            {canJoinVideo(booking) && (
                              <button
                                type="button"
                                onClick={() =>
                                  navigate(`/meeting/${booking.meetingRoomId}`)
                                }
                                title="Join WebRTC Video Meeting"
                                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-600 hover:text-white"
                              >
                                <Video className="h-3.5 w-3.5" />
                                Join
                              </button>
                            )}
                            {canManageBooking(booking) && (
                              <>
                                {booking.approvalStatus === 'Approved' && (
                                  <button
                                    type="button"
                                    onClick={() => setQrBooking(booking)}
                                    title="QR Check-In Pass"
                                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-600 hover:text-white"
                                  >
                                    <QrCode className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setEditingBooking(booking)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setBookingToCancel(booking)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-600 hover:text-white"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Cancel
                                </button>
                              </>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">
                            {booking.cancellationReason || booking.rejectionReason || 'View only'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {sortedBookings.map((booking) => (
              <div
                key={booking.id}
                className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-[11px] text-slate-400">
                      #{booking.id.slice(-8)}
                    </span>
                    <h3 className="text-base font-semibold text-slate-900">
                      {booking.roomName}
                    </h3>
                  </div>
                  <StatusBadge status={booking.bookingStatus} />
                </div>

                <div className="mt-3 space-y-1.5 text-xs text-slate-600">
                  <p>
                    <strong className="text-slate-800">Date:</strong>{' '}
                    {formatReadableDate(booking.bookingDate)}
                  </p>
                  <p>
                    <strong className="text-slate-800">Time:</strong>{' '}
                    {formatTime12h(booking.startTime)} –{' '}
                    {formatTime12h(booking.endTime)}
                  </p>
                  <p>
                    <strong className="text-slate-800">Organizer:</strong>{' '}
                    {booking.userName}
                  </p>
                </div>

                <div className="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-3">
                  {canManageBooking(booking) ? (
                    <>
                      {booking.approvalStatus !== 'Rejected' && (
                        <button
                          type="button"
                          onClick={() => setEditingBooking(booking)}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setBookingToCancel(booking)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-600 hover:text-white"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Cancel Booking
                      </button>
                    </>
                  ) : (
                    <span className="text-xs text-slate-400">View only</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Pagination */}
      {!loading && meta.total > 0 && (
        <Pagination
          page={meta.page}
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

      {/* Floating Mobile Quick Book */}
      <div className="flex justify-end md:hidden">
        <button
          type="button"
          onClick={() => navigate('/book')}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
        >
          <CalendarPlus className="h-4 w-4" />
          New Booking
        </button>
      </div>

      <EditBookingModal
        isOpen={Boolean(editingBooking)}
        booking={editingBooking}
        rooms={rooms}
        onClose={() => setEditingBooking(null)}
        onSaved={refetch}
      />

      <ConfirmModal
        isOpen={Boolean(bookingToCancel)}
        booking={bookingToCancel}
        loading={cancelling}
        onCancel={() => setBookingToCancel(null)}
        onConfirm={handleConfirmCancel}
      />

      <QrCheckInModal
        isOpen={Boolean(qrBooking)}
        booking={qrBooking}
        onClose={() => setQrBooking(null)}
        onCheckedIn={refetch}
      />
    </div>
  );
}

