require('dotenv').config();
process.env.NODE_ENV = 'test';

const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { app, initializeAppData } = require('../server');
const connectDB = require('../config/db');
const User = require('../models/User');
const Room = require('../models/Room');
const Booking = require('../models/Booking');
const BookingLock = require('../models/BookingLock');
const BookingPolicy = require('../models/BookingPolicy');
const BookingHistory = require('../models/BookingHistory');
const Notification = require('../models/Notification');
const {
  getSentEmailsLog,
  clearSentEmailsLog,
} = require('../utils/emailService');
const { runReminderCheck } = require('../utils/reminderScheduler');
const { getCurrentDateTimeInZone } = require('../utils/timeUtils');

process.env.MONGODB_URI =
  process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/meeting_room_booking_test';


function getFutureDate(days = 5) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function getNearMeetingSlot() {
  const current = getCurrentDateTimeInZone();
  let date = current.date;
  let startMinutes = current.minutes + 5;
  if (startMinutes + 60 > 1440) {
    const next = new Date(`${date}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    date = next.toISOString().slice(0, 10);
    startMinutes = 5;
  }
  const toTime = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  return { date, startMinutes, startTime: toTime(startMinutes), endTime: toTime(startMinutes + 60) };
}

async function request(baseUrl, path, { token, ...options } = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  const body = await res.json();
  return { status: res.status, headers: res.headers, body };
}

async function runPhase5_6_11Tests() {
  let httpServer;
  const results = [];

  const test = async (name, fn) => {
    try {
      await fn();
      results.push({ name, passed: true });
      console.log(`  PASS  ${name}`);
    } catch (err) {
      results.push({ name, passed: false, error: err.message });
      console.error(`  FAIL  ${name}\n        -> ${err.message}`);
    }
  };

  try {
    await connectDB();
    await Promise.all([
      Booking.deleteMany({}),
      BookingLock.deleteMany({}),
      BookingHistory.deleteMany({}),
      Notification.deleteMany({}),
      BookingPolicy.deleteMany({}),
      Room.deleteMany({}),
      User.deleteMany({}),
    ]);

    await initializeAppData();

    httpServer = http.createServer(app);
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const { port } = httpServer.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    console.log(`\nRunning Phase 5, 6 & 11 (Calendar/Email/Cron/Security/QR) Tests on ${baseUrl}\n`);

    const [empRes, mgrRes, admRes] = await Promise.all([
      request(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: 'employee@roomflow.com',
          password: process.env.DEFAULT_EMPLOYEE_PASSWORD || 'Employee@123',
        }),
      }),
      request(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: 'manager@roomflow.com',
          password: process.env.DEFAULT_MANAGER_PASSWORD || 'Manager@123',
        }),
      }),
      request(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: 'admin@roomflow.com',
          password: process.env.DEFAULT_ADMIN_PASSWORD || 'Admin@123',
        }),
      }),
    ]);

    const empToken = empRes.body.data.token;
    const empUserId = empRes.body.data.user.id;
    const mgrToken = mgrRes.body.data.token;
    const admToken = admRes.body.data.token;

    // 1. Security headers & NoSQL injection sanitization
    await test('1. Helmet security headers & NoSQL query injection sanitization', async () => {
      const healthRes = await request(baseUrl, '/api/health');
      assert.strictEqual(healthRes.status, 200);
      assert.strictEqual(
        healthRes.headers.get('x-content-type-options'),
        'nosniff'
      );

      // Attempt Mongo $ne operator injection in login payload -> rejected cleanly with 400/401
      const injRes = await request(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: { $ne: '' },
          password: { $gt: '' },
        }),
      });
      assert.ok([400, 401].includes(injRes.status));
      assert.strictEqual(injRes.body.success, false);
    });

    // 2. Nodemailer emails triggered on booking create, reschedule, approve, reject, cancel
    await test('2. Nodemailer emails dispatched for booking lifecycle events', async () => {
      clearSentEmailsLog();

      await request(baseUrl, '/api/policies', {
        method: 'PUT',
        token: admToken,
        body: JSON.stringify({ requireApprovalForBookings: true }),
      });

      const created = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({
          roomName: 'Conference Room A',
          bookingDate: '2026-12-22',
          startTime: '10:00',
          endTime: '11:00',
        }),
      });
      assert.strictEqual(created.status, 201);
      const bId = created.body.data.id;

      await request(baseUrl, `/api/bookings/${bId}`, {
        method: 'PATCH',
        token: empToken,
        body: JSON.stringify({ startTime: '11:00', endTime: '12:00' }),
      });

      await request(baseUrl, `/api/bookings/${bId}/approve`, {
        method: 'PATCH',
        token: mgrToken,
      });

      await request(baseUrl, `/api/bookings/${bId}/cancel`, {
        method: 'PATCH',
        token: empToken,
        body: JSON.stringify({ reason: 'Email test cancel' }),
      });

      const b2 = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({
          roomName: 'Conference Room B',
          bookingDate: '2026-12-22',
          startTime: '14:00',
          endTime: '15:00',
        }),
      });

      await request(baseUrl, `/api/bookings/${b2.body.data.id}/reject`, {
        method: 'PATCH',
        token: mgrToken,
        body: JSON.stringify({ reason: 'Priority override' }),
      });

      const logTypes = getSentEmailsLog().map((e) => e.eventType);
      assert.ok(logTypes.includes('BOOKING_CREATED'));
      assert.ok(logTypes.includes('BOOKING_RESCHEDULED'));
      assert.ok(logTypes.includes('BOOKING_APPROVED'));
      assert.ok(logTypes.includes('BOOKING_CANCELLED'));
      assert.ok(logTypes.includes('BOOKING_REJECTED'));
    });

    // 3. Automated 30m and 15m reminder scheduler with strict deduplication
    await test('3. Automated 30m & 15m reminder scheduler sends deduplicated reminders', async () => {
      clearSentEmailsLog();

      await request(baseUrl, '/api/policies', {
        method: 'PUT',
        token: admToken,
        body: JSON.stringify({ requireApprovalForBookings: false }),
      });

      const booking30 = await Booking.create({
        roomName: 'Meeting Room 1',
        bookingDate: '2026-12-25',
        startTime: '10:30',
        endTime: '11:30',
        startMinutes: 630,
        endMinutes: 690,
        userName: 'Nikhil Employee',
        userId: empUserId,
        approvalStatus: 'Approved',
        status: 'Approved',
      });

      const booking15 = await Booking.create({
        roomName: 'Meeting Room 2',
        bookingDate: '2026-12-25',
        startTime: '10:15',
        endTime: '11:00',
        startMinutes: 615,
        endMinutes: 660,
        userName: 'Nikhil Employee',
        userId: empUserId,
        approvalStatus: 'Approved',
        status: 'Approved',
      });

      // Simulated clock at 10:00 (600 min): 10:30 is 30m away, 10:15 is 15m away
      const firstRun = await runReminderCheck({
        date: '2026-12-25',
        time: '10:00',
        minutes: 600,
      });
      assert.strictEqual(firstRun.sent30, 1);
      assert.strictEqual(firstRun.sent15, 1);

      // Re-running in same window must send ZERO duplicates
      const secondRun = await runReminderCheck({
        date: '2026-12-25',
        time: '10:01',
        minutes: 601,
      });
      assert.strictEqual(secondRun.sent30, 0);
      assert.strictEqual(secondRun.sent15, 0);

      const emailTypes = getSentEmailsLog().map((e) => e.eventType);
      assert.ok(emailTypes.includes('REMINDER_30M'));
      assert.ok(emailTypes.includes('REMINDER_15M'));

      await Booking.deleteMany({ _id: { $in: [booking30._id, booking15._id] } });
    });

    // 4. Secure HMAC QR Token generation, verification, tamper detection & outdated check
    await test('4. Secure QR token generation, verification, tamper rejection, and reschedule invalidation', async () => {
      const created = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({
          roomName: 'Board Room',
          bookingDate: '2026-12-26',
          startTime: '09:00',
          endTime: '10:00',
        }),
      });
      assert.strictEqual(created.status, 201);
      const bId = created.body.data.id;
      const earlyQr = await request(baseUrl, `/api/bookings/${bId}/qr`, { token: empToken });
      assert.strictEqual(earlyQr.status, 200);
      const earlyCheckIn = await request(baseUrl, '/api/bookings/verify-qr', {
        method: 'POST', token: empToken,
        body: JSON.stringify({ token: earlyQr.body.data.qrToken }),
      });
      assert.strictEqual(earlyCheckIn.status, 400);
      const nearSlot = getNearMeetingSlot();
      await Booking.updateOne({ _id: bId }, { $set: {
        bookingDate: nearSlot.date, startTime: nearSlot.startTime, endTime: nearSlot.endTime,
        startMinutes: nearSlot.startMinutes, endMinutes: nearSlot.startMinutes + 60,
      } });

      const qrRes = await request(baseUrl, `/api/bookings/${bId}/qr`, {
        token: empToken,
      });
      assert.strictEqual(qrRes.status, 200);
      const { qrToken } = qrRes.body.data;
      assert.ok(qrToken.includes('.'));

      // Tampered signature must fail with 401
      const tamperedRes = await request(baseUrl, '/api/bookings/verify-qr', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({ token: `${qrToken}tampered` }),
      });
      assert.strictEqual(tamperedRes.status, 401);

      // Valid signature verifies and checks in
      const verifyRes = await request(baseUrl, '/api/bookings/verify-qr', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({ token: qrToken }),
      });
      assert.strictEqual(verifyRes.status, 200);
      assert.ok(verifyRes.body.data.checkedInAt);

      // Reschedule booking -> old QR token becomes outdated (409)
      await request(baseUrl, `/api/bookings/${bId}`, {
        method: 'PATCH',
        token: empToken,
        body: JSON.stringify({ bookingDate: getFutureDate(20), startTime: '10:00', endTime: '11:00' }),
      });
      const outdatedRes = await request(baseUrl, '/api/bookings/verify-qr', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({ token: qrToken }),
      });
      assert.strictEqual(outdatedRes.status, 409);
    });

    // 5. Server-side pagination on bookings & notifications
    await test('5. Server-side pagination on bookings & notifications', async () => {
      await Promise.all([
        request(baseUrl, '/api/bookings', {
          method: 'POST',
          token: empToken,
          body: JSON.stringify({
            roomName: 'Meeting Room 1',
            bookingDate: '2026-12-27',
            startTime: '09:00',
            endTime: '10:00',
          }),
        }),
        request(baseUrl, '/api/bookings', {
          method: 'POST',
          token: empToken,
          body: JSON.stringify({
            roomName: 'Meeting Room 1',
            bookingDate: '2026-12-27',
            startTime: '10:00',
            endTime: '11:00',
          }),
        }),
        request(baseUrl, '/api/bookings', {
          method: 'POST',
          token: empToken,
          body: JSON.stringify({
            roomName: 'Meeting Room 1',
            bookingDate: '2026-12-27',
            startTime: '11:00',
            endTime: '12:00',
          }),
        }),
      ]);

      const pagedBookings = await request(
        baseUrl,
        '/api/bookings?page=1&limit=2',
        { token: empToken }
      );
      assert.strictEqual(pagedBookings.status, 200);
      assert.strictEqual(pagedBookings.body.data.length, 2);
      assert.ok(pagedBookings.body.total >= 3);
      assert.ok(pagedBookings.body.totalPages >= 2);

      const pagedNotifications = await request(
        baseUrl,
        '/api/notifications?page=1&limit=3',
        { token: empToken }
      );
      assert.strictEqual(pagedNotifications.status, 200);
      assert.ok(pagedNotifications.body.data.length <= 3);
      assert.ok(pagedNotifications.body.total >= 3);
    });

    const failed = results.filter((r) => !r.passed);
    console.log(
      `\nSummary: ${results.length - failed.length}/${results.length} Phase 5, 6 & 11 tests passed.`
    );
    if (failed.length > 0) process.exitCode = 1;
  } finally {
    await Promise.all([
      Booking.deleteMany({}).catch(() => {}),
      BookingLock.deleteMany({}).catch(() => {}),
      BookingHistory.deleteMany({}).catch(() => {}),
      Notification.deleteMany({}).catch(() => {}),
      BookingPolicy.deleteMany({}).catch(() => {}),
      User.deleteMany({}).catch(() => {}),
    ]);
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await mongoose.connection.close().catch(() => {});
  }
}

runPhase5_6_11Tests();
