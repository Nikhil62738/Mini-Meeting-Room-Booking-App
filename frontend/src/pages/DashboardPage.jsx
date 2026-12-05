import { useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CalendarCheck2,
  CalendarClock,
  DoorOpen,
  Clock3,
  Plus,
  ArrowRight,
  Trash2,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import StatCard from '../components/StatCard';
import StatusBadge from '../components/StatusBadge';
import RoomAvailabilityCard from '../components/RoomAvailabilityCard';
import ConfirmModal from '../components/ConfirmModal';
import EmptyState from '../components/EmptyState';
import { useBookings } from '../hooks/useBookings';
import { useRooms } from '../hooks/useRooms';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ToastProvider';
import { bookingService } from '../services/bookingService';
import { extractApiError } from '../services/api';
import {
  getTodayDateString,
  formatReadableDate,
  formatTime12h,
} from '../utils/dateUtils';

export default function DashboardPage() {
  const navigate = useNavigate();
  const { user, isManager, isAdmin } = useAuth();
  const toast = useToast();
  const today = getTodayDateString();

  const {
    bookings,
    loading: bookingsLoading,
    error: bookingsError,
    refetch: refetchBookings,
  } = useBookings();
  const {
    rooms,
    loading: roomsLoading,
    error: roomsError,
    refetch: refetchRooms,
  } = useRooms(today);

  const [bookingToCancel, setBookingToCancel] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  const stats = useMemo(() => {
    const activeBookings = bookings.filter(
      (b) => !['Cancelled', 'Rejected'].includes(b.approvalStatus)
    );
    const todaysBookings = activeBookings.filter((b) => b.bookingDate === today);
    const upcomingMeetings = activeBookings.filter(
      (b) => b.bookingStatus === 'Approved' || b.bookingStatus === 'Pending'
    );
    const availableRooms = rooms.filter((r) => !r.isOccupiedNow);

    return {
      totalBookings: activeBookings.length,
      todaysCount: todaysBookings.length,
      availableRoomsCount: availableRooms.length,
      totalRoomsCount: rooms.length,
      upcomingCount: upcomingMeetings.length,
    };
  }, [bookings, rooms, today]);

  const recentBookings = useMemo(() => {
    const active = bookings.filter(
      (b) =>
        b.bookingStatus === 'Approved' ||
        b.bookingStatus === 'Pending'
    );
    const source = active.length > 0 ? active : bookings;
    return source.slice(0, 6);
  }, [bookings]);

  const handleRefreshAll = () => {
    refetchBookings();
    refetchRooms();
  };

  const handleConfirmCancel = async (reason) => {
    if (!bookingToCancel) return;
    setCancelling(true);
    try {
      await bookingService.cancelBookingWithReason(bookingToCancel.id, reason);
      toast.success(
        `Cancelled ${bookingToCancel.roomName} reservation for ${bookingToCancel.userName}.`
      );
      setBookingToCancel(null);
      handleRefreshAll();
    } catch (err) {
      const parsed = extractApiError(err);
      toast.error(parsed.message);
      if (parsed.status === 404) {
        setBookingToCancel(null);
        handleRefreshAll();
      }
    } finally {
      setCancelling(false);
    }
  };

  const canCancelBooking = (booking) => {
    if (!user) return true;
    if (isAdmin || isManager) return true;
    if (booking.userId && booking.userId === user.id) return true;
    return !booking.userId && booking.userName?.toLowerCase() === user.name?.toLowerCase();
  };

  const pendingApprovalsCount = useMemo(
    () => bookings.filter((b) => b.approvalStatus === 'Pending').length,
    [bookings]
  );

  const hasError = bookingsError || roomsError;

  return (
    <div className="space-y-8">
      {/* Pending Approval Alert for Managers & Admins */}
      {(isManager || isAdmin) && pendingApprovalsCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>
            You have <strong>{pendingApprovalsCount}</strong> pending booking
            request{pendingApprovalsCount === 1 ? '' : 's'} awaiting review.
          </span>
          <Link
            to="/approvals"
            className="inline-flex items-center gap-1 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
          >
            Review Approvals
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* Error Alert */}
      {hasError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-5 w-5 shrink-0 text-rose-600" />
            <span>{bookingsError || roomsError}</span>
          </div>
          <button
            type="button"
            onClick={handleRefreshAll}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 shadow-2xs ring-1 ring-rose-200 hover:bg-rose-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      )}

      {/* Overview KPI Cards */}
      <section aria-label="Booking Metrics">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            title="Total Bookings"
            value={stats.totalBookings}
            subtitle="Active reservations in system"
            icon={CalendarCheck2}
            accent="indigo"
            loading={bookingsLoading}
          />
          <StatCard
            title="Today's Bookings"
            value={stats.todaysCount}
            subtitle={formatReadableDate(today)}
            icon={Clock3}
            accent="blue"
            loading={bookingsLoading}
          />
          <StatCard
            title="Available Rooms"
            value={
              roomsLoading
                ? '—'
                : `${stats.availableRoomsCount}/${stats.totalRoomsCount}`
            }
            subtitle="Open right now"
            icon={DoorOpen}
            accent="emerald"
            loading={roomsLoading}
          />
          <StatCard
            title="Upcoming Meetings"
            value={stats.upcomingCount}
            subtitle="Scheduled ahead & ongoing"
            icon={CalendarClock}
            accent="amber"
            loading={bookingsLoading}
          />
        </div>
      </section>

      {/* Room Availability Overview */}
      <section aria-label="Room Availability">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Room Availability Overview
            </h2>
            <p className="text-xs text-slate-500">
              Real-time room status and reserved time slots for today
            </p>
          </div>
          <Link
            to="/book"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            New Booking
          </Link>
        </div>

        {roomsLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-52 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {rooms.map((room) => (
              <RoomAvailabilityCard
                key={room.id}
                room={room}
                onBook={(roomName) =>
                  navigate(`/book?room=${encodeURIComponent(roomName)}`)
                }
              />
            ))}
          </div>
        )}
      </section>

      {/* Recent & Upcoming Bookings Table */}
      <section aria-label="Recent Bookings">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Upcoming &amp; Recent Bookings
            </h2>
            <p className="text-xs text-slate-500">
              Chronological snapshot of scheduled meetings
            </p>
          </div>
          <Link
            to="/bookings"
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 transition-colors hover:text-indigo-700"
          >
            <span>View all bookings</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {bookingsLoading ? (
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-5">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-12 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : recentBookings.length === 0 ? (
          <EmptyState
            title="No meetings scheduled yet"
            description="Get started by reserving one of our meeting rooms for your team."
            actionLabel="Book a Room"
            onAction={() => navigate('/book')}
          />
        ) : (
          <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200/80 text-left text-sm">
                <thead className="bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3.5">Room</th>
                    <th className="px-5 py-3.5">Date</th>
                    <th className="px-5 py-3.5">Time Slot</th>
                    <th className="px-5 py-3.5">Organizer</th>
                    <th className="px-5 py-3.5">Status</th>
                    <th className="px-5 py-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {recentBookings.map((booking) => (
                    <tr
                      key={booking.id}
                      className="transition-colors hover:bg-slate-50/70"
                    >
                      <td className="whitespace-nowrap px-5 py-3.5 font-medium text-slate-900">
                        {booking.roomName}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-slate-600">
                        {formatReadableDate(booking.bookingDate)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-slate-600">
                        {formatTime12h(booking.startTime)} –{' '}
                        {formatTime12h(booking.endTime)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-slate-700">
                        {booking.userName}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5">
                        <StatusBadge status={booking.bookingStatus} />
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-right">
                        {canCancelBooking(booking) ? (
                          <button
                            type="button"
                            onClick={() => setBookingToCancel(booking)}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Cancel
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <ConfirmModal
        isOpen={Boolean(bookingToCancel)}
        booking={bookingToCancel}
        loading={cancelling}
        onCancel={() => setBookingToCancel(null)}
        onConfirm={handleConfirmCancel}
      />
    </div>
  );
}

