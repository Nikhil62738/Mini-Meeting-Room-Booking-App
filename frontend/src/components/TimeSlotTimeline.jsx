import { Clock, Lock, CheckCircle2, CalendarArrowUp } from 'lucide-react';
import {
  formatTime12h,
  generateDaySlots,
  getCurrentTimeString,
  getTodayDateString,
  minutesToTime,
  timeToMinutes,
} from '../utils/dateUtils';

export default function TimeSlotTimeline({
  roomName,
  bookingDate,
  existingBookings = [],
  selectedStartTime,
  selectedEndTime,
  onSelectSlot,
  onSelectTomorrow,
  loading = false,
}) {
  // Cover 08:00 AM through 11:30 PM so evening reservations are selectable
  const slots = generateDaySlots(8, 24);
  const today = getTodayDateString();
  const nowMinutes = timeToMinutes(getCurrentTimeString());
  const isToday = bookingDate === today;
  const isPastDate = bookingDate && bookingDate < today;

  const selStart = timeToMinutes(selectedStartTime);
  const selEnd = timeToMinutes(selectedEndTime);

  const openSlotsCount = slots.filter((slot) => {
    const isPast = isPastDate || (isToday && slot.startMinutes < nowMinutes);
    const conflicting = existingBookings.some(
      (b) => slot.startMinutes < b.endMinutes && slot.endMinutes > b.startMinutes
    );
    return !isPast && !conflicting;
  }).length;

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Live Slot Availability
          </h3>
          <p className="text-xs text-slate-500">
            {roomName
              ? `${roomName} · Click an available slot to prefill times`
              : 'Select a room and date to inspect live availability'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs border border-emerald-300 bg-emerald-50" />
            Available
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs border border-rose-300 bg-rose-100" />
            Booked
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs border border-indigo-500 bg-indigo-600" />
            Selected
          </span>
        </div>
      </div>

      {/* Helpful prompt when today's slots are mostly or completely past */}
      {isToday && openSlotsCount <= 4 && onSelectTomorrow && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-900">
          <span>
            {openSlotsCount === 0
              ? 'All quick slots for today have passed.'
              : `Only ${openSlotsCount} late-evening slot(s) left today.`}
          </span>
          <button
            type="button"
            onClick={onSelectTomorrow}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
          >
            <CalendarArrowUp className="h-3.5 w-3.5" />
            Switch to Tomorrow
          </button>
        </div>
      )}

      {/* Existing Reservations List for selected Room + Date */}
      {roomName && bookingDate && (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Reserved Blocks ({existingBookings.length})
          </p>
          {loading ? (
            <div className="mt-2 space-y-2">
              <div className="h-9 animate-pulse rounded-xl bg-slate-100" />
              <div className="h-9 animate-pulse rounded-xl bg-slate-100" />
            </div>
          ) : existingBookings.length === 0 ? (
            <div className="mt-2 flex items-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3.5 py-2.5 text-xs font-medium text-emerald-700">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>All upcoming time slots are currently open for this date.</span>
            </div>
          ) : (
            <div className="mt-2 space-y-1.5">
              {existingBookings.map((booking) => (
                <div
                  key={booking.id}
                  className="flex items-center justify-between rounded-xl border border-rose-200/80 bg-rose-50/70 px-3 py-2 text-xs"
                >
                  <span className="inline-flex items-center gap-1.5 font-semibold text-rose-800">
                    <Lock className="h-3.5 w-3.5 text-rose-500" />
                    {formatTime12h(booking.startTime)} –{' '}
                    {formatTime12h(booking.endTime)}
                  </span>
                  <span className="text-rose-700">Booked by {booking.userName}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Interactive 30-min Slot Grid (08:00 AM - 11:30 PM) */}
      <div className="mt-5">
        <p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
          <Clock className="h-3.5 w-3.5" />
          Quick Slot Picker (08:00 AM – 11:30 PM)
        </p>

        <div className="grid max-h-[420px] grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
          {slots.map((slot) => {
            const conflicting = existingBookings.find(
              (b) =>
                slot.startMinutes < b.endMinutes &&
                slot.endMinutes > b.startMinutes
            );
            const isPast =
              isPastDate || (isToday && slot.startMinutes < nowMinutes);
            const isSelected =
              !Number.isNaN(selStart) &&
              !Number.isNaN(selEnd) &&
              selEnd > selStart &&
              slot.startMinutes < selEnd &&
              slot.endMinutes > selStart;

            const disabled = Boolean(conflicting || isPast || !roomName || !bookingDate);

            let styleClass =
              'border-emerald-200 bg-emerald-50/50 text-emerald-800 hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-700';

            if (conflicting) {
              styleClass =
                'cursor-not-allowed border-rose-200 bg-rose-50 text-rose-600 opacity-85';
            } else if (isPast) {
              styleClass =
                'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 line-through';
            } else if (isSelected) {
              styleClass =
                'border-indigo-600 bg-indigo-600 text-white shadow-xs';
            }

            return (
              <button
                key={slot.startTime}
                type="button"
                disabled={disabled}
                onClick={() => {
                  const defaultEnd = Math.min(slot.startMinutes + 60, 23 * 60 + 59);
                  const nextBooked = existingBookings.find(
                    (b) =>
                      slot.startMinutes < b.endMinutes &&
                      defaultEnd > b.startMinutes
                  );
                  const endTime = nextBooked
                    ? slot.endTime
                    : defaultEnd === 23 * 60 + 59
                    ? '24:00'
                    : minutesToTime(defaultEnd);
                  onSelectSlot(slot.startTime, endTime);
                }}
                title={
                  conflicting
                    ? `Unavailable: Booked by ${conflicting.userName}`
                    : isPast
                    ? 'Past time slot'
                    : `Select ${formatTime12h(slot.startTime)}`
                }
                className={`flex flex-col items-start rounded-xl border px-3 py-2 text-left text-xs transition-all ${styleClass}`}
              >
                <span className="font-semibold">
                  {formatTime12h(slot.startTime)}
                </span>
                <span className="mt-0.5 text-[10px] opacity-80">
                  {conflicting
                    ? 'Booked'
                    : isPast
                    ? 'Past'
                    : isSelected
                    ? 'Selected'
                    : 'Available'}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
