import { useState, useRef } from 'react';
import {
  QrCode,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Camera,
  CameraOff,
} from 'lucide-react';
import { bookingService } from '../services/bookingService';
import { extractApiError } from '../services/api';
import { useToast } from '../components/ToastProvider';
import { formatReadableDate, formatTime12h } from '../utils/dateUtils';

export default function QrCheckInPage() {
  const toast = useToast();
  const [tokenInput, setTokenInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifiedBooking, setVerifiedBooking] = useState(null);
  const [error, setError] = useState('');

  const [scanningCamera, setScanningCamera] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScanningCamera(false);
  };

  const verifyToken = async (rawToken) => {
    const cleaned = String(rawToken || '').trim();
    if (!cleaned) {
      setError('Please scan or paste a QR check-in token.');
      return;
    }

    setError('');
    setVerifiedBooking(null);
    setVerifying(true);
    try {
      const res = await bookingService.verifyBookingQr(cleaned);
      setVerifiedBooking(res.data);
      toast.success('QR Check-In verified successfully!');
      setTokenInput('');
    } catch (err) {
      const parsed = extractApiError(err);
      setError(parsed.message);
      toast.error(parsed.message);
    } finally {
      setVerifying(false);
    }
  };

  const startCameraScan = async () => {
    if (!('BarcodeDetector' in window)) {
      toast.info(
        'Camera BarcodeDetector is unavailable in this browser. Paste your QR token below.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setScanningCamera(true);
      setTimeout(async () => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
          const scanLoop = async () => {
            if (!streamRef.current || !videoRef.current) return;
            try {
              const codes = await detector.detect(videoRef.current);
              if (codes.length > 0) {
                const rawVal = codes[0].rawValue;
                stopCamera();
                setTokenInput(rawVal);
                verifyToken(rawVal);
                return;
              }
            } catch {
              // Continue scanning frames
            }
            requestAnimationFrame(scanLoop);
          };
          requestAnimationFrame(scanLoop);
        }
      }, 100);
    } catch {
      toast.error('Unable to access camera. You can paste the QR token manually.');
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Smart Meeting QR Check-In
              </h2>
              <p className="text-xs text-slate-500">
                Scan a meeting QR pass or verify a signed check-in token
              </p>
            </div>
          </div>

          {scanningCamera ? (
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
            >
              <CameraOff className="h-4 w-4" />
              Stop Camera
            </button>
          ) : (
            <button
              type="button"
              onClick={startCameraScan}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Camera className="h-4 w-4 text-indigo-600" />
              Scan with Camera
            </button>
          )}
        </div>

        {scanningCamera && (
          <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
            <video ref={videoRef} className="h-64 w-full object-cover" muted />
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {verifiedBooking && (
          <div className="mt-4 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>Check-In Recorded Successfully</span>
            </div>
            <p>
              <strong>{verifiedBooking.roomName}</strong> ·{' '}
              {formatReadableDate(verifiedBooking.bookingDate)} ·{' '}
              {formatTime12h(verifiedBooking.startTime)} –{' '}
              {formatTime12h(verifiedBooking.endTime)}
            </p>
            <p>
              Organizer: {verifiedBooking.userName} · Checked in at{' '}
              {new Date(verifiedBooking.checkedInAt).toLocaleString()}
            </p>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            verifyToken(tokenInput);
          }}
          className="mt-5 space-y-4"
        >
          <div>
            <label
              htmlFor="qr-token-input"
              className="mb-1.5 block text-xs font-medium text-slate-700"
            >
              QR Token Payload
            </label>
            <textarea
              id="qr-token-input"
              rows={3}
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Paste scanned QR token here (e.g., eyJiaWQiOi...)"
              className="w-full rounded-xl border border-slate-200 p-3 font-mono text-xs text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <button
            type="submit"
            disabled={verifying}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {verifying ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
            {verifying ? 'Validating Token...' : 'Verify QR Check-In'}
          </button>
        </form>
      </div>
    </div>
  );
}

