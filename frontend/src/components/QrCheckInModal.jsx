import { useState, useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  QrCode,
  CheckCircle2,
  Copy,
  Loader2,
  X,
  ShieldCheck,
  CheckSquare,
} from 'lucide-react';
import { bookingService } from '../services/bookingService';
import { extractApiError } from '../services/api';
import { useToast } from './ToastProvider';

export default function QrCheckInModal({ isOpen = true, booking, onClose, onCheckedIn }) {
  const toast = useToast();
  const [qrData, setQrData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !booking) return;
    let active = true;
    setLoading(true);
    setError('');
    bookingService
      .getBookingQrToken(booking.id)
      .then((res) => {
        if (active) setQrData(res.data);
      })
      .catch((err) => {
        if (active) setError(extractApiError(err).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, booking]);

  if (!isOpen || !booking) return null;

  const handleCopy = async () => {
    if (!qrData?.qrToken) return;
    await navigator.clipboard.writeText(qrData.qrToken);
    toast.success('QR Check-In token copied to clipboard.');
  };

  const handleVerifyCheckIn = async () => {
    if (!qrData?.qrToken) return;
    setVerifying(true);
    try {
      const res = await bookingService.verifyBookingQr(qrData.qrToken);
      setQrData((prev) => ({
        ...prev,
        checkedInAt: res.data.checkedInAt || new Date().toISOString(),
        checkedInByName: res.data.checkedInByName,
        attendanceStatus: res.data.attendanceStatus,
      }));
      toast.success('QR check-in verified & attendance recorded!');
      if (onCheckedIn) onCheckedIn();
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setVerifying(false);
    }
  };

  const handleMarkCompleted = async () => {
    setCompleting(true);
    try {
      const res = await bookingService.completeBooking(booking.id);
      setQrData((prev) => ({
        ...prev,
        completedAt: res.data.completedAt,
        attendanceStatus: 'Completed',
      }));
      toast.success('Meeting marked as completed.');
      if (onCheckedIn) onCheckedIn();
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setCompleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Meeting QR Check-In Pass
              </h3>
              <p className="text-xs text-slate-500">
                Scan QR at the room entrance to record attendance
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4">
          {loading ? (
            <div className="flex items-center justify-center py-8 text-xs text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-600" />
              Generating unique QR code...
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              {error}
            </div>
          ) : qrData ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <div>
                  <p className="font-semibold text-slate-900">{qrData.roomName}</p>
                  <p className="mt-0.5 text-slate-500">
                    {qrData.bookingDate} · {qrData.startTime} – {qrData.endTime}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    qrData.attendanceStatus === 'Completed'
                      ? 'bg-indigo-100 text-indigo-700'
                      : qrData.attendanceStatus === 'Checked-In'
                      ? 'bg-emerald-100 text-emerald-700'
                      : qrData.attendanceStatus === 'No-Show'
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-amber-100 text-amber-700'
                  }`}
                >
                  {qrData.attendanceStatus || 'Pending'}
                </span>
              </div>

              {/* Scannable QR Code */}
              <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-4">
                <QRCodeSVG
                  value={qrData.qrToken}
                  size={176}
                  level="M"
                  includeMargin
                />
                <button
                  type="button"
                  onClick={handleCopy}
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                >
                  <Copy className="h-3 w-3" />
                  Copy Signed QR Token
                </button>
              </div>

              {qrData.checkedInAt ? (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>
                      Checked in at {new Date(qrData.checkedInAt).toLocaleString()}
                    </span>
                  </div>

                  {!booking.attendees?.some((a) => a.userId === booking.currentUserId) && !qrData.completedAt && (
                    <button
                      type="button"
                      disabled={completing}
                      onClick={handleMarkCompleted}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-600 hover:text-white disabled:opacity-60"
                    >
                      {completing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckSquare className="h-4 w-4" />
                      )}
                      {completing ? 'Recording Completion...' : 'Mark Meeting Completed'}
                    </button>
                  )}
                </div>
              ) : !booking.isInvitee && qrData.attendanceStatus === 'No-Show' ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
                  Marked as No-Show (check-in window elapsed).
                </div>
              ) : (
                <button
                  type="button"
                  disabled={verifying}
                  onClick={handleVerifyCheckIn}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {verifying ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-4 w-4" />
                  )}
                  {verifying ? 'Verifying Signature...' : 'Verify QR & Check In'}
                </button>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
