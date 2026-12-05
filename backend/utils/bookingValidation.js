const { body, validationResult } = require('express-validator');
const mongoose = require('mongoose');
const Room = require('../models/Room');
const Booking = require('../models/Booking');
const BookingPolicy = require('../models/BookingPolicy');
const {
  BOOKING_PRIORITIES,
  RECURRENCE_FREQUENCIES,
} = require('../models/Booking');
const {
  normalizeDate,
  normalizeTime,
  timeToMinutes,
  isPastDateTime,
  getCurrentDateTimeInZone,
  generateRecurringDates,
} = require('./timeUtils');

const createBookingRules = [
  body('roomName')
    .exists({ checkNull: true })
    .withMessage('Room name is required.')
    .bail()
    .isString()
    .withMessage('Room name must be text.')
    .trim()
    .notEmpty()
    .withMessage('Room name is required.'),

  body('bookingDate')
    .exists({ checkNull: true })
    .withMessage('Booking date is required.')
    .bail()
    .isString()
    .withMessage('Booking date must be a string in YYYY-MM-DD format.')
    .trim()
    .notEmpty()
    .withMessage('Booking date is required.'),

  body('startTime')
    .exists({ checkNull: true })
    .withMessage('Start time is required.')
    .bail()
    .isString()
    .withMessage('Start time must be a string in HH:mm format.')
    .trim()
    .notEmpty()
    .withMessage('Start time is required.'),

  body('endTime')
    .exists({ checkNull: true })
    .withMessage('End time is required.')
    .bail()
    .isString()
    .withMessage('End time must be a string in HH:mm format.')
    .trim()
    .notEmpty()
    .withMessage('End time is required.'),

  body('userName').custom((value, { req }) => {
    if (req.user && (!value || !String(value).trim())) {
      return true;
    }
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error('User name is required.');
    }
    if (value.trim().length < 2 || value.trim().length > 80) {
      throw new Error('User name must be between 2 and 80 characters.');
    }
    return true;
  }),
];

function handleValidationErrors(req, res, next) {
  const result = validationResult(req);
  if (!result.isEmpty()) {
    const errors = result.array().map((err) => ({
      field: err.path,
      message: err.msg,
    }));

    return res.status(400).json({
      success: false,
      message: errors[0].message,
      errors,
    });
  }
  next();
}

/**
 * Validates single or recurring booking input against Room availability,
 * calendar/time rules, duration bounds, daily employee hour limits, and policies.
 */
async function validateAndNormalizeBookingInput(
  payload,
  user = null,
  excludeBookingId = null
) {
  const rawRoom = String(payload.roomName || '').trim();
  const rawDate = String(payload.bookingDate || '').trim();
  const rawStart = String(payload.startTime || '').trim();
  const rawEnd = String(payload.endTime || '').trim();
  const userName = String(payload.userName || (user ? user.name : '')).trim();
  const rawTopic = payload.topic !== undefined ? String(payload.topic).trim() : '';
  const purpose = String(payload.purpose || rawTopic || '').trim();
  const topic = rawTopic || purpose;
  const isVideoMeeting = Boolean(payload.isVideoMeeting);
  const rawPriority = payload.priority ? String(payload.priority).trim() : 'Normal';

  // Recurrence fields (supporting nested recurrence object or flat fields)
  const recurrenceObj = payload.recurrence || {};
  const recurrenceFrequency = String(
    recurrenceObj.frequency || payload.recurrenceFrequency || 'None'
  ).trim();
  const rawOccurrences =
    recurrenceObj.occurrences ?? payload.recurrenceCount ?? 1;
  const occurrences =
    recurrenceFrequency === 'None' ? 1 : Number(rawOccurrences);

  if (!userName || userName.length < 2 || userName.length > 80) {
    return {
      valid: false,
      statusCode: 400,
      message: 'User name must be between 2 and 80 characters.',
      field: 'userName',
    };
  }

  if (!BOOKING_PRIORITIES.includes(rawPriority)) {
    return {
      valid: false,
      statusCode: 400,
      message: `Invalid booking priority. Allowed values: ${BOOKING_PRIORITIES.join(', ')}.`,
      field: 'priority',
    };
  }

  if (!RECURRENCE_FREQUENCIES.includes(recurrenceFrequency)) {
    return {
      valid: false,
      statusCode: 400,
      message: `Invalid recurrence frequency. Allowed values: ${RECURRENCE_FREQUENCIES.join(', ')}.`,
      field: 'recurrenceFrequency',
    };
  }

  if (
    recurrenceFrequency !== 'None' &&
    (!Number.isInteger(occurrences) || occurrences < 2)
  ) {
    return {
      valid: false,
      statusCode: 400,
      message: 'Recurring bookings require at least 2 occurrences.',
      field: 'recurrenceCount',
    };
  }

  // 1. Validate room against active & available rooms collection
  const activeRooms = await Room.find({ isActive: true }).lean();
  const matchedRoom = activeRooms.find(
    (room) => room.name.toLowerCase() === rawRoom.toLowerCase()
  );

  if (!matchedRoom) {
    const availableNames = activeRooms.map((r) => r.name).join(', ');
    return {
      valid: false,
      statusCode: 400,
      message: `Invalid or inactive room selected. Available rooms: ${availableNames}.`,
      field: 'roomName',
    };
  }

  if (matchedRoom.availabilityStatus === 'Maintenance') {
    return {
      valid: false,
      statusCode: 400,
      message: `${matchedRoom.name} is currently under maintenance and cannot be booked.`,
      field: 'roomName',
    };
  }

  // 2. Validate & normalize date
  const bookingDate = normalizeDate(rawDate);
  if (!bookingDate) {
    return {
      valid: false,
      statusCode: 400,
      message:
        'Invalid booking date. Please provide a valid calendar date in YYYY-MM-DD format.',
      field: 'bookingDate',
    };
  }

  // 3. Validate & normalize startTime and endTime
  const startTime = normalizeTime(rawStart, { allow24End: false });
  if (!startTime) {
    return {
      valid: false,
      statusCode: 400,
      message: 'Invalid start time format. Use HH:mm (24-hour) or hh:mm AM/PM.',
      field: 'startTime',
    };
  }

  const endTime = normalizeTime(rawEnd, { allow24End: true });
  if (!endTime) {
    return {
      valid: false,
      statusCode: 400,
      message: 'Invalid end time format. Use HH:mm (24-hour) or hh:mm AM/PM.',
      field: 'endTime',
    };
  }

  const startMinutes = timeToMinutes(startTime);
  const endMinutes = timeToMinutes(endTime);

  // 4. End time must be strictly greater than start time
  if (endMinutes <= startMinutes) {
    return {
      valid: false,
      statusCode: 400,
      message: 'End time must be later than start time.',
      field: 'endTime',
    };
  }

  // 5. Reject past dates or past time slots
  const pastCheck = isPastDateTime(bookingDate, startMinutes);
  if (pastCheck.isPast) {
    return {
      valid: false,
      statusCode: 400,
      message:
        pastCheck.reason === 'date'
          ? 'Cannot create a booking for a past date.'
          : 'Cannot create a booking for a past time slot.',
      field: pastCheck.reason === 'date' ? 'bookingDate' : 'startTime',
    };
  }

  // 6. Enforce Admin-configured Booking Policies
  const policy = await BookingPolicy.getActivePolicy();
  const current = getCurrentDateTimeInZone();

  if (recurrenceFrequency !== 'None') {
    if (!policy.allowRecurringBookings) {
      return {
        valid: false,
        statusCode: 400,
        message: 'Recurring bookings are currently disabled by workspace policy.',
        field: 'recurrenceFrequency',
      };
    }
    if (occurrences > policy.maxRecurringOccurrences) {
      return {
        valid: false,
        statusCode: 400,
        message: `Recurring series cannot exceed ${policy.maxRecurringOccurrences} occurrences.`,
        field: 'recurrenceCount',
      };
    }
  }

  if (!policy.allowSameDayBooking && bookingDate === current.date) {
    return {
      valid: false,
      statusCode: 400,
      message: 'Same-day bookings are disabled by workspace policy.',
      field: 'bookingDate',
    };
  }

  const duration = endMinutes - startMinutes;
  const minDuration = policy.minBookingDurationMinutes || 15;
  if (duration < minDuration) {
    return {
      valid: false,
      statusCode: 400,
      message: `Minimum meeting duration is ${minDuration} minutes.`,
      field: 'endTime',
    };
  }

  if (duration > policy.maxBookingDurationMinutes) {
    return {
      valid: false,
      statusCode: 400,
      message: `Booking duration (${duration} min) exceeds the maximum allowed (${policy.maxBookingDurationMinutes} min).`,
      field: 'endTime',
    };
  }

  const workStart = timeToMinutes(policy.workingHoursStart);
  const workEnd = timeToMinutes(policy.workingHoursEnd);
  if (startMinutes < workStart || endMinutes > workEnd) {
    return {
      valid: false,
      statusCode: 400,
      message: `Bookings must fall within workspace hours (${policy.workingHoursStart} – ${policy.workingHoursEnd}).`,
      field: 'startTime',
    };
  }

  // Generate all occurrence dates (single date if None)
  const occurrenceDates = generateRecurringDates(
    bookingDate,
    recurrenceFrequency,
    occurrences
  );

  // Validate advance window & daily employee hour limits for EVERY occurrence date
  const [curY, curM, curD] = current.date.split('-').map(Number);
  const maxDailyMinutes = (policy.maxDailyBookingHoursPerEmployee || 8) * 60;

  for (const occDate of occurrenceDates) {
    const [reqY, reqM, reqD] = occDate.split('-').map(Number);
    const diffDays = Math.round(
      (Date.UTC(reqY, reqM - 1, reqD) - Date.UTC(curY, curM - 1, curD)) /
        86400000
    );
    if (diffDays > policy.maxAdvanceBookingDays) {
      return {
        valid: false,
        statusCode: 400,
        message: `Occurrence on ${occDate} exceeds the ${policy.maxAdvanceBookingDays}-day advance booking limit.`,
        field: 'bookingDate',
      };
    }

    // Maximum daily booking hours per employee
    if (user && user.role === 'Employee') {
      const dayFilter = {
        userId: user._id,
        bookingDate: occDate,
        approvalStatus: { $in: ['Approved', 'Pending'] },
      };
      if (excludeBookingId) {
        dayFilter._id = { $ne: excludeBookingId };
      }
      const existingDayBookings = await Booking.find(dayFilter)
        .select('startMinutes endMinutes')
        .lean();

      const bookedMinutesToday = existingDayBookings.reduce(
        (sum, b) => sum + (b.endMinutes - b.startMinutes),
        0
      );

      if (bookedMinutesToday + duration > maxDailyMinutes) {
        return {
          valid: false,
          statusCode: 400,
          message: `Daily limit exceeded on ${occDate}: Employees may book at most ${
            policy.maxDailyBookingHoursPerEmployee
          } hours per day (already booked ${(bookedMinutesToday / 60).toFixed(1)}h).`,
          field: 'endTime',
        };
      }
    }
  }

  if (user && user.role === 'Employee' && !excludeBookingId) {
    const activeUserBookings = await Booking.countDocuments({
      userId: user._id,
      bookingDate: { $gte: current.date },
      approvalStatus: { $in: ['Approved', 'Pending'] },
    });
    if (activeUserBookings + occurrenceDates.length > policy.maxActiveBookingsPerUser) {
      return {
        valid: false,
        statusCode: 400,
        message: `Creating ${occurrenceDates.length} booking(s) would exceed the limit of ${policy.maxActiveBookingsPerUser} active upcoming bookings.`,
        field: 'userName',
      };
    }
  }

  const requiresApproval =
    (!user || user.role === 'Employee') &&
    (Boolean(policy.requireApprovalForBookings) ||
      (Boolean(policy.requireApprovalForHighPriority) &&
        ['High', 'Urgent'].includes(rawPriority)));

  const venueParts = [matchedRoom.floor, matchedRoom.location].filter(Boolean);
  const defaultVenue =
    venueParts.length > 0
      ? `${matchedRoom.name} (${venueParts.join(', ')})`
      : matchedRoom.name;
  const venue =
    payload.venue && String(payload.venue).trim()
      ? String(payload.venue).trim()
      : defaultVenue;

  return {
    valid: true,
    data: {
      roomId: matchedRoom._id,
      roomName: matchedRoom.name,
      bookingDate,
      occurrenceDates,
      isRecurring: recurrenceFrequency !== 'None' && occurrenceDates.length > 1,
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
      priority: rawPriority,
      approvalStatus: requiresApproval ? 'Pending' : 'Approved',
    },
  };
}

function validateObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id);
}

module.exports = {
  createBookingRules,
  handleValidationErrors,
  validateAndNormalizeBookingInput,
  validateObjectId,
};
