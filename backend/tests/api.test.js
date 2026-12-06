require('dotenv').config();
process.env.NODE_ENV = 'test';
const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { app } = require('../server');
const connectDB = require('../config/db');
const Room = require('../models/Room');
const Booking = require('../models/Booking');
const BookingLock = require('../models/BookingLock');

// Use a dedicated test database so local dev data is never touched
process.env.MONGODB_URI =
  process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/meeting_room_booking_test';

async function request(baseUrl, path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const body = await res.json();
  return { status: res.status, body };
}

async function runTests() {
  let server;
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
      Room.deleteMany({}),
    ]);
    await Room.seedDefaults();

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    console.log(`\nRunning Meeting Room Booking API Tests on ${baseUrl}\n`);

    const testDateObj = new Date();
    testDateObj.setUTCDate(testDateObj.getUTCDate() + 5);
    const testDate = testDateObj.toISOString().slice(0, 10);
    let primaryBookingId = null;

    // 1. Create a valid booking (10:00 AM - 11:00 AM in Conference Room A)
    await test('1. Create a valid booking (201 Created)', async () => {
      const res = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          roomName: 'Conference Room A',
          bookingDate: testDate,
          startTime: '10:00',
          endTime: '11:00',
          userName: 'Nikhil Chopade',
        }),
      });
      assert.strictEqual(res.status, 201);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.roomName, 'Conference Room A');
      assert.strictEqual(res.body.data.startTime, '10:00');
      assert.strictEqual(res.body.data.endTime, '11:00');
      primaryBookingId = res.body.data.id;
    });

    // 2. Create another booking for a different room at the same time
    await test('2. Allow booking for a different room at the same time (201 Created)', async () => {
      const res = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          roomName: 'Conference Room B',
          bookingDate: testDate,
          startTime: '10:00',
          endTime: '11:00',
          userName: 'Ananya Sharma',
        }),
      });
      assert.strictEqual(res.status, 201);
      assert.strictEqual(res.body.success, true);
    });

    // 3. Reject overlapping bookings for the same room (all 4 overlap cases)
    await test('3a. Reject overlapping booking 09:30 - 10:30 (409 Conflict)', async () => {
      const res = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          roomName: 'Conference Room A',
          bookingDate: testDate,
          startTime: '09:30',
          endTime: '10:30',
          userName: 'Rahul Verma',
        }),
      });
      assert.strictEqual(res.status, 409);
      assert.strictEqual(res.body.success, false);
    });

    await test('3b. Reject overlapping booking 10:30 - 11:30 (409 Conflict)', async () => {
      const res = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          roomName: 'Conference Room A',
          bookingDate: testDate,
          startTime: '10:30',
          endTime: '11:30',
          userName: 'Rahul Verma',
        }),
      });
      assert.strictEqual(res.status, 409);
      assert.strictEqual(res.body.success, false);
    });

    await test('3c. Reject encompassing booking 09:00 - 12:00 (409 Conflict)', async () => {
      const res = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          roomName: 'Conference Room A',
          bookingDate: testDate,
          startTime: '09:00',
          endTime: '12:00',
          userName: 'Rahul Verma',
        }),
      });
      assert.strictEqual(res.status, 409);
      assert.strictEqual(res.body.success, false);
    });

    await test('3d. Reject identical booking 10:00 - 11:00 (409 Conflict)', async () => {
      const res = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          roomName: 'Conference Room A',
          bookingDate: testDate,
          startTime: '10:00',
          endTime: '11:00',
          userName: 'Rahul Verma',
        }),
      });
      assert.strictEqual(res.status, 409);
      assert.strictEqual(res.body.success, false);
    });

    // 4. Booking that starts exactly when previous booking ends (11:00 - 12:00)
    await test('4. Allow adjacent booking starting at previous endTime 11:00 - 12:00 (201 Created)', async () => {
      const res = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          roomName: 'Conference Room A',
          bookingDate: testDate,
          startTime: '11:00',
          endTime: '12:00',
          userName: 'Priya Nair',
        }),
      });
      assert.strictEqual(res.status, 201);
      assert.strictEqual(res.body.success, true);
    });

    // 5. Booking that ends exactly when next booking starts (09:00 - 10:00)
    await test('5. Allow adjacent booking ending at next startTime 09:00 - 10:00 (201 Created)', async () => {
      const res = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          roomName: 'Conference Room A',
          bookingDate: testDate,
          startTime: '09:00',
          endTime: '10:00',
          userName: 'Karan Mehta',
        }),
      });
      assert.strictEqual(res.status, 201);
      assert.strictEqual(res.body.success, true);
    });

    // 6. Invalid time ranges & past date
    await test('6a. Reject end time earlier than start time (400 Bad Request)', async () => {
      const res = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          roomName: 'Meeting Room 1',
          bookingDate: testDate,
          startTime: '14:00',
          endTime: '13:00',
          userName: 'Test User',
        }),
      });
      assert.strictEqual(res.status, 400);
      assert.strictEqual(res.body.success, false);
    });

    await test('6b. Reject equal start and end time (400 Bad Request)', async () => {
      const res = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          roomName: 'Meeting Room 1',
          bookingDate: testDate,
          startTime: '14:00',
          endTime: '14:00',
          userName: 'Test User',
        }),
      });
      assert.strictEqual(res.status, 400);
      assert.strictEqual(res.body.success, false);
    });

    await test('6c. Reject booking in a past date (400 Bad Request)', async () => {
      const res = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          roomName: 'Meeting Room 1',
          bookingDate: '2020-01-01',
          startTime: '10:00',
          endTime: '11:00',
          userName: 'Test User',
        }),
      });
      assert.strictEqual(res.status, 400);
      assert.strictEqual(res.body.success, false);
    });

    // 7. Missing fields
    await test('7. Reject missing required fields (400 Bad Request)', async () => {
      const res = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          roomName: 'Meeting Room 1',
          bookingDate: testDate,
        }),
      });
      assert.strictEqual(res.status, 400);
      assert.strictEqual(res.body.success, false);
    });

    // 8. Filter bookings by date, room, and user
    await test('8. Filter bookings by date, room, and user (200 OK)', async () => {
      const res = await request(
        baseUrl,
        `/api/bookings?date=${testDate}&room=${encodeURIComponent('Conference Room A')}&user=Nikhil`
      );
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.length, 1);
      assert.strictEqual(res.body.data[0].userName, 'Nikhil Chopade');
    });

    // 9. Anonymous callers cannot cancel an existing booking
    await test('9. Require authentication to cancel an existing booking', async () => {
      assert.ok(primaryBookingId, 'Expected primaryBookingId to be set');
      const res = await request(baseUrl, `/api/bookings/${primaryBookingId}`, {
        method: 'DELETE',
      });
      assert.strictEqual(res.status, 403);

      const getRes = await request(baseUrl, `/api/bookings/${primaryBookingId}`);
      assert.strictEqual(getRes.status, 401);
    });

    // 10. Cancel a nonexistent booking
    await test('10. Cancel a nonexistent booking (404 Not Found)', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(baseUrl, `/api/bookings/${fakeId}`, {
        method: 'DELETE',
      });
      assert.strictEqual(res.status, 404);
      assert.strictEqual(res.body.success, false);
    });

    // 11. Simultaneous concurrent requests for the exact same room and overlapping slot
    await test('11. Concurrent requests for same room/time: exactly 1 succeeds (201) and others fail (409)', async () => {
      const concurrentRequests = Array.from({ length: 5 }, (_, idx) =>
        request(baseUrl, '/api/bookings', {
          method: 'POST',
          body: JSON.stringify({
            roomName: 'Board Room',
            bookingDate: testDate,
            startTime: idx % 2 === 0 ? '15:00' : '15:30',
            endTime: idx % 2 === 0 ? '16:00' : '16:30',
            userName: `Concurrent User ${idx + 1}`,
          }),
        })
      );

      const responses = await Promise.all(concurrentRequests);
      const created = responses.filter((r) => r.status === 201);
      const conflicts = responses.filter((r) => r.status === 409);

      assert.strictEqual(
        created.length,
        1,
        `Expected exactly 1 booking created, got ${created.length}`
      );
      assert.strictEqual(
        conflicts.length,
        4,
        `Expected 4 conflicts, got ${conflicts.length}`
      );
    });

    const failed = results.filter((r) => !r.passed);
    console.log(
      `\nSummary: ${results.length - failed.length}/${results.length} tests passed.`
    );

    if (failed.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    await Promise.all([
      Booking.deleteMany({}).catch(() => {}),
      BookingLock.deleteMany({}).catch(() => {}),
    ]);
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await mongoose.connection.close().catch(() => {});
  }
}

runTests();

