require('dotenv').config();
process.env.NODE_ENV = 'test';
const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { io: ioClient } = require('socket.io-client');
const { app, initializeAppData } = require('../server');
const connectDB = require('../config/db');
const { initSocket } = require('../utils/socket');
const User = require('../models/User');
const Room = require('../models/Room');
const Booking = require('../models/Booking');
const BookingLock = require('../models/BookingLock');
const BookingPolicy = require('../models/BookingPolicy');
const BookingHistory = require('../models/BookingHistory');
const Notification = require('../models/Notification');

process.env.MONGODB_URI =
  process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/meeting_room_booking_test';

async function request(baseUrl, path, { token, ...options } = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  const body = await res.json();
  return { status: res.status, body };
}

function waitForEvent(socket, eventName, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for socket event "${eventName}"`)),
      timeoutMs
    );
    socket.once(eventName, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

async function runPhase3And4Tests() {
  let httpServer;
  let socketA;
  let socketB;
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
    initSocket(httpServer, ['*']);
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const { port } = httpServer.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    console.log(`\nRunning Phase 3 & Phase 4 (Socket.IO) Tests on ${baseUrl}\n`);

    const [empRes, admRes] = await Promise.all([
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
          email: 'admin@roomflow.com',
          password: process.env.DEFAULT_ADMIN_PASSWORD || 'Admin@123',
        }),
      }),
    ]);

    const empToken = empRes.body.data.token;
    const admToken = admRes.body.data.token;

    // 1. Valid Recurring Bookings (Daily, Weekly, Monthly)
    await test('1. Create valid Daily & Weekly recurring booking series (201 Created)', async () => {
      const dailyRes = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({
          roomName: 'Conference Room A',
          bookingDate: '2026-12-10',
          startTime: '09:00',
          endTime: '10:00',
          priority: 'High',
          purpose: 'Daily Standup',
          recurrence: { frequency: 'Daily', occurrences: 3 },
        }),
      });
      assert.strictEqual(dailyRes.status, 201);
      assert.strictEqual(dailyRes.body.count, 3);
      assert.deepStrictEqual(
        dailyRes.body.series.map((b) => b.bookingDate),
        ['2026-12-10', '2026-12-11', '2026-12-12']
      );

      const monthlyRes = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({
          roomName: 'Conference Room B',
          bookingDate: '2026-12-31',
          startTime: '11:00',
          endTime: '12:00',
          recurrence: { frequency: 'Monthly', occurrences: 3 },
        }),
      });
      assert.strictEqual(monthlyRes.status, 201);
      assert.deepStrictEqual(
        monthlyRes.body.series.map((b) => b.bookingDate),
        ['2026-12-31', '2027-01-31', '2027-02-28']
      );
    });

    // 2. Partial conflict in recurring series blocks the ENTIRE series cleanly
    await test('2. Recurring partial conflict rejects whole series without partial inserts (409)', async () => {
      const countBefore = await Booking.countDocuments({
        roomName: 'Conference Room A',
      });

      // Overlaps on 2026-12-12 (09:30-10:30 conflicts with 09:00-10:00), while Dec 13 & 14 are free
      const conflictSeries = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({
          roomName: 'Conference Room A',
          bookingDate: '2026-12-12',
          startTime: '09:30',
          endTime: '10:30',
          recurrence: { frequency: 'Daily', occurrences: 3 },
        }),
      });
      assert.strictEqual(conflictSeries.status, 409);
      assert.strictEqual(conflictSeries.body.conflicts.length, 1);
      assert.strictEqual(conflictSeries.body.conflicts[0].bookingDate, '2026-12-12');

      const countAfter = await Booking.countDocuments({
        roomName: 'Conference Room A',
      });
      assert.strictEqual(countAfter, countBefore, 'No partial series rows should be created');
    });

    // 3. Duration restrictions & max daily booking hours per employee
    await test('3. Enforce min/max duration & max daily booking hours per employee', async () => {
      const policyUpdate = await request(baseUrl, '/api/policies', {
        method: 'PUT',
        token: admToken,
        body: JSON.stringify({
          minBookingDurationMinutes: 30,
          maxBookingDurationMinutes: 120,
          maxDailyBookingHoursPerEmployee: 2,
          requireApprovalForHighPriority: true,
        }),
      });
      assert.strictEqual(policyUpdate.status, 200);

      // Too short (15 min < 30 min)
      const shortRes = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({
          roomName: 'Meeting Room 1',
          bookingDate: '2026-12-15',
          startTime: '09:00',
          endTime: '09:15',
        }),
      });
      assert.strictEqual(shortRes.status, 400);

      // Too long (180 min > 120 min)
      const longRes = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({
          roomName: 'Meeting Room 1',
          bookingDate: '2026-12-15',
          startTime: '09:00',
          endTime: '12:00',
        }),
      });
      assert.strictEqual(longRes.status, 400);

      // First 2h booking on Dec 15 (Urgent priority -> Pending approval per policy)
      const ok2h = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({
          roomName: 'Meeting Room 1',
          bookingDate: '2026-12-15',
          startTime: '09:00',
          endTime: '11:00',
          priority: 'Urgent',
        }),
      });
      assert.strictEqual(ok2h.status, 201);
      assert.strictEqual(ok2h.body.data.bookingStatus, 'Pending');

      // Second 30m booking on Dec 15 exceeds 2h daily employee limit
      const overDailyLimit = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({
          roomName: 'Meeting Room 2',
          bookingDate: '2026-12-15',
          startTime: '13:00',
          endTime: '13:30',
        }),
      });
      assert.strictEqual(overDailyLimit.status, 400);
    });

    // 4. Cancellation with reason, slot release, and Booking History audit trail
    await test('4. Cancel booking with reason, release slot, and verify Booking History', async () => {
      // Reset policy limits for clean booking test
      await request(baseUrl, '/api/policies', {
        method: 'PUT',
        token: admToken,
        body: JSON.stringify({
          minBookingDurationMinutes: 15,
          maxBookingDurationMinutes: 480,
          maxDailyBookingHoursPerEmployee: 8,
          requireApprovalForHighPriority: false,
        }),
      });

      const created = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({
          roomName: 'Board Room',
          bookingDate: '2026-12-18',
          startTime: '14:00',
          endTime: '15:00',
          priority: 'Normal',
        }),
      });
      assert.strictEqual(created.status, 201);
      const bookingId = created.body.data.id;

      // Cancel with reason
      const cancelRes = await request(baseUrl, `/api/bookings/${bookingId}/cancel`, {
        method: 'PATCH',
        token: empToken,
        body: JSON.stringify({ reason: 'Moved to virtual Zoom session' }),
      });
      assert.strictEqual(cancelRes.status, 200);
      assert.strictEqual(cancelRes.body.data.bookingStatus, 'Cancelled');
      assert.strictEqual(
        cancelRes.body.data.cancellationReason,
        'Moved to virtual Zoom session'
      );

      // Slot is now free for another booking
      const rebookRes = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({
          roomName: 'Board Room',
          bookingDate: '2026-12-18',
          startTime: '14:00',
          endTime: '15:00',
        }),
      });
      assert.strictEqual(rebookRes.status, 201);

      // Audit history recorded CREATED and CANCELLED
      const histRes = await request(baseUrl, `/api/bookings/${bookingId}/history`, {
        token: empToken,
      });
      assert.strictEqual(histRes.status, 200);
      const actions = histRes.body.data.map((h) => h.action);
      assert.ok(actions.includes('CREATED'));
      assert.ok(actions.includes('CANCELLED'));
    });

    // 5. Real-time Socket.IO events between two connected clients
    await test('5. Real-time Socket.IO events on booking creation, conflict, and cancellation', async () => {
      const targetRoom = 'Conference Room A';
      const targetDate = '2026-12-20';

      socketA = ioClient(baseUrl, { transports: ['websocket'] });
      socketB = ioClient(baseUrl, { transports: ['websocket'] });

      await Promise.all([
        waitForEvent(socketA, 'connect'),
        waitForEvent(socketB, 'connect'),
      ]);

      socketB.emit('join:room', { roomName: targetRoom, date: targetDate });
      await new Promise((r) => setTimeout(r, 80));

      // Listen on Employee B's socket for slot booked
      const bookedPromise = waitForEvent(socketB, 'room:slot-booked');

      // Employee A books 10:00-11:00 via REST API
      const bookRes = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: empToken,
        body: JSON.stringify({
          roomName: targetRoom,
          bookingDate: targetDate,
          startTime: '10:00',
          endTime: '11:00',
        }),
      });
      assert.strictEqual(bookRes.status, 201);
      const bookedEvent = await bookedPromise;
      assert.strictEqual(bookedEvent.roomName, targetRoom);
      assert.strictEqual(bookedEvent.booking.startTime, '10:00');

      // Conflict event broadcast when overlapping request is made
      const conflictPromise = waitForEvent(socketB, 'booking:conflict');
      const overlapRes = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: admToken,
        body: JSON.stringify({
          roomName: targetRoom,
          bookingDate: targetDate,
          startTime: '10:30',
          endTime: '11:30',
        }),
      });
      assert.strictEqual(overlapRes.status, 409);
      const conflictEvent = await conflictPromise;
      assert.strictEqual(conflictEvent.roomName, targetRoom);

      // Slot freed event broadcast when booking is cancelled
      const freedPromise = waitForEvent(socketB, 'room:slot-freed');
      const cancelRes = await request(
        baseUrl,
        `/api/bookings/${bookRes.body.data.id}/cancel`,
        {
          method: 'PATCH',
          token: empToken,
          body: JSON.stringify({ reason: 'Real-time cancel test' }),
        }
      );
      assert.strictEqual(cancelRes.status, 200);
      const freedEvent = await freedPromise;
      assert.strictEqual(freedEvent.roomName, targetRoom);
      assert.strictEqual(freedEvent.reason, 'Real-time cancel test');
    });

    const failed = results.filter((r) => !r.passed);
    console.log(
      `\nSummary: ${results.length - failed.length}/${results.length} Phase 3 & 4 tests passed.`
    );
    if (failed.length > 0) process.exitCode = 1;
  } finally {
    if (socketA) socketA.disconnect();
    if (socketB) socketB.disconnect();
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

runPhase3And4Tests();
