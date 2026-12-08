const crypto = require('crypto');
const Booking = require('../models/Booking');
const BookingHistory = require('../models/BookingHistory');
const User = require('../models/User');
const {
  withRoomDateLock,
  withMultiRoomDateLocks,
} = require('../utils/bookingLock');
const {
  validateAndNormalizeBookingInput,
  validateObjectId,
} = require('../utils/bookingValidation');
const {
  normalizeDate,
  formatTime12h,
  getCurrentDateTimeInZone,
} = require('../utils/timeUtils');
const {
  createNotification,
  notifyApprovers,
} = require('../utils/notificationHelper');
const {
  emitBookingCreated,
  emitBookingUpdated,
  emitBookingCancelled,
  emitBookingReviewed,
  emitBookingConflict,
} = require('../utils/socket');
const {
  sendBookingConfirmationEmail,
  sendBookingApprovedEmail,
  sendBookingRejectedEmail,
  sendBookingCancelledEmail,
  sendBookingRescheduledEmail,
  sendTeamMeetingInviteEmail,
} = require('../utils/emailService');
const { sendMeetingInviteSms } = require('../utils/smsService');
const { dispatchMessage } = require('../utils/messageDispatcher');
const {
  signBookingQrToken,
  generateBookingQrDataUrl,
  verifyBookingQrToken,
} = require('../utils/qrToken');

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function isManagerOutsideDepartment(user, booking) {
  return user?.role === 'Manager' &&
    (!user.department || user.department !== booking.department);
}

function isWithinCheckInWindow(booking) {
  const current = getCurrentDateTimeInZone();
  const [year, month, day] = booking.bookingDate.split('-').map(Number);
  const [nowYear, nowMonth, nowDay] = current.date.split('-').map(Number);
  const bookingDay = Date.UTC(year, month - 1, day) / 86400000;
  const currentDay = Date.UTC(nowYear, nowMonth - 1, nowDay) / 86400000;
  const minutesFromStart = (currentDay - bookingDay) * 1440 + current.minutes - booking.startMinutes;
  return minutesFromStart >= -15 && minutesFromStart <= 15;
}

async function resolveOwnerEmail(booking, fallbackUser = null) {
  if (booking?.userId) {
    const owner = await User.findById(booking.userId).select('email').lean();
    if (owner?.email) return owner.email;
  }
  return fallbackUser?.email || null;
}

async function executePaginatedQuery(Model, filter, sortObj, reqQuery) {
  const hasPagination =
    reqQuery.page !== undefined || reqQuery.limit !== undefined;
  const page = Math.max(1, Number(reqQuery.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(reqQuery.limit) || 20));

  const query = Model.find(filter).sort(sortObj);
  if (hasPagination) {
    query.skip((page - 1) * limit).limit(limit);
  }

  const [docs, total] = await Promise.all([
    query,
    Model.countDocuments(filter),
  ]);

  return {
    docs,
    total,
    page,
    limit: hasPagination ? limit : total,
    totalPages: hasPagination ? Math.max(1, Math.ceil(total / limit)) : 1,
  };
}

async function recordBookingHistory({
  booking,
  action,
  user = null,
  reason = '',
  previousState = null,
  newState = null,
}) {
  try {
    await BookingHistory.create({
      bookingId: booking._id,
      roomName: booking.roomName,
      bookingDate: booking.bookingDate,
      startTime: booking.startTime,
      endTime: booking.endTime,
      action,
      actorId: user ? user._id : null,
      actorName: user ? user.name : booking.userName || 'System',
      actorRole: user ? user.role : 'Legacy/API',
      bookingOwnerId: booking.userId || null,
      bookingOwnerName: booking.userName,
      reason,
      previousState,
      newState,
    });
  } catch (err) {
    console.error('[BookingHistory Error]', err.message);
  }
}

function applyStatusFilter(filter, statusParam) {
  const current = getCurrentDateTimeInZone();
  if (statusParam === 'Pending') {
    filter.approvalStatus = 'Pending';
  } else if (statusParam === 'Rejected') {
    filter.approvalStatus = 'Rejected';
  } else if (statusParam === 'Cancelled') {
    filter.approvalStatus = 'Cancelled';
  } else if (statusParam === 'Completed') {
    filter.approvalStatus = 'Approved';
    filter.$or = [
      { bookingDate: { $lt: current.date } },
      { bookingDate: current.date, endMinutes: { $lte: current.minutes } },
    ];
  } else if (statusParam === 'Approved') {
    filter.approvalStatus = 'Approved';
    filter.$or = [
      { bookingDate: { $gt: current.date } },
      { bookingDate: current.date, endMinutes: { $gt: current.minutes } },
    ];
  }
}

/**
 * POST /api/bookings
 * Creates a single booking or an atomic all-or-nothing recurring series
 * with concurrency-safe overlap protection and Socket.IO broadcasts.
 */
async function createBooking(req, res, next) {
  try {
    const validation = await validateAndNormalizeBookingInput(req.body, req.user);
    if (!validation.valid) {
      return res.status(validation.statusCode).json({
        success: false,
        message: validation.message,
        field: validation.field,
      });
    }

    const {
      roomId,
      roomName,
      occurrenceDates,
      isRecurring,
      recurrenceFrequency,
      startTime,
      endTime,
      startMinutes,
      endMinutes,
      userName,
      purpose,
      topic,
      venue,
      isVideoMeeting,
      priority,
      approvalStatus,
    } = validation.data;

    // Resolve invited team attendees when Manager or Admin schedules a team meeting
    let resolvedAttendees = [];
    if (req.user && ['Manager', 'Admin'].includes(req.user.role)) {
      const requestedIds = Array.isArray(req.body.attendeeIds)
        ? req.body.attendeeIds.filter((id) => validateObjectId(id))
        : [];
      const attendeeMap = new Map();

      if (requestedIds.length > 0) {
        const attendeeFilter = {
          _id: { $in: requestedIds },
          isActive: true,
        };
        if (req.user.role === 'Manager') {
          attendeeFilter.department = req.user.department || '__NO_MANAGER_DEPARTMENT__';
        }
        const selectedUsers = await User.find(attendeeFilter).select('name email phone');
        selectedUsers.forEach((u) => {
          attendeeMap.set(u._id.toString(), {
            userId: u._id,
            name: u.name,
            email: u.email,
            phone: u.phone || '',
          });
        });
      }

      if (req.body.notifyTeam === true) {
        const deptFilter = req.user.role === 'Manager'
          ? { department: req.user.department || '__NO_MANAGER_DEPARTMENT__' }
          : {};
        let teamEmployees = await User.find({
          role: 'Employee',
          isActive: true,
          ...deptFilter,
        }).select('name email phone');


        teamEmployees.forEach((u) => {
          if (u._id.toString() !== req.user._id.toString()) {
            attendeeMap.set(u._id.toString(), {
              userId: u._id,
              name: u.name,
              email: u.email,
              phone: u.phone || '',
            });
          }
        });
      }

      resolvedAttendees = Array.from(attendeeMap.values());
    }

    const recurrenceGroupId = isRecurring ? crypto.randomUUID() : null;

    // Acquire locks across every occurrence date in deterministic order
    const result = await withMultiRoomDateLocks(
      roomId.toString(),
      occurrenceDates,
      async () => {
        // Check ALL occurrences for conflicts BEFORE inserting any document
        const conflictingBookings = await Booking.find({
          roomId,
          bookingDate: { $in: occurrenceDates },
          approvalStatus: { $in: ['Approved', 'Pending'] },
          startMinutes: { $lt: endMinutes },
          endMinutes: { $gt: startMinutes },
        })
          .sort({ bookingDate: 1, startMinutes: 1 })
          .lean();

        if (conflictingBookings.length > 0) {
          return {
            conflicts: conflictingBookings,
          };
        }

        const docsToInsert = occurrenceDates.map((occDate, idx) => ({
          roomId,
          roomName,
          bookingDate: occDate,
          startTime,
          endTime,
          startMinutes,
          endMinutes,
          userName,
          userId: req.user ? req.user._id : null,
          department: req.user ? req.user.department : 'General',
          purpose,
          topic: topic || purpose,
          venue,
          attendees: resolvedAttendees,
          isVideoMeeting: Boolean(isVideoMeeting),
          meetingRoomId: `meet-${crypto.randomBytes(5).toString('hex')}`,
          priority,
          isRecurring,
          recurrenceFrequency,
          recurrenceGroupId,
          recurrenceIndex: idx + 1,
          recurrenceTotal: occurrenceDates.length,
          status: approvalStatus,
          approvalStatus,
          qrNonce: crypto.randomBytes(12).toString('hex'),
        }));

        const createdDocs = await Booking.insertMany(docsToInsert);

        return {
          bookings: createdDocs,
        };
      }
    );

    if (result.conflicts && result.conflicts.length > 0) {
      const first = result.conflicts[0];
      emitBookingConflict({
        roomName,
        bookingDate: first.bookingDate,
        startTime,
        endTime,
        attemptedBy: userName,
        reason: `Overlaps with ${first.startTime}–${first.endTime} (${first.userName})`,
      });

      const conflictSummaries = result.conflicts.map((c) => ({
        id: c._id.toString(),
        roomName: c.roomName,
        bookingDate: c.bookingDate,
        startTime: c.startTime,
        endTime: c.endTime,
        userName: c.userName,
        approvalStatus: c.approvalStatus,
      }));

      const message = isRecurring
        ? `Recurring series blocked: ${conflictSummaries.length} of ${occurrenceDates.length} occurrence(s) conflict with existing bookings (first conflict on ${first.bookingDate} ${formatTime12h(
            first.startTime
          )} – ${formatTime12h(first.endTime)}). No bookings were created.`
        : `This room is already booked for the selected time slot (${formatTime12h(
            first.startTime
          )} – ${formatTime12h(first.endTime)}).`;

      return res.status(409).json({
        success: false,
        message,
        conflict: conflictSummaries[0],
        conflicts: conflictSummaries,
      });
    }

    const createdBookings = result.bookings;
    const primaryBooking = createdBookings[0].toJSON();
    const seriesJson = createdBookings.map((b) => b.toJSON());

    // Record history & emit Socket.IO availability events for every created occurrence
    await Promise.all(
      createdBookings.map((doc) =>
        recordBookingHistory({
          booking: doc,
          action: 'CREATED',
          user: req.user,
          reason: isRecurring
            ? `Recurring (${recurrenceFrequency}) occurrence ${doc.recurrenceIndex}/${doc.recurrenceTotal}`
            : '',
          newState: {
            roomName: doc.roomName,
            bookingDate: doc.bookingDate,
            startTime: doc.startTime,
            endTime: doc.endTime,
            priority: doc.priority,
            approvalStatus: doc.approvalStatus,
          },
        })
      )
    );

    for (const bookingJson of seriesJson) {
      emitBookingCreated({
        booking: bookingJson,
        seriesCount: seriesJson.length,
      });
    }

    // Create persistent notifications for authenticated bookings
    if (req.user) {
      const slotLabel = isRecurring
        ? `${createdBookings.length} ${recurrenceFrequency.toLowerCase()} occurrences starting ${primaryBooking.bookingDate} (${formatTime12h(
            startTime
          )} – ${formatTime12h(endTime)})`
        : `${formatTime12h(startTime)} – ${formatTime12h(endTime)} on ${primaryBooking.bookingDate}`;

      if (approvalStatus === 'Pending') {
        await Promise.all([
          createNotification({
            userId: req.user._id,
            type: 'BOOKING_CREATED',
            title: isRecurring
              ? 'Recurring Booking Request Submitted'
              : 'Booking Request Submitted',
            message: `Your request for ${roomName} (${slotLabel}) is awaiting manager approval.`,
            bookingId: primaryBooking._id,
          }),
          notifyApprovers({
            department: req.user.department,
            title: 'New Booking Approval Request',
            message: `${req.user.name} requested ${roomName} (${slotLabel}) [${priority} priority].`,
            bookingId: primaryBooking._id,
          }),
        ]);
      } else {
        await createNotification({
          userId: req.user._id,
          type: 'BOOKING_CREATED',
          title: isRecurring ? 'Recurring Series Confirmed' : 'Booking Confirmed',
          message: `${roomName} has been reserved for ${slotLabel}.`,
          bookingId: primaryBooking._id,
        });
      }

      await dispatchMessage('Booking confirmation email', () =>
        sendBookingConfirmationEmail(
          req.user.email,
          primaryBooking,
          seriesJson.length
        )
      );

      // Dispatch team invitations (In-app + Brevo Email + Brevo SMS) to Employees scheduled by Manager/Admin
      if (
        ['Manager', 'Admin'].includes(req.user.role) &&
        resolvedAttendees.length > 0 &&
        approvalStatus === 'Approved'
      ) {
        const inviteTopic = topic || purpose || 'Team Meeting';
        const inviteTimeRange = `${formatTime12h(startTime)} – ${formatTime12h(endTime)}`;
        await Promise.all(
          resolvedAttendees.map(async (att) => {
            if (!att.userId || att.userId.toString() === req.user._id.toString()) {
              return;
            }
            await createNotification({
              userId: att.userId,
              type: 'MEETING_INVITATION',
              title: `Meeting Scheduled: ${inviteTopic}`,
              message: `${req.user.name} scheduled a meeting on ${primaryBooking.bookingDate} (${inviteTimeRange}) | Venue: ${venue} | Topic: ${inviteTopic}`,
              bookingId: primaryBooking._id,
            });
            if (att.email) {
              const inviteBooking = {
                ...primaryBooking,
                attendeeId: att.userId,
                qrNonce: primaryBooking.qrNonce,
              };
              const attendeeQrToken = signBookingQrToken(inviteBooking);
              const attendeeQrImage = await generateBookingQrDataUrl(attendeeQrToken);
              await dispatchMessage('Meeting invitation email', () =>
                sendTeamMeetingInviteEmail(
                  att.email,
                  primaryBooking,
                  req.user.name,
                  attendeeQrImage,
                  attendeeQrToken
                )
              );
            }
            if (att.phone) {
              await dispatchMessage('Meeting invitation SMS', () =>
                sendMeetingInviteSms(att.phone, primaryBooking, req.user.name)
              );
            }
          })
        );
      }
    }

    return res.status(201).json({
      success: true,
      message: isRecurring
        ? `Created ${seriesJson.length} recurring bookings successfully`
        : approvalStatus === 'Pending'
        ? 'Booking request submitted for manager approval'
        : 'Booking created successfully',
      data: primaryBooking,
      series: isRecurring ? seriesJson : undefined,
      count: seriesJson.length,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/bookings
 * Supports ?date, ?room, ?user, ?approvalStatus, ?status, ?priority, ?department, ?mine=true
 */
async function getAllBookings(req, res, next) {
  try {
    if (req.query.availability === 'true') {
      const availabilityFilter = { approvalStatus: { $in: ['Approved', 'Pending'] } };
      if (req.query.date) {
        const date = normalizeDate(String(req.query.date));
        if (!date) return res.status(400).json({ success: false, message: 'Invalid date filter. Use YYYY-MM-DD format.' });
        availabilityFilter.bookingDate = date;
      }
      if (req.query.room && String(req.query.room).trim()) {
        availabilityFilter.roomName = { $regex: `^${escapeRegex(String(req.query.room).trim())}$`, $options: 'i' };
      }
      const slots = await Booking.find(availabilityFilter)
        .select('roomName bookingDate startTime endTime startMinutes endMinutes approvalStatus')
        .sort({ bookingDate: 1, startMinutes: 1 }).lean();
      return res.status(200).json({ success: true, count: slots.length, data: slots });
    }
    if (req.user.role !== 'Admin') {
      return res.status(403).json({ success: false, message: 'Only administrators can list organization bookings.' });
    }
    const filter = {};

    if (req.query.date) {
      const normalizedDate = normalizeDate(String(req.query.date));
      if (!normalizedDate) {
        return res.status(400).json({
          success: false,
          message: 'Invalid date filter. Use YYYY-MM-DD format.',
        });
      }
      filter.bookingDate = normalizedDate;
    }

    if (req.query.room && String(req.query.room).trim()) {
      const roomQuery = String(req.query.room).trim();
      filter.roomName = { $regex: `^${escapeRegex(roomQuery)}$`, $options: 'i' };
    }

    if (req.query.user && String(req.query.user).trim()) {
      const userQuery = String(req.query.user).trim();
      filter.userName = { $regex: escapeRegex(userQuery), $options: 'i' };
    }

    if (
      req.query.approvalStatus &&
      ['Approved', 'Pending', 'Rejected', 'Cancelled'].includes(
        req.query.approvalStatus
      )
    ) {
      filter.approvalStatus = req.query.approvalStatus;
    }

    if (req.query.status) {
      applyStatusFilter(filter, String(req.query.status));
    }

    if (
      req.query.priority &&
      ['Low', 'Normal', 'High', 'Urgent'].includes(req.query.priority)
    ) {
      filter.priority = req.query.priority;
    }

    if (req.query.department && String(req.query.department).trim()) {
      filter.department = {
        $regex: `^${escapeRegex(String(req.query.department).trim())}$`,
        $options: 'i',
      };
    }

    const { docs: bookings, total, page, limit, totalPages } =
      await executePaginatedQuery(
        Booking,
        filter,
        { bookingDate: 1, startMinutes: 1 },
        req.query
      );

    return res.status(200).json({
      success: true,
      message: 'Bookings fetched successfully',
      count: bookings.length,
      total,
      page,
      limit,
      totalPages,
      data: bookings.map((b) => b.toJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/bookings/my (Authenticated)
 */
async function getMyBookings(req, res, next) {
  try {
    const { docs: bookings, total, page, limit, totalPages } =
      await executePaginatedQuery(
        Booking,
        {
          userId: req.user._id,
        },
        { bookingDate: 1, startMinutes: 1 },
        req.query
      );

    return res.status(200).json({
      success: true,
      message: 'Personal bookings fetched successfully',
      count: bookings.length,
      total,
      page,
      limit,
      totalPages,
      data: bookings.map((b) => b.toJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

/** GET /api/bookings/invitations (Authenticated): meetings where current user is invited. */
async function getMyInvitations(req, res, next) {
  try {
    const attendeeMatch = { 'attendees.userId': req.user._id };
    const { docs, total, page, limit, totalPages } = await executePaginatedQuery(
      Booking,
      attendeeMatch,
      { bookingDate: 1, startMinutes: 1 },
      req.query
    );
    return res.status(200).json({
      success: true,
      message: 'Invitations fetched successfully',
      count: docs.length,
      total,
      page,
      limit,
      totalPages,
      currentUserId: req.user._id.toString(),
      data: docs.map((booking) => booking.toJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

async function updateInvitationStatus(req, res, next) {
  try {
    const { id } = req.params;
    const { status } = req.body;
    if (!validateObjectId(id) || !['Accepted', 'Declined'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Valid booking ID and Accepted or Declined status are required.' });
    }
    const booking = await Booking.findOneAndUpdate(
      { _id: id, 'attendees.userId': req.user._id },
      { $set: { 'attendees.$.attendanceStatus': status } },
      { new: true }
    );
    if (!booking) return res.status(404).json({ success: false, message: 'Invitation not found.' });
    const io = require('../utils/socket').getIO();
    if (io) io.to('workspace:admins').emit('invitation:responded', { bookingId: id, attendeeId: req.user._id.toString(), status });
    const organizer = booking.userId ? await User.findById(booking.userId).select('_id').lean() : null;
    if (organizer) await createNotification({
      userId: organizer._id,
      type: 'MEETING_INVITATION_RESPONSE',
      title: `Meeting invitation ${status.toLowerCase()}`,
      message: `${req.user.name} ${status.toLowerCase()} the invitation for ${booking.topic || booking.roomName}.`,
      bookingId: booking._id,
    });
    if (io) io.to(`user:${organizer._id.toString()}`).emit('booking:updated', { booking: booking.toJSON() });
    return res.status(200).json({ success: true, data: booking.toJSON() });
  } catch (err) { return next(err); }
}

/**
 * GET /api/bookings/team (Manager / Admin only)
 */
async function getTeamBookings(req, res, next) {
  try {
    const filter = {};
    if (
      req.query.approvalStatus &&
      ['Approved', 'Pending', 'Rejected', 'Cancelled'].includes(
        req.query.approvalStatus
      )
    ) {
      filter.approvalStatus = req.query.approvalStatus;
    }

    const { docs: bookings, total, page, limit, totalPages } =
      await executePaginatedQuery(
        Booking,
        filter,
        { bookingDate: 1, startMinutes: 1 },
        req.query
      );

    return res.status(200).json({
      success: true,
      message: 'Team bookings fetched successfully',
      count: bookings.length,
      total,
      page,
      limit,
      totalPages,
      data: bookings.map((b) => b.toJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/bookings/history (Authenticated)
 * Returns chronological booking audit trail.
 */
async function getBookingHistory(req, res, next) {
  try {
    const filter = {};
    if (req.user.role !== 'Admin') {
      filter.bookingOwnerId = req.user._id;
    }

    if (req.query.room && String(req.query.room).trim()) {
      filter.roomName = {
        $regex: `^${escapeRegex(String(req.query.room).trim())}$`,
        $options: 'i',
      };
    }

    if (req.query.action && String(req.query.action).trim()) {
      filter.action = String(req.query.action).trim().toUpperCase();
    }

    if (req.query.date) {
      const normalized = normalizeDate(String(req.query.date));
      if (normalized) filter.bookingDate = normalized;
    }

    const { docs: history, total, page, limit, totalPages } =
      await executePaginatedQuery(
        BookingHistory,
        filter,
        { createdAt: -1 },
        { page: req.query.page || 1, limit: req.query.limit || 25 }
      );

    return res.status(200).json({
      success: true,
      message: 'Booking history fetched successfully',
      count: history.length,
      total,
      page,
      limit,
      totalPages,
      data: history.map((h) => h.toJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/bookings/:id/history (Authenticated)
 */
async function getSingleBookingHistory(req, res, next) {
  try {
    const { id } = req.params;
    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid booking ID format.',
      });
    }

    const booking = await Booking.findById(id);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }
    const isOwner = booking.userId?.toString() === req.user._id.toString();
    const isPrivileged = req.user.role === 'Admin';
    if (!isOwner && !isPrivileged) {
      return res.status(403).json({ success: false, message: 'You are not authorized to view this booking history.' });
    }

    const entries = await BookingHistory.find({ bookingId: id }).sort({
      createdAt: -1,
    });

    return res.status(200).json({
      success: true,
      message: 'Booking audit history fetched successfully',
      data: entries.map((e) => e.toJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/bookings/:id
 */
async function getBookingById(req, res, next) {
  try {
    const { id } = req.params;

    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid booking ID format.',
      });
    }

    const booking = await Booking.findById(id);
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found.',
      });
    }

    const isOwner = Boolean(
      booking.userId && req.user?._id &&
      booking.userId.toString() === req.user._id.toString()
    );
    const isAttendee = booking.attendees?.some((a) => a.userId?.toString() === req.user._id.toString());
    const isPrivileged = req.user.role === 'Admin';
    if (!isOwner && !isAttendee && !isPrivileged) {
      return res.status(req.user ? 403 : 401).json({
        success: false,
        message: 'You are not authorized to view this booking.',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Booking fetched successfully',
      data: booking.toJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/bookings/:id (Edit & reschedule booking with overlap protection)
 */
async function updateBooking(req, res, next) {
  try {
    const { id } = req.params;
    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid booking ID format.',
      });
    }

    const existing = await Booking.findById(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found.',
      });
    }

    if (['Cancelled', 'Rejected'].includes(existing.approvalStatus)) {
      return res.status(400).json({
        success: false,
        message: `Cannot edit a booking that has already been ${existing.approvalStatus.toLowerCase()}.`,
      });
    }

    const isOwner =
      existing.userId && existing.userId.toString() === req.user._id.toString();
    const isPrivileged = req.user.role === 'Admin';

    if (!isOwner && !isPrivileged) {
      return res.status(403).json({ success: false, message: 'Only the booking owner or an administrator can modify this booking.' });
    }

    if (!isOwner && !isPrivileged) {
      return res.status(403).json({
        success: false,
        message: 'You can only edit your own bookings.',
      });
    }

    const previousSnapshot = {
      roomName: existing.roomName,
      bookingDate: existing.bookingDate,
      startTime: existing.startTime,
      endTime: existing.endTime,
      priority: existing.priority,
      purpose: existing.purpose,
      approvalStatus: existing.approvalStatus,
    };

    const mergedPayload = {
      roomName: req.body.roomName ?? existing.roomName,
      bookingDate: req.body.bookingDate ?? existing.bookingDate,
      startTime: req.body.startTime ?? existing.startTime,
      endTime: req.body.endTime ?? existing.endTime,
      userName: req.body.userName ?? existing.userName,
      purpose: req.body.purpose ?? existing.purpose,
      priority: req.body.priority ?? existing.priority,
      recurrenceFrequency: 'None',
    };

    const validation = await validateAndNormalizeBookingInput(
      mergedPayload,
      req.user,
      id
    );
    if (!validation.valid) {
      return res.status(validation.statusCode).json({
        success: false,
        message: validation.message,
        field: validation.field,
      });
    }

    const {
      roomId,
      roomName,
      bookingDate,
      startTime,
      endTime,
      startMinutes,
      endMinutes,
      userName,
      purpose,
      priority,
      approvalStatus: validatedApprovalStatus,
    } = validation.data;

    const result = await withRoomDateLock(roomId.toString(), bookingDate, async () => {
      const conflictingBooking = await Booking.findOne({
        _id: { $ne: existing._id },
        roomId,
        bookingDate,
        approvalStatus: { $in: ['Approved', 'Pending'] },
        startMinutes: { $lt: endMinutes },
        endMinutes: { $gt: startMinutes },
      }).lean();

      if (conflictingBooking) {
        return { conflict: conflictingBooking };
      }

      existing.roomId = roomId;
      existing.roomName = roomName;
      existing.bookingDate = bookingDate;
      existing.startTime = startTime;
      existing.endTime = endTime;
      existing.startMinutes = startMinutes;
      existing.endMinutes = endMinutes;
      existing.userName = userName;
      existing.purpose = purpose;
      existing.priority = priority;
      const needsApprovalRecheck =
        req.user.role === 'Employee' &&
        existing.approvalStatus === 'Approved' &&
        (previousSnapshot.bookingDate !== bookingDate ||
          previousSnapshot.startTime !== startTime ||
          previousSnapshot.endTime !== endTime ||
          previousSnapshot.roomName !== roomName ||
          previousSnapshot.priority !== priority);
      if (needsApprovalRecheck) {
        existing.approvalStatus = validatedApprovalStatus;
        existing.status = validatedApprovalStatus;
        existing.reviewedBy = null;
        existing.reviewedByName = '';
      }
      if (
        previousSnapshot.bookingDate !== bookingDate ||
        previousSnapshot.startTime !== startTime ||
        previousSnapshot.roomName !== roomName
      ) {
        existing.reminder30Sent = false;
        existing.reminder15Sent = false;
        existing.qrNonce = crypto.randomBytes(12).toString('hex');
      }

      await existing.save();
      return { booking: existing.toJSON() };
    });

    if (result.conflict) {
      const c = result.conflict;
      emitBookingConflict({
        roomName,
        bookingDate,
        startTime,
        endTime,
        attemptedBy: userName,
        reason: `Reschedule conflicts with ${c.startTime}–${c.endTime}`,
      });
      return res.status(409).json({
        success: false,
        message: `This room is already booked for the selected time slot (${formatTime12h(
          c.startTime
        )} – ${formatTime12h(c.endTime)}).`,
        conflict: {
          id: c._id.toString(),
          roomName: c.roomName,
          bookingDate: c.bookingDate,
          startTime: c.startTime,
          endTime: c.endTime,
          userName: c.userName,
        },
      });
    }

    const wasRescheduled =
      previousSnapshot.roomName !== roomName ||
      previousSnapshot.bookingDate !== bookingDate ||
      previousSnapshot.startTime !== startTime ||
      previousSnapshot.endTime !== endTime;

    await recordBookingHistory({
      booking: existing,
      action: wasRescheduled ? 'RESCHEDULED' : 'UPDATED',
      user: req.user,
      previousState: previousSnapshot,
      newState: {
        roomName,
        bookingDate,
        startTime,
        endTime,
        priority,
        purpose,
      },
    });

    emitBookingUpdated({
      booking: result.booking,
      previousRoomName: previousSnapshot.roomName,
      previousDate: previousSnapshot.bookingDate,
    });

    if (existing.userId) {
      await createNotification({
        userId: existing.userId,
        type: 'BOOKING_UPDATED',
        title: wasRescheduled ? 'Booking Rescheduled' : 'Booking Updated',
        message: `Your booking for ${roomName} on ${bookingDate} (${formatTime12h(
          startTime
        )} – ${formatTime12h(endTime)}) was updated.`,
        bookingId: existing._id,
      });
    }

    const ownerEmail = await resolveOwnerEmail(existing, req.user);
    if (ownerEmail) {
      await dispatchMessage('Booking rescheduled email', () =>
        sendBookingRescheduledEmail(ownerEmail, result.booking)
      );
    }

    return res.status(200).json({
      success: true,
      message: 'Booking updated successfully',
      data: result.booking,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/bookings/:id/approve (Manager / Admin only)
 */
async function approveBooking(req, res, next) {
  try {
    const { id } = req.params;
    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid booking ID format.',
      });
    }

    const booking = await Booking.findById(id);
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found.',
      });
    }

    if (booking.approvalStatus !== 'Pending') {
      return res.status(400).json({ success: false, message: 'Only Pending bookings can be approved.' });
    }
    if (isManagerOutsideDepartment(req.user, booking)) {
      return res.status(403).json({ success: false, message: 'Managers can only approve bookings in their department.' });
    }
    if (booking.userId?.toString() === req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'You cannot approve your own booking.' });
    }

    const result = await withRoomDateLock(
      (booking.roomId || booking.roomName).toString(),
      booking.bookingDate,
      async () => {
        const conflict = await Booking.findOne({
          _id: { $ne: booking._id },
          roomId: booking.roomId,
          bookingDate: booking.bookingDate,
          approvalStatus: { $in: ['Approved', 'Pending'] },
          startMinutes: { $lt: booking.endMinutes },
          endMinutes: { $gt: booking.startMinutes },
        }).lean();

        if (conflict) {
          return { conflict };
        }

        booking.approvalStatus = 'Approved';
        booking.status = 'Approved';
        booking.reviewedBy = req.user._id;
        booking.reviewedByName = req.user.name;
        booking.rejectionReason = '';
        await booking.save();

        return { booking: booking.toJSON() };
      }
    );

    if (result.conflict) {
      return res.status(409).json({
        success: false,
        message:
          'Cannot approve because another active booking now overlaps this time slot.',
      });
    }

    await recordBookingHistory({
      booking,
      action: 'APPROVED',
      user: req.user,
      newState: { approvalStatus: 'Approved' },
    });

    emitBookingReviewed({ booking: result.booking, status: 'Approved' });

    if (booking.userId) {
      await createNotification({
        userId: booking.userId,
        type: 'BOOKING_APPROVED',
        title: 'Booking Approved',
        message: `Your booking for ${booking.roomName} on ${booking.bookingDate} (${formatTime12h(
          booking.startTime
        )} – ${formatTime12h(booking.endTime)}) was approved by ${req.user.name}.`,
        bookingId: booking._id,
      });
    }

    const ownerEmail = await resolveOwnerEmail(booking);
    if (ownerEmail) {
      await dispatchMessage('Booking approved email', () =>
        sendBookingApprovedEmail(ownerEmail, result.booking, req.user.name)
      );
    }

    return res.status(200).json({
      success: true,
      message: 'Booking approved successfully',
      data: result.booking,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/bookings/:id/reject (Manager / Admin only)
 */
async function rejectBooking(req, res, next) {
  try {
    const { id } = req.params;
    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid booking ID format.',
      });
    }

    const booking = await Booking.findById(id);
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found.',
      });
    }

    if (booking.approvalStatus !== 'Pending') {
      return res.status(400).json({ success: false, message: 'Only Pending bookings can be rejected.' });
    }
    if (isManagerOutsideDepartment(req.user, booking)) {
      return res.status(403).json({ success: false, message: 'Managers can only reject bookings in their department.' });
    }
    if (booking.userId?.toString() === req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'You cannot reject your own booking.' });
    }

    const reason = req.body.reason
      ? String(req.body.reason).trim()
      : 'Declined by manager';
    booking.approvalStatus = 'Rejected';
    booking.status = 'Rejected';
    booking.reviewedBy = req.user._id;
    booking.reviewedByName = req.user.name;
    booking.rejectionReason = reason;
    await booking.save();

    const bookingJson = booking.toJSON();

    await recordBookingHistory({
      booking,
      action: 'REJECTED',
      user: req.user,
      reason,
      newState: { approvalStatus: 'Rejected' },
    });

    emitBookingReviewed({ booking: bookingJson, status: 'Rejected' });

    if (booking.userId) {
      await createNotification({
        userId: booking.userId,
        type: 'BOOKING_REJECTED',
        title: 'Booking Rejected',
        message: `Your booking for ${booking.roomName} on ${booking.bookingDate} was rejected by ${req.user.name}. Reason: ${reason}`,
        bookingId: booking._id,
      });
    }

    const ownerEmail = await resolveOwnerEmail(booking);
    if (ownerEmail) {
      await dispatchMessage('Booking rejected email', () =>
        sendBookingRejectedEmail(ownerEmail, bookingJson, req.user.name, reason)
      );
    }

    return res.status(200).json({
      success: true,
      message: 'Booking rejected successfully',
      data: bookingJson,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Shared cancellation ownership check & soft-cancel helper.
 */
function checkCancellationPermission(existing, user) {
  if (!user) return false;
  if (user.role === 'Admin') return true;
  const isOwner =
    existing.userId && existing.userId.toString() === user._id.toString();
  return Boolean(isOwner);
}

/**
 * PATCH /api/bookings/:id/cancel (Authenticated cancellation with reason)
 * Marks the booking as Cancelled (freeing the room slot while keeping history).
 */
async function cancelBookingWithReason(req, res, next) {
  try {
    const { id } = req.params;
    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid booking ID format.',
      });
    }

    const existing = await Booking.findById(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found.',
      });
    }

    if (!checkCancellationPermission(existing, req.user)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Employees can only cancel their own bookings.',
      });
    }

    if (existing.approvalStatus === 'Cancelled') {
      return res.status(400).json({
        success: false,
        message: 'This booking has already been cancelled.',
      });
    }

    const reason = req.body.reason
      ? String(req.body.reason).trim()
      : 'Cancelled by user';

    existing.approvalStatus = 'Cancelled';
    existing.status = 'Cancelled';
    existing.cancellationReason = reason;
    existing.cancelledBy = req.user ? req.user._id : null;
    existing.cancelledByName = req.user ? req.user.name : existing.userName;
    existing.cancelledAt = new Date();
    await existing.save();

    const bookingJson = existing.toJSON();

    await recordBookingHistory({
      booking: existing,
      action: 'CANCELLED',
      user: req.user,
      reason,
      newState: { approvalStatus: 'Cancelled' },
    });

    emitBookingCancelled({ booking: bookingJson, reason });

    if (existing.userId) {
      await createNotification({
        userId: existing.userId,
        type: 'BOOKING_CANCELLED',
        title: 'Booking Cancelled',
        message: `Reservation for ${existing.roomName} on ${existing.bookingDate} (${formatTime12h(
          existing.startTime
        )} – ${formatTime12h(existing.endTime)}) was cancelled. Reason: ${reason}`,
        bookingId: existing._id,
      });
    }

    const ownerEmail = await resolveOwnerEmail(existing, req.user);
    if (ownerEmail) {
      await dispatchMessage('Booking cancelled email', () =>
        sendBookingCancelledEmail(ownerEmail, bookingJson, reason)
      );
    }

    return res.status(200).json({
      success: true,
      message: 'Booking cancelled successfully',
      data: bookingJson,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/bookings/:id
 * Backward-compatible cancellation:
 * - If ?soft=true or req.body.reason is supplied -> marks status Cancelled with reason.
 * - Otherwise marks the booking Cancelled and logs history.
 */
async function cancelBooking(req, res, next) {
  if (req.query.soft === 'true' || (req.body && req.body.reason)) {
    return cancelBookingWithReason(req, res, next);
  }

  try {
    const { id } = req.params;

    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid booking ID format.',
      });
    }

    const existing = await Booking.findById(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found. It may have already been cancelled.',
      });
    }

    if (!checkCancellationPermission(existing, req.user)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Employees can only cancel their own bookings.',
      });
    }

    existing.approvalStatus = 'Cancelled';
    existing.status = 'Cancelled';
    existing.cancellationReason = 'Cancelled via API';
    existing.cancelledBy = req.user._id;
    existing.cancelledByName = req.user.name;
    existing.cancelledAt = new Date();
    await existing.save();
    const deletedBooking = existing;
    const deletedJson = existing.toJSON();

    await recordBookingHistory({
      booking: deletedBooking,
      action: 'CANCELLED',
      user: req.user,
      reason: 'Cancelled via API',
    });

    emitBookingCancelled({ booking: deletedJson, reason: 'Cancelled' });

    if (deletedBooking.userId) {
      await createNotification({
        userId: deletedBooking.userId,
        type: 'BOOKING_CANCELLED',
        title: 'Booking Cancelled',
        message: `Reservation for ${deletedBooking.roomName} on ${deletedBooking.bookingDate} (${formatTime12h(
          deletedBooking.startTime
        )} – ${formatTime12h(deletedBooking.endTime)}) was cancelled.`,
      });
    }

    const ownerEmail = await resolveOwnerEmail(deletedBooking, req.user);
    if (ownerEmail) {
      await dispatchMessage('Booking cancelled email', () =>
        sendBookingCancelledEmail(ownerEmail, deletedJson, 'Cancelled via API')
      );
    }

    return res.status(200).json({
      success: true,
      message: 'Booking cancelled successfully',
      data: deletedJson,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/bookings/:id/qr (Authenticated)
 * Generates an HMAC-SHA256 signed QR check-in token for a booking.
 */
async function getBookingQrToken(req, res, next) {
  try {
    const { id } = req.params;
    const requestedAttendeeId = req.query.attendeeId ? String(req.query.attendeeId) : null;
    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid booking ID format.',
      });
    }

    const booking = await Booking.findById(id);
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found.',
      });
    }

    const isOwner = booking.userId?.toString() === req.user._id.toString();
    const isAttendee = booking.attendees?.some((item) => item.userId?.toString() === req.user._id.toString());
    const isPrivileged = req.user.role === 'Admin';
    const attendeeId = requestedAttendeeId || (isAttendee && !isOwner ? req.user._id.toString() : null);
    const targetAttendee = attendeeId && booking.attendees.find((item) => item.userId?.toString() === attendeeId);
    if ((!isOwner && !isAttendee && !isPrivileged) || (attendeeId && !targetAttendee) || (attendeeId && !isPrivileged && attendeeId !== req.user._id.toString())) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Only the booking owner or a manager/admin can access this QR token.',
      });
    }

    if (booking.approvalStatus !== 'Approved') {
      return res.status(400).json({
        success: false,
        message: `QR check-in token is only available for Approved bookings (current status: ${booking.approvalStatus}).`,
      });
    }

    if (!booking.qrNonce) {
      booking.qrNonce = crypto.randomBytes(12).toString('hex');
      await booking.save();
    }

    const qrToken = signBookingQrToken({ ...booking.toObject(), attendeeId });
    const qrImageDataUrl = await generateBookingQrDataUrl(qrToken);
    return res.status(200).json({
      success: true,
      message: 'Secure QR check-in token generated',
      data: {
        bookingId: booking._id.toString(),
        roomName: booking.roomName,
        bookingDate: booking.bookingDate,
        startTime: booking.startTime,
        endTime: booking.endTime,
        qrToken,
        qrImageDataUrl,
        checkedInAt: booking.checkedInAt,
        checkedInByName: booking.checkedInByName,
        attendanceStatus: booking.attendanceStatus || 'Pending',
        attendeeId,
        attendeeName: targetAttendee?.name || null,
        attendeeCheckedInAt: targetAttendee?.checkedInAt || null,
        attendeeAttendanceStatus: targetAttendee?.attendanceStatus || null,
        completedAt: booking.completedAt,
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/bookings/verify-qr (Authenticated)
 * Validates HMAC-SHA256 QR token signature, prevents duplicate check-ins atomically,
 * and records check-in timestamps & attendance status in MongoDB.
 */
async function verifyBookingQr(req, res, next) {
  try {
    const { token } = req.body;
    const decoded = verifyBookingQrToken(token);
    if (!decoded) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or tampered QR check-in token.',
      });
    }

    if (!validateObjectId(decoded.bid)) {
      return res.status(400).json({
        success: false,
        message: 'Malformed booking identifier in QR token.',
      });
    }

    const booking = await Booking.findById(decoded.bid);
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking referenced by QR token no longer exists.',
      });
    }

    if (booking.approvalStatus !== 'Approved') {
      return res.status(400).json({
        success: false,
        message: `Cannot check in: booking status is ${booking.approvalStatus}.`,
      });
    }

    const attendeeId = decoded.attendeeId || null;
    const attendee = attendeeId && booking.attendees.find(
      (item) => item.userId?.toString() === attendeeId
    );
    if (attendeeId && (!attendee || attendeeId !== req.user._id.toString())) {
      return res.status(403).json({ success: false, message: 'This QR pass belongs to another meeting attendee.' });
    }
    if (!attendeeId && booking.userId?.toString() !== req.user._id.toString() && req.user.role !== 'Admin') {
      return res.status(403).json({ success: false, message: 'This QR pass is not assigned to your account.' });
    }

    if (
      (booking.qrNonce && decoded.nonce !== booking.qrNonce) ||
      booking.roomName !== decoded.room ||
      booking.bookingDate !== decoded.date ||
      booking.startTime !== decoded.start
    ) {
      return res.status(409).json({
        success: false,
        message: 'QR token is outdated because the booking was rescheduled. Generate a fresh QR token.',
      });
    }

    if (!isWithinCheckInWindow(booking)) {
      return res.status(400).json({
        success: false,
        message: 'QR check-in is available only from 15 minutes before until 15 minutes after the meeting start time.',
      });
    }

    if (attendeeId && attendee.checkedInAt) {
      return res.status(409).json({ success: false, message: 'This attendee has already checked in.' });
    }

    if (!attendeeId && booking.attendanceStatus === 'No-Show') {
      return res.status(409).json({
        success: false,
        message: 'Cannot check in: this booking was marked as No-Show.',
      });
    }

    if (!attendeeId && (booking.checkedInAt || booking.attendanceStatus === 'Checked-In' || booking.attendanceStatus === 'Completed')) {
      return res.status(409).json({
        success: false,
        message: `Already checked in${booking.checkedInAt ? ` at ${new Date(booking.checkedInAt).toLocaleString()}` : ''}. Duplicate check-in is not allowed.`,
      });
    }

    let updated;
    if (attendeeId) {
      updated = await Booking.findOneAndUpdate(
        { _id: booking._id, approvalStatus: 'Approved', attendees: { $elemMatch: { userId: req.user._id, checkedInAt: null } } },
        { $set: { 'attendees.$.checkedInAt': new Date(), 'attendees.$.checkedInBy': req.user._id, 'attendees.$.attendanceStatus': 'Present' } },
        { new: true }
      );
    } else updated = await Booking.findOneAndUpdate(
      {
        _id: booking._id,
        checkedInAt: null,
        approvalStatus: 'Approved',
      },
      {
        $set: {
          checkedInAt: new Date(),
          checkedInBy: req.user._id,
          checkedInByName: req.user.name,
          attendanceStatus: 'Checked-In',
        },
      },
      { new: true }
    );

    if (!updated) {
      return res.status(409).json({
        success: false,
        message: 'Duplicate check-in prevented. This booking is already checked in.',
      });
    }

    const updatedJson = updated.toJSON();

    await recordBookingHistory({
      booking: updated,
      action: 'CHECKED_IN',
      user: req.user,
      reason: attendeeId ? `QR check-in verified for attendee ${req.user.name}` : 'QR code meeting check-in verified',
      newState: attendeeId
        ? { attendeeId, checkedInAt: updated.attendees.find((item) => item.userId?.toString() === attendeeId)?.checkedInAt }
        : { attendanceStatus: 'Checked-In', checkedInAt: updated.checkedInAt },
    });

    emitBookingUpdated({
      booking: updatedJson,
      previousRoomName: updated.roomName,
      previousDate: updated.bookingDate,
    });

    if (updated.userId && !attendeeId) {
      await createNotification({
        userId: updated.userId,
        type: 'BOOKING_CHECKED_IN',
        title: 'Room Check-In Verified',
        message: `QR check-in verified for ${updated.roomName} (${updated.bookingDate}) by ${req.user.name}.`,
        bookingId: updated._id,
      });
    }

    if (attendeeId) {
      await createNotification({
        userId: req.user._id,
        type: 'BOOKING_CHECKED_IN',
        title: 'Meeting Check-In Verified',
        message: `Your QR check-in was verified for ${updated.roomName} (${updated.bookingDate}).`,
        bookingId: updated._id,
      });
    }

    return res.status(200).json({
      success: true,
      message: 'QR check-in verified successfully',
      data: updatedJson,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/bookings/:id/complete (Authenticated: Owner, Manager, or Admin)
 * Records explicit meeting completion in MongoDB.
 */
async function completeBooking(req, res, next) {
  try {
    const { id } = req.params;
    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid booking ID format.',
      });
    }

    const booking = await Booking.findById(id);
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found.',
      });
    }

    const isOwner = booking.userId?.toString() === req.user._id.toString();
    const isPrivileged = req.user.role === 'Admin';
    if (!isOwner && !isPrivileged) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Only the owner or a manager/admin can complete this booking.',
      });
    }

    if (booking.approvalStatus !== 'Approved') {
      return res.status(400).json({
        success: false,
        message: `Only Approved bookings can be marked as completed (current: ${booking.approvalStatus}).`,
      });
    }

    if (booking.completedAt) {
      return res.status(409).json({
        success: false,
        message: 'This meeting has already been marked as completed.',
      });
    }

    booking.completedAt = new Date();
    booking.completedBy = req.user._id;
    booking.completedByName = req.user.name;
    booking.attendanceStatus = 'Completed';
    booking.status = 'Completed';
    await booking.save();

    const bookingJson = booking.toJSON();

    await recordBookingHistory({
      booking,
      action: 'COMPLETED',
      user: req.user,
      reason: 'Meeting marked as completed',
      newState: {
        attendanceStatus: 'Completed',
        completedAt: booking.completedAt,
      },
    });

    emitBookingUpdated({
      booking: bookingJson,
      previousRoomName: booking.roomName,
      previousDate: booking.bookingDate,
    });

    return res.status(200).json({
      success: true,
      message: 'Meeting marked as completed successfully',
      data: bookingJson,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/bookings/attendance (Manager / Admin only)
 * Returns meeting attendance records and summary metrics.
 */
async function getAttendanceReport(req, res, next) {
  try {
    const filter = { approvalStatus: 'Approved' };

    if (req.query.date) {
      const normalized = normalizeDate(String(req.query.date));
      if (!normalized) {
        return res.status(400).json({
          success: false,
          message: 'Invalid date filter. Use YYYY-MM-DD format.',
        });
      }
      filter.bookingDate = normalized;
    }

    if (req.query.room && String(req.query.room).trim()) {
      filter.roomName = {
        $regex: `^${escapeRegex(String(req.query.room).trim())}$`,
        $options: 'i',
      };
    }

    if (
      req.query.attendanceStatus &&
      ['Pending', 'Checked-In', 'Completed', 'No-Show', 'Invited', 'Accepted', 'Declined', 'Present', 'Absent'].includes(
        req.query.attendanceStatus
      )
    ) {
      if (['Invited', 'Accepted', 'Declined', 'Present'].includes(req.query.attendanceStatus)) {
        filter['attendees.attendanceStatus'] = req.query.attendanceStatus;
      } else filter.attendanceStatus = req.query.attendanceStatus;
    }

    const bookings = await Booking.find(filter).sort({
      bookingDate: -1,
      startMinutes: -1,
    });

    const data = bookings.map((b) => {
      const row = b.toJSON();
      if (Array.isArray(row.attendees)) {
        row.attendees = row.attendees.map((attendee) => ({
          userId: attendee.userId,
          name: attendee.name,
          email: attendee.email,
          attendanceStatus: attendee.checkedInAt
            ? 'Present'
            : ['Invited', 'Accepted'].includes(attendee.attendanceStatus) && b.bookingDate < getCurrentDateTimeInZone().date
            ? 'Absent'
            : (attendee.attendanceStatus || 'Invited'),
          checkedInAt: attendee.checkedInAt || null,
        }));
      }
      return row;
    });
    const summary = {
      total: data.length,
      invited: data.reduce((sum, b) => sum + (b.attendees || []).filter((a) => a.attendanceStatus === 'Invited').length, 0),
      present: data.reduce((sum, b) => sum + (b.attendees || []).filter((a) => a.attendanceStatus === 'Present').length, 0),
      absent: data.reduce((sum, b) => sum + (b.attendees || []).filter((a) => a.attendanceStatus === 'Absent').length, 0),
      checkedIn: data.reduce((sum, b) => sum + (b.attendees || []).filter((a) => a.attendanceStatus === 'Present').length, 0),
      completed: data.filter((b) => b.attendanceStatus === 'Completed').length,
      noShow: data.filter((b) => b.attendanceStatus === 'No-Show').length,
      pending: data.reduce((sum, b) => sum + (b.attendees || []).filter((a) => a.attendanceStatus === 'Invited').length, 0),
    };
    const attendeeRecords = data.flatMap((booking) => (booking.attendees || []).map((attendee) => ({
      bookingId: booking.id,
      topic: booking.topic || booking.purpose,
      roomName: booking.roomName,
      bookingDate: booking.bookingDate,
      startTime: booking.startTime,
      endTime: booking.endTime,
      organizer: booking.userName,
      organizerId: booking.userId?.toString() || null,
      attendeeId: attendee.userId,
      attendeeName: attendee.name,
      attendeeEmail: attendee.email,
      attendanceStatus: attendee.attendanceStatus,
      checkedInAt: attendee.checkedInAt,
    })));

    return res.status(200).json({
      success: true,
      message: 'Attendance report fetched successfully',
      summary,
      count: data.length,
      data,
      attendeeRecords,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/bookings/audit-overlaps (Admin)
 * Admin cross-checks all active (Approved/Pending) meetings across every room and date
 * to confirm zero overlapping schedules exist.
 */
async function auditScheduleOverlaps(req, res, next) {
  try {
    const activeBookings = await Booking.find({
      approvalStatus: { $in: ['Approved', 'Pending'] },
    })
      .sort({ bookingDate: 1, roomName: 1, startMinutes: 1 })
      .lean();

    const groups = new Map();
    for (const booking of activeBookings) {
      const key = `${booking.roomName}::${booking.bookingDate}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(booking);
    }

    const overlaps = [];
    for (const [, list] of groups.entries()) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i];
          const b = list[j];
          if (a.startMinutes < b.endMinutes && a.endMinutes > b.startMinutes) {
            overlaps.push({
              roomName: a.roomName,
              bookingDate: a.bookingDate,
              firstBooking: {
                id: a._id.toString(),
                userName: a.userName,
                topic: a.topic || a.purpose || '',
                startTime: a.startTime,
                endTime: a.endTime,
                approvalStatus: a.approvalStatus,
              },
              secondBooking: {
                id: b._id.toString(),
                userName: b.userName,
                topic: b.topic || b.purpose || '',
                startTime: b.startTime,
                endTime: b.endTime,
                approvalStatus: b.approvalStatus,
              },
            });
          }
        }
      }
    }

    return res.status(200).json({
      success: true,
      message:
        overlaps.length === 0
          ? `Schedule cross-check passed: 0 overlaps across ${activeBookings.length} scheduled meeting(s).`
          : `Detected ${overlaps.length} schedule overlap(s) across ${activeBookings.length} scheduled meeting(s).`,
      data: {
        totalBookingsChecked: activeBookings.length,
        overlapCount: overlaps.length,
        isClean: overlaps.length === 0,
        checkedAt: new Date().toISOString(),
        overlaps,
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/bookings/meeting/:meetingRoomId (Authenticated)
 * Fetches video conference meeting metadata for authorized participants.
 */
async function getVideoMeetingRoom(req, res, next) {
  try {
    const meetingRoomId = String(req.params.meetingRoomId || '').trim();
    if (!meetingRoomId) {
      return res.status(400).json({
        success: false,
        message: 'Meeting room ID is required.',
      });
    }

    const booking = await Booking.findOne({ meetingRoomId });
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Video meeting room not found.',
      });
    }

    if (['Cancelled', 'Rejected'].includes(booking.approvalStatus)) {
      return res.status(400).json({
        success: false,
        message: `This meeting was ${booking.approvalStatus.toLowerCase()} and the video room is closed.`,
      });
    }

    const isOwner = booking.userId?.toString() === req.user._id.toString();
    const isAttendee =
      Array.isArray(booking.attendees) &&
      booking.attendees.some(
        (a) => a.userId && a.userId.toString() === req.user._id.toString()
      );
    const isPrivileged = req.user.role === 'Admin';

    if (!isOwner && !isAttendee && !isPrivileged) {
      return res.status(403).json({
        success: false,
        message: 'You are not authorized to join this video meeting.',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Video meeting room loaded',
      data: booking.toJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createBooking,
  getAllBookings,
  getMyBookings,
  getMyInvitations,
  updateInvitationStatus,
  getTeamBookings,
  getBookingHistory,
  getSingleBookingHistory,
  getBookingById,
  updateBooking,
  approveBooking,
  rejectBooking,
  cancelBookingWithReason,
  cancelBooking,
  getBookingQrToken,
  verifyBookingQr,
  completeBooking,
  getAttendanceReport,
  auditScheduleOverlaps,
  getVideoMeetingRoom,
};
