import { useCallback, useEffect, useState } from 'react';
import { MailOpen, RefreshCw, QrCode, Video } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import EmptyState from '../components/EmptyState';
import StatusBadge from '../components/StatusBadge';
import QrCheckInModal from '../components/QrCheckInModal';
import { bookingService } from '../services/bookingService';
import { extractApiError } from '../services/api';
import { useSocket } from '../context/SocketContext';
import { useToast } from '../components/ToastProvider';
import { formatReadableDate, formatTime12h } from '../utils/dateUtils';

export default function MyInvitationsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { socket } = useSocket();
  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [qrBooking, setQrBooking] = useState(null);
  const [respondingId, setRespondingId] = useState(null);

  const fetchInvitations = useCallback(async () => {
    setLoading(true);
    try {
      const result = await bookingService.getMyInvitations();
      setInvitations((result.data || []).map((booking) => ({ ...booking, currentUserId: result.currentUserId })));
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { fetchInvitations(); }, [fetchInvitations]);
  useEffect(() => {
    if (!socket) return undefined;
    const sync = () => fetchInvitations();
    ['booking:created', 'booking:updated', 'booking:cancelled', 'booking:reviewed'].forEach((event) => socket.on(event, sync));
    return () => ['booking:created', 'booking:updated', 'booking:cancelled', 'booking:reviewed'].forEach((event) => socket.off(event, sync));
  }, [socket, fetchInvitations]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Meeting Invitations ({invitations.length})</h2>
          <p className="text-xs text-slate-500">Meetings organized by others that you have been invited to attend.</p>
        </div>
        <button type="button" onClick={fetchInvitations} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>
      {loading ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">{[1, 2, 3].map((n) => <div key={n} className="h-16 animate-pulse rounded-xl bg-slate-100" />)}</div>
      ) : invitations.length === 0 ? (
        <EmptyState title="No meeting invitations yet" description="When someone invites you to a meeting, it will appear here." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {invitations.map((booking) => (
            <article key={booking.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="rounded-xl bg-indigo-50 p-2.5 text-indigo-600"><MailOpen className="h-5 w-5" /></span>
                  <div>
                    <h3 className="font-semibold text-slate-900">{booking.topic || booking.purpose || 'Meeting Invitation'}</h3>
                    <p className="mt-1 text-sm text-slate-600">{booking.roomName}{booking.venue && booking.venue !== booking.roomName ? ` · ${booking.venue}` : ''}</p>
                  </div>
                </div>
                <StatusBadge status={booking.bookingStatus} />
              </div>
              <div className="mt-4 space-y-1 text-sm text-slate-600">
                <p>{formatReadableDate(booking.bookingDate)}</p>
                <p>{formatTime12h(booking.startTime)} – {formatTime12h(booking.endTime)}</p>
                <p>Organized by {booking.userName}</p>
                <p>Attendance: {booking.attendees?.find((a) => a.userId === booking.currentUserId)?.attendanceStatus || 'Invited'}</p>
              </div>
              {booking.approvalStatus === 'Approved' && ['Invited', 'Accepted', 'Declined'].includes(booking.attendees?.find((a) => a.userId === booking.currentUserId)?.attendanceStatus || 'Invited') && (
                <div className="mt-3 flex gap-2">
                  {['Accepted', 'Declined'].map((status) => (
                    <button key={status} type="button" disabled={respondingId === booking.id} onClick={async () => {
                      setRespondingId(booking.id);
                      try { await bookingService.respondToInvitation(booking.id, status); await fetchInvitations(); }
                      catch (err) { toast.error(extractApiError(err).message); }
                      finally { setRespondingId(null); }
                    }} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${status === 'Accepted' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                      {status}
                    </button>
                  ))}
                </div>
              )}
              {booking.approvalStatus === 'Approved' && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {booking.meetingRoomId && <button type="button" onClick={() => navigate(`/meeting/${booking.meetingRoomId}`)} className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-700 hover:bg-blue-600 hover:text-white"><Video className="h-3.5 w-3.5" /> Join Meeting</button>}
                  <button type="button" onClick={() => setQrBooking({ ...booking, isInvitee: true })} className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-700 hover:bg-indigo-600 hover:text-white"><QrCode className="h-3.5 w-3.5" /> QR Pass</button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      {qrBooking && <QrCheckInModal booking={qrBooking} onClose={() => setQrBooking(null)} />}
    </div>
  );
}
