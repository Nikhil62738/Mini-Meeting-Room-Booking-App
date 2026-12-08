import { useState, useEffect, useMemo, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Calendar,
  Clock,
  User,
  Building2,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Users,
  ArrowRight,
  Video,
  Send,
} from 'lucide-react';
import TimeSlotTimeline from '../components/TimeSlotTimeline';
import { useRooms } from '../hooks/useRooms';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { useToast } from '../components/ToastProvider';
import { bookingService } from '../services/bookingService';
import { adminService } from '../services/adminService';
import { extractApiError } from '../services/api';
import {
  getTodayDateString,
  getTomorrowDateString,
  getCurrentTimeString,
  timeToMinutes,
  formatTime12h,
  formatDuration,
} from '../utils/dateUtils';

export default function BookRoomPage() {
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const { socket, joinRoomChannel } = useSocket();
  const toast = useToast();
  const today = getTodayDateString();
  const tomorrow = getTomorrowDateString();

  const initialRoom = searchParams.get('room') || '';

  const [formData, setFormData] = useState({
    roomName: initialRoom,
    bookingDate: today,
    startTime: '',
    endTime: '',
    userName: user?.name || '',
    purpose: '',
    priority: 'Normal',
    recurrenceFrequency: 'None',
    recurrenceCount: 3,
    isVideoMeeting: false,
    notifyTeam: false,
    attendeeIds: [],
  });

  const [teamMembers, setTeamMembers] = useState([]);
  const isTeamScheduler = ['Manager', 'Admin'].includes(user?.role);

  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [conflictDetails, setConflictDetails] = useState(null);
  const [recurringConflicts, setRecurringConflicts] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [lastCreatedBooking, setLastCreatedBooking] = useState(null);
  const [lastCreatedSeriesCount, setLastCreatedSeriesCount] = useState(1);

  // Day availability for the selected room & date
  const [roomDayBookings, setRoomDayBookings] = useState([]);
  const [loadingAvailability, setLoadingAvailability] = useState(false);

  const { rooms, loading: roomsLoading } = useRooms(formData.bookingDate || today);

  // Select the first available room automatically if none was preselected
  useEffect(() => {
    if (!formData.roomName && rooms.length > 0) {
      const firstAvailable =
        rooms.find((r) => r.availabilityStatus !== 'Maintenance') || rooms[0];
      setFormData((prev) => ({ ...prev, roomName: firstAvailable.name }));
    }
  }, [rooms, formData.roomName]);

  useEffect(() => {
    if (user?.name && !formData.userName) {
      setFormData((prev) => ({ ...prev, userName: user.name }));
    }
  }, [user, formData.userName]);

  useEffect(() => {
    if (!isTeamScheduler) return;
    adminService
      .getTeamMembers()
      .then((res) => setTeamMembers(res.data || []))
      .catch(() => setTeamMembers([]));
  }, [isTeamScheduler]);

  const fetchRoomAvailability = useCallback(async () => {
    if (!formData.roomName || !formData.bookingDate) {
      setRoomDayBookings([]);
      return;
    }

    setLoadingAvailability(true);
    try {
      const res = await bookingService.getBookings({
        room: formData.roomName,
        date: formData.bookingDate,
        availability: 'true',
      });
      const activeOnly = (res.data || []).filter(
        (b) => b.approvalStatus !== 'Cancelled' && b.approvalStatus !== 'Rejected'
      );
      setRoomDayBookings(activeOnly);
    } catch {
      setRoomDayBookings([]);
    } finally {
      setLoadingAvailability(false);
    }
  }, [formData.roomName, formData.bookingDate]);

  useEffect(() => {
    fetchRoomAvailability();
  }, [fetchRoomAvailability]);

  // Real-time Socket.IO room subscription & conflict detection
  useEffect(() => {
    if (!formData.roomName || !formData.bookingDate) return;
    joinRoomChannel(formData.roomName, formData.bookingDate);
  }, [formData.roomName, formData.bookingDate, joinRoomChannel]);

  useEffect(() => {
    if (!socket) return;

    const handleSlotBooked = (payload) => {
      if (
        payload.roomName === formData.roomName &&
        payload.bookingDate === formData.bookingDate
      ) {
        fetchRoomAvailability();
        const selStart = timeToMinutes(formData.startTime);
        const selEnd = timeToMinutes(formData.endTime);
        const incoming = payload.booking;
        if (
          incoming &&
          incoming.userId !== user?.id &&
          !Number.isNaN(selStart) &&
          !Number.isNaN(selEnd) &&
          selStart < incoming.endMinutes &&
          selEnd > incoming.startMinutes
        ) {
          toast.error(
            `Real-time conflict: ${incoming.userName} just booked ${formatTime12h(
              incoming.startTime
            )} – ${formatTime12h(incoming.endTime)}!`,
            'Slot Taken'
          );
        }
      }
    };

    const handleAvailabilityChange = (payload) => {
      if (
        payload.roomName === formData.roomName &&
        (payload.bookingDate === formData.bookingDate ||
          payload.previousDate === formData.bookingDate)
      ) {
        fetchRoomAvailability();
      }
    };

    const handleConflictBroadcast = (payload) => {
      if (
        payload.roomName === formData.roomName &&
        payload.bookingDate === formData.bookingDate &&
        payload.attemptedBy !== user?.name
      ) {
        toast.info(payload.message, 'Real-Time Conflict Notice');
      }
    };

    socket.on('room:slot-booked', handleSlotBooked);
    socket.on('room:slot-freed', handleAvailabilityChange);
    socket.on('room:availability', handleAvailabilityChange);
    socket.on('booking:conflict', handleConflictBroadcast);

    return () => {
      socket.off('room:slot-booked', handleSlotBooked);
      socket.off('room:slot-freed', handleAvailabilityChange);
      socket.off('room:availability', handleAvailabilityChange);
      socket.off('booking:conflict', handleConflictBroadcast);
    };
  }, [
    socket,
    formData.roomName,
    formData.bookingDate,
    formData.startTime,
    formData.endTime,
    user?.id,
    user?.name,
    fetchRoomAvailability,
    toast,
  ]);

  // Live overlap check for immediate user feedback before submit
  const liveOverlap = useMemo(() => {
    const startMins = timeToMinutes(formData.startTime);
    const endMins = timeToMinutes(formData.endTime);
    if (Number.isNaN(startMins) || Number.isNaN(endMins) || endMins <= startMins) {
      return null;
    }
    return (
      roomDayBookings.find(
        (b) => startMins < b.endMinutes && endMins > b.startMinutes
      ) || null
    );
  }, [formData.startTime, formData.endTime, roomDayBookings]);

  const handleFieldChange = (name, value) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
    setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    setServerError('');
    setConflictDetails(null);
    setRecurringConflicts([]);
  };

  const validateForm = () => {
    const errors = {};
    const nowTime = getCurrentTimeString();
    const nowMinutes = timeToMinutes(nowTime);

    if (!formData.roomName.trim()) {
      errors.roomName = 'Please select a meeting room.';
    }

    if (!formData.bookingDate) {
      errors.bookingDate = 'Please select a booking date.';
    } else if (formData.bookingDate < today) {
      errors.bookingDate = 'You cannot book a past date.';
    }

    if (!formData.startTime) {
      errors.startTime = 'Start time is required.';
    }

    if (!formData.endTime) {
      errors.endTime = 'End time is required.';
    }

    const startMins = timeToMinutes(formData.startTime);
    const endMins = timeToMinutes(formData.endTime);

    if (formData.startTime && formData.endTime && endMins <= startMins) {
      errors.endTime = 'End time must be later than start time.';
    }

    if (
      formData.bookingDate === today &&
      !Number.isNaN(startMins) &&
      startMins < nowMinutes
    ) {
      errors.startTime = 'Cannot select a start time in the past.';
    }

    const trimmedName = formData.userName.trim();
    if (!trimmedName) {
      errors.userName = 'Your name is required.';
    } else if (trimmedName.length < 2) {
      errors.userName = 'Name must be at least 2 characters.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    setConflictDetails(null);
    setRecurringConflicts([]);
    setLastCreatedBooking(null);

    if (!validateForm()) {
      toast.error('Please fix the highlighted validation errors.');
      return;
    }

    if (liveOverlap && formData.recurrenceFrequency === 'None') {
      setConflictDetails(liveOverlap);
      setServerError(
        `Time slot overlaps with an existing booking (${formatTime12h(
          liveOverlap.startTime
        )} – ${formatTime12h(liveOverlap.endTime)} by ${liveOverlap.userName}).`
      );
      toast.error('Selected time slot overlaps with an existing reservation.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        roomName: formData.roomName,
        bookingDate: formData.bookingDate,
        startTime: formData.startTime,
        endTime: formData.endTime,
        userName: formData.userName.trim(),
        purpose: formData.purpose.trim(),
        topic: formData.purpose.trim(),
        priority: formData.priority,
        isVideoMeeting: Boolean(formData.isVideoMeeting),
      };

      if (isTeamScheduler) {
        if (formData.notifyTeam) payload.notifyTeam = true;
        if (formData.attendeeIds.length > 0) {
          payload.attendeeIds = formData.attendeeIds;
        }
      }

      if (formData.recurrenceFrequency !== 'None') {
        payload.recurrence = {
          frequency: formData.recurrenceFrequency,
          occurrences: Number(formData.recurrenceCount),
        };
      }

      const response = await bookingService.createBooking(payload);

      toast.success(
        response.count > 1
          ? `Booked ${response.count} recurring occurrences in ${response.data.roomName}!`
          : response.data.approvalStatus === 'Pending'
          ? `Request submitted for ${response.data.roomName} (pending manager approval).`
          : `${response.data.roomName} booked for ${formatTime12h(
              response.data.startTime
            )} – ${formatTime12h(response.data.endTime)}.`
      );

      setLastCreatedBooking(response.data);
      setLastCreatedSeriesCount(response.count || 1);
      setFormData((prev) => ({
        ...prev,
        startTime: '',
        endTime: '',
        purpose: '',
        isVideoMeeting: false,
        notifyTeam: false,
        attendeeIds: [],
      }));

      await fetchRoomAvailability();
    } catch (err) {
      const parsed = extractApiError(err);
      setServerError(parsed.message);
      if (parsed.conflict) {
        setConflictDetails(parsed.conflict);
      }
      if (parsed.conflicts && parsed.conflicts.length > 0) {
        setRecurringConflicts(parsed.conflicts);
      }
      if (parsed.field) {
        setFieldErrors((prev) => ({ ...prev, [parsed.field]: parsed.message }));
      }
      toast.error(parsed.message);
      await fetchRoomAvailability();
    } finally {
      setSubmitting(false);
    }
  };

  const durationText = formatDuration(formData.startTime, formData.endTime);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Booking Form */}
      <div className="lg:col-span-7">
        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card"
        >
          <div className="border-b border-slate-100 pb-4">
            <h2 className="text-base font-semibold text-slate-900">
              Reservation Details
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              All fields are mandatory. Double-bookings are automatically blocked.
            </p>
          </div>

          {/* Success confirmation banner */}
          {lastCreatedBooking && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                <div>
                  <p className="font-semibold">
                    {lastCreatedSeriesCount > 1
                      ? `Recurring Series Confirmed (${lastCreatedSeriesCount} Meetings)!`
                      : lastCreatedBooking.approvalStatus === 'Pending'
                      ? 'Booking Request Submitted!'
                      : 'Booking Confirmed!'}
                  </p>
                  <p className="text-xs text-emerald-700">
                    {lastCreatedBooking.roomName} ·{' '}
                    {formatTime12h(lastCreatedBooking.startTime)} –{' '}
                    {formatTime12h(lastCreatedBooking.endTime)} on{' '}
                    {lastCreatedBooking.bookingDate}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {lastCreatedBooking.meetingRoomId &&
                  lastCreatedBooking.approvalStatus === 'Approved' && (
                    <Link
                      to={`/meeting/${lastCreatedBooking.meetingRoomId}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      <Video className="h-3.5 w-3.5" />
                      Join Video Call
                    </Link>
                  )}
                <Link
                  to="/bookings"
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  View Bookings
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          )}

          {/* Conflict / Server Error Alert */}
          {(serverError || liveOverlap) && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
            >
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <div>
                <p className="font-semibold">
                  {conflictDetails || liveOverlap
                    ? 'Time Slot Conflict Detected'
                    : 'Unable to Complete Booking'}
                </p>
                <p className="mt-0.5 text-xs text-rose-700">
                  {serverError ||
                    `The selected time overlaps with an existing reservation (${formatTime12h(
                      liveOverlap.startTime
                    )} – ${formatTime12h(liveOverlap.endTime)} by ${
                      liveOverlap.userName
                    }). Please choose an open slot.`}
                </p>
                {recurringConflicts.length > 0 && (
                  <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[11px] text-rose-800">
                    {recurringConflicts.map((c) => (
                      <li key={`${c.bookingDate}-${c.id}`}>
                        {c.bookingDate}: {formatTime12h(c.startTime)} –{' '}
                        {formatTime12h(c.endTime)} (booked by {c.userName})
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          <div className="mt-6 space-y-5">
            {/* Room Selection Cards */}
            <div>
              <label className="mb-2 flex items-center gap-1.5 text-sm font-medium text-slate-700">
                <Building2 className="h-4 w-4 text-indigo-600" />
                Select Meeting Room <span className="text-rose-500">*</span>
              </label>

              {roomsLoading ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="h-16 animate-pulse rounded-xl bg-slate-100"
                    />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {rooms.map((room) => {
                    const selected = formData.roomName === room.name;
                    const inMaintenance = room.availabilityStatus === 'Maintenance';
                    return (
                      <button
                        key={room.id}
                        type="button"
                        disabled={inMaintenance}
                        onClick={() => handleFieldChange('roomName', room.name)}
                        className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition-all ${
                          inMaintenance
                            ? 'cursor-not-allowed border-amber-200 bg-amber-50/40 opacity-65'
                            : selected
                            ? 'border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-600/20'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                        }`}
                      >
                        <div>
                          <p
                            className={`text-sm font-semibold ${
                              selected ? 'text-indigo-900' : 'text-slate-900'
                            }`}
                          >
                            {room.name}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {inMaintenance ? 'Under Maintenance' : `${room.floor} · ${room.location || ''}`}
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium ${
                            selected
                              ? 'bg-indigo-100 text-indigo-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          <Users className="h-3 w-3" />
                          {room.capacity}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {fieldErrors.roomName && (
                <p className="mt-1.5 text-xs font-medium text-rose-600">
                  {fieldErrors.roomName}
                </p>
              )}
            </div>

            {/* Date & Organizer */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="bookingDate"
                    className="flex items-center gap-1.5 text-sm font-medium text-slate-700"
                  >
                    <Calendar className="h-4 w-4 text-indigo-600" />
                    Booking Date <span className="text-rose-500">*</span>
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleFieldChange('bookingDate', today)}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                        formData.bookingDate === today
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFieldChange('bookingDate', tomorrow)}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                        formData.bookingDate === tomorrow
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      Tomorrow
                    </button>
                  </div>
                </div>
                <input
                  id="bookingDate"
                  name="bookingDate"
                  type="date"
                  min={today}
                  value={formData.bookingDate}
                  onChange={(e) =>
                    handleFieldChange('bookingDate', e.target.value)
                  }
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-all focus:ring-2 ${
                    fieldErrors.bookingDate
                      ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20'
                      : 'border-slate-200 focus:border-indigo-500 focus:ring-indigo-500/20'
                  }`}
                />
                {fieldErrors.bookingDate && (
                  <p className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.bookingDate}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="userName"
                  className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-700"
                >
                  <User className="h-4 w-4 text-indigo-600" />
                  User Name <span className="text-rose-500">*</span>
                </label>
                <input
                  id="userName"
                  name="userName"
                  type="text"
                  placeholder="e.g., Nikhil Chopade"
                  value={formData.userName}
                  onChange={(e) =>
                    handleFieldChange('userName', e.target.value)
                  }
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-all focus:ring-2 ${
                    fieldErrors.userName
                      ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20'
                      : 'border-slate-200 focus:border-indigo-500 focus:ring-indigo-500/20'
                  }`}
                />
                {fieldErrors.userName && (
                  <p className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.userName}
                  </p>
                )}
              </div>
            </div>

            {/* Start Time & End Time */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="startTime"
                  className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-700"
                >
                  <Clock className="h-4 w-4 text-indigo-600" />
                  Start Time <span className="text-rose-500">*</span>
                </label>
                <input
                  id="startTime"
                  name="startTime"
                  type="time"
                  value={formData.startTime}
                  onChange={(e) =>
                    handleFieldChange('startTime', e.target.value)
                  }
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-all focus:ring-2 ${
                    fieldErrors.startTime
                      ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20'
                      : 'border-slate-200 focus:border-indigo-500 focus:ring-indigo-500/20'
                  }`}
                />
                {fieldErrors.startTime && (
                  <p className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.startTime}
                  </p>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="endTime"
                    className="flex items-center gap-1.5 text-sm font-medium text-slate-700"
                  >
                    <Clock className="h-4 w-4 text-indigo-600" />
                    End Time <span className="text-rose-500">*</span>
                  </label>
                  {durationText && (
                    <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                      Duration: {durationText}
                    </span>
                  )}
                </div>
                <input
                  id="endTime"
                  name="endTime"
                  type="time"
                  min={formData.startTime || undefined}
                  value={formData.endTime}
                  onChange={(e) => handleFieldChange('endTime', e.target.value)}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-all focus:ring-2 ${
                    fieldErrors.endTime
                      ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20'
                      : 'border-slate-200 focus:border-indigo-500 focus:ring-indigo-500/20'
                  }`}
                />
                {fieldErrors.endTime && (
                  <p className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.endTime}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="priority"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Priority Level
                </label>
                <select
                  id="priority"
                  value={formData.priority}
                  onChange={(e) => handleFieldChange('priority', e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                >
                  <option value="Low">Low</option>
                  <option value="Normal">Normal</option>
                  <option value="High">High</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="purpose"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Meeting Topic / Purpose{' '}
                  <span className="text-xs font-normal text-slate-400">
                    {isTeamScheduler ? '(sent to invited employees)' : '(optional)'}
                  </span>
                </label>
                <input
                  id="purpose"
                  name="purpose"
                  type="text"
                  placeholder="e.g., Q4 Architecture Sync"
                  value={formData.purpose}
                  onChange={(e) => handleFieldChange('purpose', e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-all focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>

            {/* WebRTC Video Conference & Team Employee Notifications */}
            <div className="space-y-3 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <span className="flex items-center gap-2.5 text-sm font-semibold text-slate-800">
                  <Video className="h-4 w-4 text-indigo-600" />
                  <span>
                    Enable WebRTC Video Conference
                    <span className="block text-[11px] font-normal text-slate-500">
                      Creates a live peer-to-peer audio, video, screen-share &amp; chat room
                    </span>
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={formData.isVideoMeeting}
                  onChange={(e) =>
                    handleFieldChange('isVideoMeeting', e.target.checked)
                  }
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
              </label>

              {isTeamScheduler && (
                <div className="border-t border-indigo-100 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <Send className="h-3.5 w-3.5 text-indigo-600" />
                      Invite Team Employees (Date, Time, Venue &amp; Topic Alert)
                    </span>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-indigo-700">
                      <input
                        type="checkbox"
                        checked={formData.notifyTeam}
                        onChange={(e) =>
                          handleFieldChange('notifyTeam', e.target.checked)
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                      />
                      Notify All Team Employees
                    </label>
                  </div>

                  {!formData.notifyTeam && teamMembers.length > 0 && (
                    <div className="mt-2.5 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                      {teamMembers
                        .filter((m) => m.id !== user?.id)
                        .map((member) => {
                          const checked = formData.attendeeIds.includes(member.id);
                          return (
                            <button
                              key={member.id}
                              type="button"
                              onClick={() => {
                                const nextIds = checked
                                  ? formData.attendeeIds.filter((id) => id !== member.id)
                                  : [...formData.attendeeIds, member.id];
                                handleFieldChange('attendeeIds', nextIds);
                              }}
                              className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                checked
                                  ? 'border-indigo-600 bg-indigo-600 text-white'
                                  : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300'
                              }`}
                            >
                              {member.name} ({member.department || member.role})
                            </button>
                          );
                        })}
                    </div>
                  )}
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Selected employees receive in-app alerts, Brevo emails, and Brevo SMS (when a phone number is set).
                  </p>
                </div>
              )}
            </div>

            {/* Recurring Booking Options */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="recurrenceFrequency"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Repeat Meeting
                  </label>
                  <select
                    id="recurrenceFrequency"
                    value={formData.recurrenceFrequency}
                    onChange={(e) =>
                      handleFieldChange('recurrenceFrequency', e.target.value)
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500"
                  >
                    <option value="None">One-time Meeting</option>
                    <option value="Daily">Daily</option>
                    <option value="Weekly">Weekly</option>
                    <option value="Monthly">Monthly</option>
                  </select>
                </div>

                {formData.recurrenceFrequency !== 'None' && (
                  <div>
                    <label
                      htmlFor="recurrenceCount"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Number of Occurrences (2–30)
                    </label>
                    <input
                      id="recurrenceCount"
                      type="number"
                      min={2}
                      max={30}
                      value={formData.recurrenceCount}
                      onChange={(e) =>
                        handleFieldChange('recurrenceCount', e.target.value)
                      }
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500"
                    />
                  </div>
                )}
              </div>
              {formData.recurrenceFrequency !== 'None' && (
                <p className="mt-2 text-[11px] text-slate-500">
                  Every occurrence is validated atomically before confirming. If any
                  date conflicts, the entire series is blocked with conflict details.
                </p>
              )}
            </div>
          </div>

          <div className="mt-7 flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-5">
            <button
              type="button"
              onClick={() => {
                setFormData({
                  roomName: rooms[0]?.name || '',
                  bookingDate: today,
                  startTime: '',
                  endTime: '',
                  userName: user?.name || '',
                  purpose: '',
                  priority: 'Normal',
                  recurrenceFrequency: 'None',
                  recurrenceCount: 3,
                  isVideoMeeting: false,
                  notifyTeam: false,
                  attendeeIds: [],
                });
                setFieldErrors({});
                setServerError('');
                setConflictDetails(null);
                setRecurringConflicts([]);
              }}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50"
            >
              Reset Form
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {submitting ? 'Confirming Reservation...' : 'Confirm Booking'}
            </button>
          </div>
        </form>
      </div>

      {/* Right: Real-Time Availability Timeline */}
      <div className="lg:col-span-5">
        <TimeSlotTimeline
          roomName={formData.roomName}
          bookingDate={formData.bookingDate}
          existingBookings={roomDayBookings}
          selectedStartTime={formData.startTime}
          selectedEndTime={formData.endTime}
          loading={loadingAvailability}
          onSelectTomorrow={() => handleFieldChange('bookingDate', tomorrow)}
          onSelectSlot={(start, end) => {
            setFormData((prev) => ({
              ...prev,
              startTime: start,
              endTime: end,
            }));
            setFieldErrors((prev) => ({
              ...prev,
              startTime: '',
              endTime: '',
            }));
            setServerError('');
            setConflictDetails(null);
          }}
        />
      </div>
    </div>
  );
}

