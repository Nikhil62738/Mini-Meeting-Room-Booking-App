import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin from '@fullcalendar/interaction';
import {
  Filter,
  X,
  Loader2,
  QrCode,
  Pencil,
  Trash2,
  CalendarPlus,
  Video,
} from 'lucide-react';
import StatusBadge, { PriorityBadge } from '../components/StatusBadge';
import EditBookingModal from '../components/EditBookingModal';
import ConfirmModal from '../components/ConfirmModal';
import QrCheckInModal from '../components/QrCheckInModal';
import { useBookings } from '../hooks/useBookings';
import { useRooms } from '../hooks/useRooms';
import { useAuth } from '../context/AuthContext';
import { bookingService } from '../services/bookingService';
import { extractApiError } from '../services/api';
import { useToast } from '../components/ToastProvider';
import {
  formatReadableDate,
  formatTime12h,
  getTodayDateString,
} from '../utils/dateUtils';

const STATUS_COLORS = {
  Approved: { bg: '#10b981', border: '#059669' },
  Pending: { bg: '#f59e0b', border: '#d97706' },
  Rejected: { bg: '#f43f5e', border: '#e11d48' },
  Cancelled: { bg: '#64748b', border: '#475569' },
  Completed: { bg: '#6366f1', border: '#4f46e5' },
};

function toLocalDateStr(dateObj) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(
    dateObj.getDate()
  )}`;
}

function toLocalTimeStr(dateObj) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}`;
}

export default function CalendarPage() {
  const navigate = useNavigate();
  const { user, isAdmin, isManager } = useAuth();
  const toast = useToast();
  const today = getTodayDateString();

  const [roomFilter, setRoomFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const { rooms } = useRooms();
  const { bookings, loading, refetch } = useBookings({
    room: roomFilter,
    status: statusFilter,
  });

  // Modals
  const [selectedBooking, setSelectedBooking] = useState(null);
  const [editingBooking, setEditingBooking] = useState(null);
  const [bookingToCancel, setBookingToCancel] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [qrBooking, setQrBooking] = useState(null);

  // Quick-Create modal from empty slot click
  const [quickSlot, setQuickSlot] = useState(null);
  const [quickCreating, setQuickCreating] = useState(false);

  const canModifyBooking = (booking) => {
    if (!user) return false;
    if (isAdmin || isManager) return true;
    return booking.userId === user.id;
  };

  const events = useMemo(() => {
    return bookings.map((b) => {
      const colors = STATUS_COLORS[b.bookingStatus] || STATUS_COLORS.Approved;
      const endTimeIso = b.endTime === '24:00' ? '23:59:59' : `${b.endTime}:00`;
      const canDrag =
        canModifyBooking(b) &&
        !['Cancelled', 'Rejected', 'Completed'].includes(b.bookingStatus);

      return {
        id: b.id,
        title: `${b.roomName} · ${b.userName}`,
        start: `${b.bookingDate}T${b.startTime}:00`,
        end: `${b.bookingDate}T${endTimeIso}`,
        backgroundColor: colors.bg,
        borderColor: colors.border,
        textColor: '#ffffff',
        editable: canDrag,
        extendedProps: { booking: b },
      };
    });
  }, [bookings, user, isAdmin, isManager]);

  const handleDateClick = (info) => {
    const clickedDate = info.dateStr.slice(0, 10);
    if (clickedDate < today) {
      toast.error('Cannot create bookings on past dates.');
      return;
    }

    let start = '09:00';
    let end = '10:00';
    if (info.dateStr.includes('T')) {
      start = toLocalTimeStr(info.date);
      const endDate = new Date(info.date.getTime() + 60 * 60 * 1000);
      end = toLocalTimeStr(endDate);
    }

    const defaultRoom =
      roomFilter ||
      rooms.find((r) => r.availabilityStatus === 'Available')?.name ||
      rooms[0]?.name ||
      '';

    setQuickSlot({
      roomName: defaultRoom,
      bookingDate: clickedDate,
      startTime: start,
      endTime: end,
      purpose: '',
      priority: 'Normal',
    });
  };

  const handleSelectRange = (info) => {
    const startDate = toLocalDateStr(info.start);
    if (startDate < today) {
      toast.error('Cannot select a past date.');
      return;
    }

    const start = info.allDay ? '09:00' : toLocalTimeStr(info.start);
    const end = info.allDay ? '10:00' : toLocalTimeStr(info.end);

    const defaultRoom =
      roomFilter ||
      rooms.find((r) => r.availabilityStatus === 'Available')?.name ||
      rooms[0]?.name ||
      '';

    setQuickSlot({
      roomName: defaultRoom,
      bookingDate: startDate,
      startTime: start,
      endTime: end === '00:00' ? '23:59' : end,
      purpose: '',
      priority: 'Normal',
    });
  };

  const handleEventDropOrResize = async (info) => {
    const booking = info.event.extendedProps?.booking;
    if (!booking) return;

    const newStart = info.event.start;
    const newEnd =
      info.event.end || new Date(newStart.getTime() + 60 * 60 * 1000);

    const bookingDate = toLocalDateStr(newStart);
    const startTime = toLocalTimeStr(newStart);
    const endTime = toLocalTimeStr(newEnd);

    try {
      await bookingService.updateBooking(booking.id, {
        bookingDate,
        startTime,
        endTime,
      });
      toast.success(
        `Rescheduled ${booking.roomName} to ${bookingDate} (${formatTime12h(
          startTime
        )} – ${formatTime12h(endTime)}).`
      );
      await refetch();
    } catch (err) {
      info.revert();
      const parsed = extractApiError(err);
      toast.error(parsed.message, 'Reschedule Rejected');
    }
  };

  const handleQuickCreateSubmit = async (e) => {
    e.preventDefault();
    if (!quickSlot) return;
    setQuickCreating(true);
    try {
      await bookingService.createBooking({
        ...quickSlot,
        userName: user?.name || '',
      });
      toast.success(
        `Booked ${quickSlot.roomName} on ${quickSlot.bookingDate} (${formatTime12h(
          quickSlot.startTime
        )} – ${formatTime12h(quickSlot.endTime)}).`
      );
      setQuickSlot(null);
      await refetch();
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setQuickCreating(false);
    }
  };

  const handleConfirmCancel = async (reason) => {
    if (!bookingToCancel) return;
    setCancelling(true);
    try {
      await bookingService.cancelBookingWithReason(bookingToCancel.id, reason);
      toast.success(`Cancelled booking for ${bookingToCancel.roomName}.`);
      setBookingToCancel(null);
      setSelectedBooking(null);
      await refetch();
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar: Filters & Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Filter className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <select
              value={roomFilter}
              onChange={(e) => setRoomFilter(e.target.value)}
              aria-label="Filter calendar by room"
              className="rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs font-medium text-slate-700"
            >
              <option value="">All Rooms</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.name}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter calendar by booking status"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
          >
            <option value="">All Statuses</option>
            <option value="Approved">Approved</option>
            <option value="Pending">Pending</option>
            <option value="Completed">Completed</option>
            <option value="Rejected">Rejected</option>
            <option value="Cancelled">Cancelled</option>
          </select>
        </div>

        {/* Status Color Legend */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600">
          {Object.entries(STATUS_COLORS).map(([label, c]) => (
            <span key={label} className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: c.bg }}
              />
              {label}
            </span>
          ))}
        </div>
      </div>

      {/* FullCalendar Container */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card sm:p-6">
        {loading && bookings.length === 0 ? (
          <div className="h-[520px] animate-pulse rounded-xl bg-slate-100" />
        ) : (
          <FullCalendar
            plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
            initialView="timeGridWeek"
            headerToolbar={{
              left: 'prev,next today',
              center: 'title',
              right: 'timeGridDay,timeGridWeek,dayGridMonth',
            }}
            events={events}
            selectable
            selectMirror
            editable
            nowIndicator
            slotMinTime="07:00:00"
            slotMaxTime="23:00:00"
            height="auto"
            dateClick={handleDateClick}
            select={handleSelectRange}
            eventClick={(info) =>
              setSelectedBooking(info.event.extendedProps?.booking || null)
            }
            eventDrop={handleEventDropOrResize}
            eventResize={handleEventDropOrResize}
          />
        )}
      </div>

      {/* Quick Create Booking Modal (on empty slot click) */}
      {quickSlot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleQuickCreateSubmit}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <CalendarPlus className="h-5 w-5 text-indigo-600" />
                <h3 className="text-base font-semibold text-slate-900">
                  Quick Book from Calendar
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setQuickSlot(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Room
                </label>
                <select
                  value={quickSlot.roomName}
                  onChange={(e) =>
                    setQuickSlot({ ...quickSlot, roomName: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  {rooms
                    .filter((r) => r.availabilityStatus !== 'Maintenance')
                    .map((r) => (
                      <option key={r.id} value={r.name}>
                        {r.name} ({r.capacity} seats)
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Date
                  </label>
                  <input
                    type="date"
                    min={today}
                    value={quickSlot.bookingDate}
                    onChange={(e) =>
                      setQuickSlot({ ...quickSlot, bookingDate: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Start
                  </label>
                  <input
                    type="time"
                    value={quickSlot.startTime}
                    onChange={(e) =>
                      setQuickSlot({ ...quickSlot, startTime: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    End
                  </label>
                  <input
                    type="time"
                    value={quickSlot.endTime}
                    onChange={(e) =>
                      setQuickSlot({ ...quickSlot, endTime: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Priority
                  </label>
                  <select
                    value={quickSlot.priority}
                    onChange={(e) =>
                      setQuickSlot({ ...quickSlot, priority: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  >
                    <option value="Low">Low</option>
                    <option value="Normal">Normal</option>
                    <option value="High">High</option>
                    <option value="Urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Purpose
                  </label>
                  <input
                    type="text"
                    value={quickSlot.purpose}
                    onChange={(e) =>
                      setQuickSlot({ ...quickSlot, purpose: e.target.value })
                    }
                    placeholder="Optional topic"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickSlot(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={quickCreating}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {quickCreating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Confirm Booking
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Existing Event Detail Modal */}
      {selectedBooking && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {selectedBooking.roomName}
                </h3>
                <p className="text-xs text-slate-500">
                  {formatReadableDate(selectedBooking.bookingDate)} ·{' '}
                  {formatTime12h(selectedBooking.startTime)} –{' '}
                  {formatTime12h(selectedBooking.endTime)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Status</span>
                <StatusBadge status={selectedBooking.bookingStatus} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Priority</span>
                <PriorityBadge priority={selectedBooking.priority} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Organizer</span>
                <span className="font-semibold text-slate-800">
                  {selectedBooking.userName} ({selectedBooking.department || 'General'})
                </span>
              </div>
              {(selectedBooking.topic || selectedBooking.purpose) && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-500">Topic</span>
                  <span className="text-right font-medium text-slate-800">
                    {selectedBooking.topic || selectedBooking.purpose}
                  </span>
                </div>
              )}
              {selectedBooking.venue && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-500">Venue</span>
                  <span className="text-right font-medium text-slate-800">
                    {selectedBooking.venue}
                  </span>
                </div>
              )}
              {selectedBooking.cancellationReason && (
                <div className="rounded-xl bg-slate-50 p-2.5 text-slate-600">
                  Cancellation reason: {selectedBooking.cancellationReason}
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
              {selectedBooking.approvalStatus === 'Approved' &&
                selectedBooking.meetingRoomId &&
                (canModifyBooking(selectedBooking) ||
                  selectedBooking.attendees?.some(
                    (a) => a.userId === user?.id
                  )) && (
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/meeting/${selectedBooking.meetingRoomId}`)
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-600 hover:text-white"
                  >
                    <Video className="h-3.5 w-3.5" />
                    Join Video Call
                  </button>
                )}
              {selectedBooking.approvalStatus === 'Approved' &&
                canModifyBooking(selectedBooking) && (
                  <button
                    type="button"
                    onClick={() => setQrBooking(selectedBooking)}
                    className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    QR Pass
                  </button>
                )}

              {canModifyBooking(selectedBooking) &&
                !['Cancelled', 'Rejected'].includes(
                  selectedBooking.approvalStatus
                ) && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingBooking(selectedBooking);
                        setSelectedBooking(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Reschedule
                    </button>
                    <button
                      type="button"
                      onClick={() => setBookingToCancel(selectedBooking)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-600 hover:text-white"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Cancel
                    </button>
                  </>
                )}
            </div>
          </div>
        </div>
      )}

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
