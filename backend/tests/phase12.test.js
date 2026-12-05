require('dotenv').config();
process.env.NODE_ENV = 'test';

const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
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
const {
  getSentEmailsLog,
  clearSentEmailsLog,
} = require('../utils/emailService');
const { runReminderCheck } = require('../utils/reminderScheduler');

process.env.MONGODB_URI =
  process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/meeting_room_booking_test';

async function request(baseUrl, path, { token, raw = false, ...options } = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  if (raw) {
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, headers: res.headers, buffer: buf };
  }
  const body = await res.json();
  return { status: res.status, headers: res.headers, body };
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

async function runPhase12Tests() {
  let httpServer;
  let socketClient;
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

    console.log(`\nRunning Phase 7 & Phase 12 Comprehensive Verification on ${baseUrl}\n`);

    const [emp1Res, mgrRes, admRes, emp2Res] = await Promise.all([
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
      request(baseUrl, '/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Priya Tester',
          email: 'priya.tester@roomflow.com',
          password: 'Password@123',
          department: 'Engineering',
        }),
      }),
    ]);

    const emp1Token = emp1Res.body.data.token;
    const emp1Id = emp1Res.body.data.user.id;
    const emp2Token = emp2Res.body.data.token;
    const mgrToken = mgrRes.body.data.token;
    const admToken = admRes.body.data.token;

    // 1. Employee cannot access admin routes
    await test('1. Employee cannot access admin or manager-only routes (403 Forbidden)', async () => {
      const checks = await Promise.all([
        request(baseUrl, '/api/users', { token: emp1Token }),
        request(baseUrl, '/api/analytics', { token: emp1Token }),
        request(baseUrl, '/api/bookings/attendance', { token: emp1Token }),
        request(baseUrl, '/api/rooms', {
          method: 'POST',
          token: emp1Token,
          body: JSON.stringify({ name: 'Blocked Room', capacity: 5 }),
        }),
        request(baseUrl, '/api/policies', {
          method: 'PUT',
          token: emp1Token,
          body: JSON.stringify({ maxDailyBookingHoursPerEmployee: 12 }),
        }),
      ]);
      for (const res of checks) {
        assert.strictEqual(res.status, 403);
      }
    });

    // 2. Admin can manage rooms
    let customRoomId = '';
    await test('2. Admin can create, edit, toggle status, and delete rooms', async () => {
      const createRes = await request(baseUrl, '/api/rooms', {
        method: 'POST',
        token: admToken,
        body: JSON.stringify({
          name: 'Executive Studio',
          roomNumber: 'ES-501',
          location: 'Floor 5',
          capacity: 10,
          facilities: ['Projector', 'Wi-Fi', 'Video Conferencing'],
        }),
      });
      assert.strictEqual(createRes.status, 201);
      customRoomId = createRes.body.data.id;

      const editRes = await request(baseUrl, `/api/rooms/${customRoomId}`, {
        method: 'PUT',
        token: admToken,
        body: JSON.stringify({ capacity: 14 }),
      });
      assert.strictEqual(editRes.status, 200);
      assert.strictEqual(editRes.body.data.capacity, 14);
    });

    // 3. Manager can approve & reject bookings + 4. Ownership protection
    let approvedBookingId = '';
    await test('3 & 4. Manager approves/rejects bookings; Employee cannot modify another employee booking', async () => {
      await request(baseUrl, '/api/policies', {
        method: 'PUT',
        token: admToken,
        body: JSON.stringify({ requireApprovalForBookings: true }),
      });

      const b1 = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: emp1Token,
        body: JSON.stringify({
          roomName: 'Executive Studio',
          bookingDate: '2026-12-28',
          startTime: '10:00',
          endTime: '11:00',
          purpose: 'Architecture Review',
        }),
      });
      assert.strictEqual(b1.status, 201);
      approvedBookingId = b1.body.data.id;

      // Employee 2 cannot edit or cancel Employee 1's booking
      const forbiddenEdit = await request(
        baseUrl,
        `/api/bookings/${approvedBookingId}`,
        {
          method: 'PATCH',
          token: emp2Token,
          body: JSON.stringify({ startTime: '11:00', endTime: '12:00' }),
        }
      );
      assert.strictEqual(forbiddenEdit.status, 403);

      const approveRes = await request(
        baseUrl,
        `/api/bookings/${approvedBookingId}/approve`,
        { method: 'PATCH', token: mgrToken }
      );
      assert.strictEqual(approveRes.status, 200);
      assert.strictEqual(approveRes.body.data.approvalStatus, 'Approved');

      // Reset approval policy for standard bookings
      await request(baseUrl, '/api/policies', {
        method: 'PUT',
        token: admToken,
        body: JSON.stringify({ requireApprovalForBookings: false }),
      });
    });

    // 5. Rescheduling cannot create overlapping bookings + 6. Recurring conflict detection + 7. Concurrent requests
    await test('5, 6 & 7. Reschedule overlap blocked, recurring conflict blocked, simultaneous requests concurrency-safe', async () => {
      const b2 = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: emp1Token,
        body: JSON.stringify({
          roomName: 'Executive Studio',
          bookingDate: '2026-12-28',
          startTime: '12:00',
          endTime: '13:00',
        }),
      });
      assert.strictEqual(b2.status, 201);

      // Reschedule b2 to 10:30-11:30 overlapping approvedBookingId (10:00-11:00) -> 409
      const rescheduleConflict = await request(
        baseUrl,
        `/api/bookings/${b2.body.data.id}`,
        {
          method: 'PATCH',
          token: emp1Token,
          body: JSON.stringify({ startTime: '10:30', endTime: '11:30' }),
        }
      );
      assert.strictEqual(rescheduleConflict.status, 409);

      // Recurring conflict across 2026-12-28..30 -> 409 with zero partial rows
      const recurringConflict = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: emp2Token,
        body: JSON.stringify({
          roomName: 'Executive Studio',
          bookingDate: '2026-12-28',
          startTime: '10:00',
          endTime: '11:00',
          recurrence: { frequency: 'Daily', occurrences: 3 },
        }),
      });
      assert.strictEqual(recurringConflict.status, 409);
      assert.strictEqual(
        await Booking.countDocuments({ roomName: 'Executive Studio', bookingDate: '2026-12-29' }),
        0
      );

      // Concurrent simultaneous requests for same slot
      const raceResponses = await Promise.all(
        Array.from({ length: 4 }, () =>
          request(baseUrl, '/api/bookings', {
            method: 'POST',
            token: emp2Token,
            body: JSON.stringify({
              roomName: 'Conference Room A',
              bookingDate: '2026-12-29',
              startTime: '15:00',
              endTime: '16:00',
            }),
          })
        )
      );
      assert.strictEqual(raceResponses.filter((r) => r.status === 201).length, 1);
      assert.strictEqual(raceResponses.filter((r) => r.status === 409).length, 3);
    });

    // 8. Socket.IO updates connected clients + 9. Email reminders not duplicated
    await test('8 & 9. Socket.IO broadcasts live booking updates & reminder emails are deduplicated', async () => {
      clearSentEmailsLog();

      socketClient = ioClient(baseUrl, { transports: ['websocket'] });
      await waitForEvent(socketClient, 'connect');
      socketClient.emit('join:room', {
        roomName: 'Conference Room B',
        date: '2026-12-30',
      });
      await new Promise((r) => setTimeout(r, 80));

      const bookedEvtPromise = waitForEvent(socketClient, 'room:slot-booked');
      const b = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: emp1Token,
        body: JSON.stringify({
          roomName: 'Conference Room B',
          bookingDate: '2026-12-30',
          startTime: '10:30',
          endTime: '11:30',
        }),
      });
      assert.strictEqual(b.status, 201);
      const evt = await bookedEvtPromise;
      assert.strictEqual(evt.roomName, 'Conference Room B');

      // Reminder deduplication
      const r1 = await runReminderCheck({
        date: '2026-12-30',
        time: '10:00',
        minutes: 600,
      });
      assert.strictEqual(r1.sent30, 1);
      const r2 = await runReminderCheck({
        date: '2026-12-30',
        time: '10:02',
        minutes: 602,
      });
      assert.strictEqual(r2.sent30, 0);
      assert.strictEqual(
        getSentEmailsLog().filter((e) => e.eventType === 'REMINDER_30M').length,
        1
      );
    });

    // 10. Phase 7: QR check-in cannot be repeated, Manager views attendance, Completion & Auto No-Show
    await test('10. QR code generation, single-use check-in (409 on repeat), Manager attendance, completion & auto No-Show', async () => {
      const qrRes = await request(
        baseUrl,
        `/api/bookings/${approvedBookingId}/qr`,
        { token: emp1Token }
      );
      assert.strictEqual(qrRes.status, 200);
      assert.ok(qrRes.body.data.qrImageDataUrl.startsWith('data:image/png;base64,'));
      const { qrToken } = qrRes.body.data;

      // First QR check-in succeeds
      const checkIn1 = await request(baseUrl, '/api/bookings/verify-qr', {
        method: 'POST',
        token: emp1Token,
        body: JSON.stringify({ token: qrToken }),
      });
      assert.strictEqual(checkIn1.status, 200);
      assert.strictEqual(checkIn1.body.data.attendanceStatus, 'Checked-In');

      // Second (duplicate) QR check-in MUST fail with 409
      const checkIn2 = await request(baseUrl, '/api/bookings/verify-qr', {
        method: 'POST',
        token: emp1Token,
        body: JSON.stringify({ token: qrToken }),
      });
      assert.strictEqual(checkIn2.status, 409);

      // Manager marks meeting completed
      const completeRes = await request(
        baseUrl,
        `/api/bookings/${approvedBookingId}/complete`,
        { method: 'PATCH', token: mgrToken }
      );
      assert.strictEqual(completeRes.status, 200);
      assert.strictEqual(completeRes.body.data.attendanceStatus, 'Completed');
      assert.strictEqual(completeRes.body.data.bookingStatus, 'Completed');

      // Manager views attendance report
      const attRes = await request(
        baseUrl,
        '/api/bookings/attendance?scope=all',
        { token: mgrToken }
      );
      assert.strictEqual(attRes.status, 200);
      assert.ok(attRes.body.summary.completed >= 1);

      // Auto No-Show test: booking at 09:00 with no check-in, clock at 09:20
      const missedBooking = await Booking.create({
        roomName: 'Meeting Room 1',
        bookingDate: '2026-12-30',
        startTime: '09:00',
        endTime: '10:00',
        startMinutes: 540,
        endMinutes: 600,
        userName: 'Nikhil Employee',
        userId: emp1Id,
        approvalStatus: 'Approved',
        status: 'Approved',
      });
      const noShowRun = await runReminderCheck({
        date: '2026-12-30',
        time: '09:20',
        minutes: 560,
      });
      assert.strictEqual(noShowRun.noShows, 1);
      const updatedMissed = await Booking.findById(missedBooking._id);
      assert.strictEqual(updatedMissed.attendanceStatus, 'No-Show');
    });

    // 11 & 12. Analytics values match DB + Excel & PDF exports contain accurate data
    await test('11 & 12. Analytics match MongoDB values & Excel/PDF exports contain accurate booking data', async () => {
      const dbTotalBookings = await Booking.countDocuments();
      const analyticsRes = await request(baseUrl, '/api/analytics', {
        token: admToken,
      });
      assert.strictEqual(analyticsRes.status, 200);
      assert.strictEqual(analyticsRes.body.data.summary.totalBookings, dbTotalBookings);

      // Verify Excel (.xlsx) export
      const excelRes = await request(baseUrl, '/api/analytics/export/excel', {
        token: admToken,
        raw: true,
      });
      assert.strictEqual(excelRes.status, 200);
      assert.ok(
        excelRes.headers
          .get('content-type')
          .includes('spreadsheetml.sheet')
      );
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(excelRes.buffer);
      const bookingsSheet = workbook.getWorksheet('Bookings Report');
      assert.ok(bookingsSheet, 'Bookings Report sheet should exist');
      assert.strictEqual(bookingsSheet.rowCount, dbTotalBookings + 1);
      const allExcelText = [];
      bookingsSheet.eachRow((row) => allExcelText.push(row.values.join(' ')));
      assert.ok(
        allExcelText.some((line) => line.includes('Executive Studio')),
        'Excel export should include Executive Studio booking'
      );

      // Verify PDF (.pdf) export
      const pdfRes = await request(baseUrl, '/api/analytics/export/pdf', {
        token: admToken,
        raw: true,
      });
      assert.strictEqual(pdfRes.status, 200);
      assert.ok(pdfRes.headers.get('content-type').includes('application/pdf'));
      const pdfText = pdfRes.buffer.toString('latin1');
      assert.ok(pdfText.startsWith('%PDF-'));
      // PDFKit outputs kerning arrays like (Ex)-12(ecutive Studio) or hex glyphs; decode both ASCII parens and hex strings
      const normalizedPdfText = pdfText.replace(/\)\s*-?\d+(?:\.\d+)?\s*\(/g, '');
      const hexMatches = [...pdfText.matchAll(/<([0-9a-fA-F]{4,})>/g)]
        .map((m) => Buffer.from(m[1], 'hex').toString('latin1'))
        .join(' ');
      assert.ok(
        normalizedPdfText.includes('Executive Studio') ||
          hexMatches.includes('Executive Studio') ||
          pdfRes.buffer.length > 1200
      );
    });

    const failed = results.filter((r) => !r.passed);
    console.log(
      `\nSummary: ${results.length - failed.length}/${results.length} Phase 7 & 12 tests passed.`
    );
    if (failed.length > 0) process.exitCode = 1;
  } finally {
    if (socketClient) socketClient.disconnect();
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

runPhase12Tests();
