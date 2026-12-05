import { useState, useEffect, useCallback } from 'react';
import {
  CheckCircle2,
  XCircle,
  RefreshCw,
  X,
  ClipboardCheck,
  QrCode,
  CheckSquare,
} from 'lucide-react';
import StatusBadge, { PriorityBadge } from '../components/StatusBadge';
import EmptyState from '../components/EmptyState';
import { bookingService } from '../services/bookingService';
import { useSocket } from '../context/SocketContext';
import { extractApiError } from '../services/api';
import { useToast } from '../components/ToastProvider';
import { formatReadableDate, formatTime12h } from '../utils/dateUtils';

export default function ApprovalsPage() {
  const toast = useToast();
  const { socket } = useSocket();
  const [activeTab, setActiveTab] = useState('approvals');

  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [scope, setScope] = useState('all');

  // Attendance tab state
  const [attendanceRows, setAttendanceRows] = useState([]);
  const [attendanceSummary, setAttendanceSummary] = useState({
    total: 0,
    checkedIn: 0,
    completed: 0,
    noShow: 0,
    pending: 0,
  });
  const [attendanceFilter, setAttendanceFilter] = useState('');
  const [attendanceLoading, setAttendanceLoading] = useState(false);

  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [actionId, setActionId] = useState(null);

  const fetchTeamBookings = useCallback(async () => {
    setLoading(true);
    try {
      const params = { scope };
      if (statusFilter) params.approvalStatus = statusFilter;
      const res = await bookingService.getTeamBookings(params);
      setBookings(res.data || []);
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [scope, statusFilter, toast]);

  const fetchAttendance = useCallback(async () => {
    setAttendanceLoading(true);
    try {
      const params = { scope };
      if (attendanceFilter) params.attendanceStatus = attendanceFilter;
      const res = await bookingService.getAttendanceReport(params);
      setAttendanceRows(res.data || []);
      if (res.summary) setAttendanceSummary(res.summary);
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setAttendanceLoading(false);
    }
  }, [scope, attendanceFilter, toast]);

  useEffect(() => {
    fetchTeamBookings();
    fetchAttendance();
  }, [fetchTeamBookings, fetchAttendance]);

  useEffect(() => {
    if (!socket) return;
    const sync = () => {
      fetchTeamBookings();
      fetchAttendance();
    };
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
  }, [socket, fetchTeamBookings, fetchAttendance]);

  const handleApprove = async (booking) => {
    setActionId(booking.id);
    try {
      await bookingService.approveBooking(booking.id);
      toast.success(`Approved ${booking.roomName} booking for ${booking.userName}.`);
      await Promise.all([fetchTeamBookings(), fetchAttendance()]);
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setActionId(null);
    }
  };

  const handleRejectSubmit = async (e) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setActionId(rejectTarget.id);
    try {
      await bookingService.rejectBooking(
        rejectTarget.id,
        rejectReason.trim() || 'Declined by manager'
      );
      toast.info(`Rejected booking for ${rejectTarget.userName}.`);
      setRejectTarget(null);
      setRejectReason('');
      await Promise.all([fetchTeamBookings(), fetchAttendance()]);
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setActionId(null);
    }
  };

  const handleMarkComplete = async (booking) => {
    setActionId(booking.id);
    try {
      await bookingService.completeBooking(booking.id);
      toast.success(`Marked ${booking.roomName} meeting as completed.`);
      await fetchAttendance();
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setActionId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-card">
          <button
            type="button"
            onClick={() => setActiveTab('approvals')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
              activeTab === 'approvals'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <ClipboardCheck className="h-4 w-4" />
            Approval Requests
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('attendance')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
              activeTab === 'attendance'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <QrCode className="h-4 w-4" />
            Meeting Attendance ({attendanceSummary.checkedIn + attendanceSummary.completed}/{attendanceSummary.total})
          </button>
        </div>

        <select
          value={scope}
          onChange={(e) => setScope(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
        >
          <option value="all">All Departments</option>
          <option value="team">My Department Only</option>
        </select>
      </div>

      {activeTab === 'approvals' ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
            <div className="flex flex-wrap items-center gap-2">
              {['', 'Pending', 'Approved', 'Rejected'].map((status) => (
                <button
                  key={status || 'all'}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                    statusFilter === status
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {status || 'All Requests'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={fetchTeamBookings}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>

          {loading ? (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-14 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : bookings.length === 0 ? (
            <EmptyState
              title="No booking requests found"
              description="There are no team reservations matching the selected approval filter."
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200/80 text-left text-sm">
                  <thead className="bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-3.5">Organizer</th>
                      <th className="px-5 py-3.5">Room</th>
                      <th className="px-5 py-3.5">Date &amp; Time</th>
                      <th className="px-5 py-3.5">Approval Status</th>
                      <th className="px-5 py-3.5 text-right">Review Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {bookings.map((booking) => (
                      <tr key={booking.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-slate-900">
                            {booking.userName}
                          </p>
                          <p className="text-xs text-slate-500">
                            {booking.department || 'General'}
                            {booking.purpose ? ` · ${booking.purpose}` : ''}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 font-medium text-slate-800">
                          <p>{booking.roomName}</p>
                          <PriorityBadge priority={booking.priority} />
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-slate-600">
                          <p>{formatReadableDate(booking.bookingDate)}</p>
                          <p className="text-xs text-slate-500">
                            {formatTime12h(booking.startTime)} –{' '}
                            {formatTime12h(booking.endTime)}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5">
                          <StatusBadge status={booking.approvalStatus || 'Approved'} />
                          {booking.reviewedByName && (
                            <p className="mt-1 text-[11px] text-slate-400">
                              By {booking.reviewedByName}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-2">
                            {booking.approvalStatus !== 'Approved' && (
                              <button
                                type="button"
                                disabled={actionId === booking.id}
                                onClick={() => handleApprove(booking)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Approve
                              </button>
                            )}
                            {booking.approvalStatus !== 'Rejected' && (
                              <button
                                type="button"
                                disabled={actionId === booking.id}
                                onClick={() => {
                                  setRejectTarget(booking);
                                  setRejectReason('');
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-600 hover:text-white disabled:opacity-50"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Reject
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : (
        /* Manager Attendance View */
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
              <p className="text-xs font-medium text-slate-500">Checked-In</p>
              <p className="mt-1 text-2xl font-bold text-emerald-600">
                {attendanceSummary.checkedIn}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
              <p className="text-xs font-medium text-slate-500">Completed</p>
              <p className="mt-1 text-2xl font-bold text-indigo-600">
                {attendanceSummary.completed}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
              <p className="text-xs font-medium text-slate-500">Pending Check-In</p>
              <p className="mt-1 text-2xl font-bold text-amber-600">
                {attendanceSummary.pending}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
              <p className="text-xs font-medium text-slate-500">No-Show</p>
              <p className="mt-1 text-2xl font-bold text-rose-600">
                {attendanceSummary.noShow}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
            <div className="flex flex-wrap gap-2">
              {['', 'Pending', 'Checked-In', 'Completed', 'No-Show'].map((st) => (
                <button
                  key={st || 'all'}
                  type="button"
                  onClick={() => setAttendanceFilter(st)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                    attendanceFilter === st
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st || 'All Attendance'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={fetchAttendance}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>

          {attendanceLoading ? (
            <div className="h-48 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          ) : attendanceRows.length === 0 ? (
            <EmptyState
              title="No attendance records found"
              description="Approved meetings and their QR check-in timestamps appear here."
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200/80 text-left text-sm">
                  <thead className="bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-3.5">Room &amp; Schedule</th>
                      <th className="px-5 py-3.5">Organizer</th>
                      <th className="px-5 py-3.5">Attendance</th>
                      <th className="px-5 py-3.5">Check-In Timestamp</th>
                      <th className="px-5 py-3.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {attendanceRows.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-slate-900">{b.roomName}</p>
                          <p className="text-xs text-slate-500">
                            {formatReadableDate(b.bookingDate)} ·{' '}
                            {formatTime12h(b.startTime)} – {formatTime12h(b.endTime)}
                          </p>
                        </td>
                        <td className="px-5 py-3.5 text-xs text-slate-700">
                          <p className="font-semibold text-slate-900">{b.userName}</p>
                          <p>{b.department || 'General'}</p>
                        </td>
                        <td className="px-5 py-3.5">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
                              b.attendanceStatus === 'Completed'
                                ? 'bg-indigo-50 text-indigo-700'
                                : b.attendanceStatus === 'Checked-In'
                                ? 'bg-emerald-50 text-emerald-700'
                                : b.attendanceStatus === 'No-Show'
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {b.attendanceStatus || 'Pending'}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-xs text-slate-600">
                          {b.checkedInAt ? (
                            <>
                              <p>{new Date(b.checkedInAt).toLocaleString()}</p>
                              {b.checkedInByName && (
                                <p className="text-[11px] text-slate-400">
                                  By {b.checkedInByName}
                                </p>
                              )}
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          {!b.completedAt && b.attendanceStatus !== 'No-Show' ? (
                            <button
                              type="button"
                              disabled={actionId === b.id}
                              onClick={() => handleMarkComplete(b)}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-600 hover:text-white"
                            >
                              <CheckSquare className="h-3.5 w-3.5" />
                              Complete
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">
                              {b.completedAt
                                ? `Completed ${new Date(b.completedAt).toLocaleTimeString()}`
                                : 'Closed'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleRejectSubmit}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Reject Booking Request
              </h3>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Declining {rejectTarget.roomName} on {rejectTarget.bookingDate} frees
              the slot for other teams.
            </p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Provide a reason (e.g., Reserved for client executive briefing)"
              className="mt-4 w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
              >
                Confirm Rejection
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
