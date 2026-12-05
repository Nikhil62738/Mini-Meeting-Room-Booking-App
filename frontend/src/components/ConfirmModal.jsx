import { useState, useEffect } from 'react';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import { formatReadableDate, formatTime12h } from '../utils/dateUtils';

const QUICK_REASONS = [
  'Meeting rescheduled',
  'No longer needed',
  'Moved to virtual call',
];

export default function ConfirmModal({
  isOpen,
  booking,
  onConfirm,
  onCancel,
  loading = false,
}) {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (isOpen) {
      setReason('');
    }
  }, [isOpen, booking?.id]);

  if (!isOpen || !booking) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3
                id="cancel-modal-title"
                className="text-base font-semibold text-slate-900"
              >
                Cancel Booking?
              </h3>
              <p className="text-xs text-slate-500">
                The time slot will immediately become available for others.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2 rounded-xl border border-slate-100 bg-slate-50 p-4 text-sm">
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Room</span>
            <span className="font-medium text-slate-900">{booking.roomName}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Date</span>
            <span className="font-medium text-slate-900">
              {formatReadableDate(booking.bookingDate)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Time Slot</span>
            <span className="font-medium text-slate-900">
              {formatTime12h(booking.startTime)} – {formatTime12h(booking.endTime)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Booked By</span>
            <span className="font-medium text-slate-900">{booking.userName}</span>
          </div>
        </div>

        <div className="mt-4">
          <label className="mb-1.5 block text-xs font-medium text-slate-700">
            Cancellation Reason
          </label>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {QUICK_REASONS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setReason(preset)}
                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                  reason === preset
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Optional: explain why this meeting is being cancelled..."
            className="w-full rounded-xl border border-slate-200 p-2.5 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div className="mt-5 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            Keep Booking
          </button>
          <button
            type="button"
            onClick={() => onConfirm(reason.trim() || 'Cancelled by user')}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-rose-700 disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {loading ? 'Cancelling...' : 'Yes, Cancel Booking'}
          </button>
        </div>
      </div>
    </div>
  );
}
