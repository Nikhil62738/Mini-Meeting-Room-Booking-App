import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Pencil,
  Trash2,
  CalendarPlus,
  RefreshCw,
  QrCode,
  CheckSquare,
  Video,
} from 'lucide-react';
import StatusBadge, { PriorityBadge } from '../components/StatusBadge';
import ConfirmModal from '../components/ConfirmModal';
import EditBookingModal from '../components/EditBookingModal';
import QrCheckInModal from '../components/QrCheckInModal';
import EmptyState from '../components/EmptyState';
import { bookingService } from '../services/bookingService';
import { extractApiError } from '../services/api';
import { useRooms } from '../hooks/useRooms';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { useToast } from '../components/ToastProvider';
import { formatReadableDate, formatTime12h } from '../utils/dateUtils';

export default function MyBookingsPage() {
  const navigate = useNavigate();
  const { user, isAdmin, isManager } = useAuth();
  const toast = useToast();

  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editingBooking, setEditingBooking] = useState(null);
  const [qrBooking, setQrBooking] = useState(null);
  const [bookingToCancel, setBookingToCancel] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  const { rooms } = useRooms();
  const { socket } = useSocket();

  const fetchMyBookings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await bookingService.getMyBookings();
      setBookings(res.data || []);
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchMyBookings();
  }, [fetchMyBookings]);

  useEffect(() => {
    if (!socket) return;
    const sync = () => fetchMyBookings();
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
  }, [socket, fetchMyBookings]);

  const handleConfirmCancel = async (reason) => {
    if (!bookingToCancel) return;
    setCancelling(true);
    try {
      await bookingService.cancelBookingWithReason(bookingToCancel.id, reason);
      toast.success(`Cancelled booking for ${bookingToCancel.roomName}.`);
      setBookingToCancel(null);
      await fetchMyBookings();
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            My Personal Reservations ({bookings.length})
          </h2>
          <p className="text-xs text-slate-500">
            Edit times, check approval status, or cancel your scheduled meetings.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchMyBookings}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => navigate('/book')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <CalendarPlus className="h-4 w-4" />
            New Booking
          </button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-14 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      ) : bookings.length === 0 ? (
        <EmptyState
          title="You have no personal bookings"
          description="Reserve a room to collaborate with your team."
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
                  <th className="px-5 py-3.5">Purpose</th>
                  <th className="px-5 py-3.5">Priority</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {bookings.map((booking) => (
                  <tr key={booking.id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-5 py-3.5 font-semibold text-slate-900">
                      <div>{booking.roomName}</div>
                      {booking.venue && booking.venue !== booking.roomName && (
                        <div className="text-[11px] font-normal text-slate-500">
                          {booking.venue}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-slate-600">
                      {formatReadableDate(booking.bookingDate)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-slate-700">
                      {formatTime12h(booking.startTime)} –{' '}
                      {formatTime12h(booking.endTime)}
                    </td>
                    <td className="max-w-xs truncate px-5 py-3.5 text-slate-600">
                      {booking.topic || booking.purpose || '—'}
                      {booking.attendees?.length > 0 && (
                        <span className="block text-[11px] text-indigo-600">
                          {booking.attendees.length} team member(s) invited
                        </span>
                      )}
                      {booking.isRecurring && (
                        <span className="ml-1.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                          {booking.recurrenceFrequency} ({booking.recurrenceIndex}/{booking.recurrenceTotal})
                        </span>
                      )}
                      {(booking.rejectionReason || booking.cancellationReason) && (
                        <span className="block text-[11px] text-rose-600">
                          Reason: {booking.rejectionReason || booking.cancellationReason}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <PriorityBadge priority={booking.priority} />
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <StatusBadge status={booking.bookingStatus} />
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right">
                      {!['Cancelled', 'Rejected'].includes(booking.approvalStatus) ? (
                        <div className="inline-flex items-center gap-2">
                          {booking.approvalStatus === 'Approved' &&
                            booking.meetingRoomId && (
                              <button
                                type="button"
                                onClick={() =>
                                  navigate(`/meeting/${booking.meetingRoomId}`)
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-600 hover:text-white"
                              >
                                <Video className="h-3.5 w-3.5" />
                                Join Call
                              </button>
                            )}
                          {booking.approvalStatus === 'Approved' && (
                            <button
                              type="button"
                              onClick={() => setQrBooking(booking)}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-600 hover:text-white"
                            >
                              <QrCode className="h-3.5 w-3.5" />
                              QR Pass
                            </button>
                          )}
                          {booking.approvalStatus === 'Approved' &&
                            !booking.completedAt &&
                            booking.attendanceStatus !== 'No-Show' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await bookingService.completeBooking(booking.id);
                                    toast.success('Meeting marked as completed.');
                                    await fetchMyBookings();
                                  } catch (err) {
                                    toast.error(extractApiError(err).message);
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-600 hover:text-white"
                              >
                                <CheckSquare className="h-3.5 w-3.5" />
                                Complete
                              </button>
                            )}
                          {(isAdmin ||
                            isManager ||
                            booking.userId === user?.id ||
                            !booking.userId) && (
                            <>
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
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-600 hover:text-white"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Cancel
                              </button>
                            </>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">Closed</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <EditBookingModal
        isOpen={Boolean(editingBooking)}
        booking={editingBooking}
        rooms={rooms}
        onClose={() => setEditingBooking(null)}
        onSaved={fetchMyBookings}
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
        onCheckedIn={fetchMyBookings}
      />
    </div>
  );
}

