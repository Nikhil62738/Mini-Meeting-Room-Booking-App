const cron = require('node-cron');
const Booking = require('../models/Booking');
const BookingHistory = require('../models/BookingHistory');
const User = require('../models/User');
const { getCurrentDateTimeInZone, formatTime12h } = require('./timeUtils');
const { sendBookingReminderEmail } = require('./emailService');
const { sendReminderSms } = require('./smsService');
const { dispatchMessage } = require('./messageDispatcher');
const { createNotification } = require('./notificationHelper');
const { signBookingQrToken, generateBookingQrDataUrl } = require('./qrToken');

let reminderTask = null;

/**
 * Checks upcoming approved meetings for today and sends deduplicated
 * 30-minute and 15-minute reminder emails + in-app notifications,
 * and marks unchecked-in bookings past the 15-minute grace window as No-Show.
 */
async function runReminderCheck(overrideNow = null) {
  const current = overrideNow || getCurrentDateTimeInZone();
  const stats = { sent30: 0, sent15: 0, noShows: 0 };

  // 30-minute window: between 16 and 30 minutes before start
  const candidates30 = await Booking.find({
    bookingDate: current.date,
    approvalStatus: 'Approved',
    reminder30Sent: false,
    startMinutes: {
      $gt: current.minutes + 15,
      $lte: current.minutes + 30,
    },
  }).lean();

  for (const candidate of candidates30) {
    const claimed = await Booking.findOneAndUpdate(
      { _id: candidate._id, reminder30Sent: false },
      { $set: { reminder30Sent: true } },
      { new: true }
    );
    if (!claimed) continue;

    stats.sent30 += 1;
    await dispatchReminder(claimed, 30);
  }

  // 15-minute window: between 1 and 15 minutes before start
  const candidates15 = await Booking.find({
    bookingDate: current.date,
    approvalStatus: 'Approved',
    reminder15Sent: false,
    startMinutes: {
      $gt: current.minutes,
      $lte: current.minutes + 15,
    },
  }).lean();

  for (const candidate of candidates15) {
    const claimed = await Booking.findOneAndUpdate(
      { _id: candidate._id, reminder15Sent: false },
      { $set: { reminder15Sent: true } },
      { new: true }
    );
    if (!claimed) continue;

    stats.sent15 += 1;
    await dispatchReminder(claimed, 15);
  }

  // Auto mark No-Show if not checked in within 15 minutes after meeting start
  stats.noShows = await markNoShowBookings(current);

  return stats;
}

async function markNoShowBookings(current) {
  let noShows = 0;
  const candidates = await Booking.find({
    bookingDate: current.date,
    approvalStatus: 'Approved',
    checkedInAt: null,
    attendanceStatus: 'Pending',
    startMinutes: { $lte: current.minutes - 15 },
  }).lean();

  for (const candidate of candidates) {
    const updated = await Booking.findOneAndUpdate(
      {
        _id: candidate._id,
        checkedInAt: null,
        attendanceStatus: 'Pending',
      },
      {
        $set: { attendanceStatus: 'No-Show' },
      },
      { new: true }
    );

    if (!updated) continue;
    noShows += 1;

    await BookingHistory.create({
      bookingId: updated._id,
      roomName: updated.roomName,
      bookingDate: updated.bookingDate,
      startTime: updated.startTime,
      endTime: updated.endTime,
      action: 'NO_SHOW',
      actorName: 'Scheduler',
      actorRole: 'System',
      bookingOwnerId: updated.userId || null,
      bookingOwnerName: updated.userName,
      reason: 'No QR check-in within 15 minutes of meeting start',
    }).catch(() => {});
  }

  return noShows;
}

async function dispatchReminder(bookingDoc, minutesBefore) {
  const booking = bookingDoc.toJSON();
  let recipientEmail = null;
  let recipientPhone = null;

  if (bookingDoc.userId) {
    const owner = await User.findById(bookingDoc.userId)
      .select('email phone')
      .lean();
    if (owner) {
      recipientEmail = owner.email;
      recipientPhone = owner.phone;
    }

    await createNotification({
      userId: bookingDoc.userId,
      type: 'MEETING_REMINDER',
      title: `Meeting in ${minutesBefore} Minutes`,
      message: `${booking.roomName} starts at ${formatTime12h(
        booking.startTime
      )} (${booking.bookingDate}).`,
      bookingId: bookingDoc._id,
    });
  }

  if (recipientEmail) {
    await dispatchMessage('Booking reminder email', () =>
      sendBookingReminderEmail(recipientEmail, booking, minutesBefore)
    );
  }
  if (recipientPhone) {
    await dispatchMessage('Booking reminder SMS', () =>
      sendReminderSms(recipientPhone, booking, minutesBefore)
    );
  }

  // Also remind invited team attendees
  if (Array.isArray(bookingDoc.attendees) && bookingDoc.attendees.length > 0) {
    for (const att of bookingDoc.attendees) {
      if (att.userId && (!bookingDoc.userId || att.userId.toString() !== bookingDoc.userId.toString())) {
        await createNotification({
          userId: att.userId,
          type: 'MEETING_REMINDER',
          title: `Meeting in ${minutesBefore} Minutes`,
          message: `"${booking.topic || 'Team Meeting'}" starts at ${formatTime12h(
            booking.startTime
          )} in ${booking.venue || booking.roomName}.`,
          bookingId: bookingDoc._id,
        });
      }
      if (att.email && att.email !== recipientEmail) {
        const attendeeToken = signBookingQrToken({
          ...bookingDoc.toObject(),
          attendeeId: att.userId,
        });
        const attendeeQr = await generateBookingQrDataUrl(attendeeToken);
        await dispatchMessage('Attendee reminder email', () =>
          sendBookingReminderEmail(att.email, booking, minutesBefore, attendeeQr, attendeeToken)
        );
      }
      if (att.phone && att.phone !== recipientPhone) {
        await dispatchMessage('Attendee reminder SMS', () =>
          sendReminderSms(att.phone, booking, minutesBefore)
        );
      }
    }
  }
}

function startReminderScheduler() {
  if (reminderTask) return reminderTask;
  reminderTask = cron.schedule('* * * * *', () => {
    runReminderCheck().catch((err) => {
      console.error('[ReminderScheduler Error]', err.message);
    });
  });
  console.log('Meeting reminder & no-show scheduler started (runs every minute)');
  return reminderTask;
}

function stopReminderScheduler() {
  if (reminderTask) {
    reminderTask.stop();
    reminderTask = null;
  }
}

module.exports = {
  runReminderCheck,
  markNoShowBookings,
  startReminderScheduler,
  stopReminderScheduler,
};
