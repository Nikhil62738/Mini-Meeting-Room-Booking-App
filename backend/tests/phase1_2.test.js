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
const Notification = require('../models/Notification');
const { getSentEmailsLog } = require('../utils/emailService');

process.env.MONGODB_URI =
  process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/meeting_room_booking_test';

const dateAfterDays = (days) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const bookingTestDate = dateAfterDays(5);
const approvalTestDate = dateAfterDays(6);

function latestPasswordResetOtp() {
  const email = getSentEmailsLog().find((item) => item.eventType === 'PASSWORD_RESET');
  return email?.text?.match(/\b\d{6}\b/)?.[0];
}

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

async function runPhaseTests() {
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
      Notification.deleteMany({}),
      BookingPolicy.deleteMany({}),
      Room.deleteMany({}),
      User.deleteMany({}),
    ]);

    await initializeAppData();

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    console.log(`\nRunning Phase 1 & Phase 2 Integration Tests on ${baseUrl}\n`);

    let employeeToken = '';
    let managerToken = '';
    let adminToken = '';
    let registeredUserToken = '';
    let registeredUserId = '';
    let createdRoomId = '';
    let empBookingId = '';
    let secondBookingId = '';

    // 1. Seeded users login (Employee, Manager, Admin)
    await test('1. Login with seeded Admin, Manager, and Employee accounts', async () => {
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

      assert.strictEqual(empRes.status, 200);
      assert.strictEqual(empRes.body.data.user.role, 'Employee');
      employeeToken = empRes.body.data.token;

      assert.strictEqual(mgrRes.status, 200);
      assert.strictEqual(mgrRes.body.data.user.role, 'Manager');
      managerToken = mgrRes.body.data.token;

      assert.strictEqual(admRes.status, 200);
      assert.strictEqual(admRes.body.data.user.role, 'Admin');
      adminToken = admRes.body.data.token;
    });

    // 2. Register new employee + profile update + change password + forgot/reset password
    await test('2. User registration, profile update, change password, forgot & reset password', async () => {
      const regRes = await request(baseUrl, '/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Aarav Kulkarni',
          email: 'aarav@roomflow.com',
          password: 'Password@123',
          department: 'Engineering',
          jobTitle: 'Backend Engineer',
        }),
      });
      assert.strictEqual(regRes.status, 201);
      assert.strictEqual(regRes.body.data.user.role, 'Employee');
      registeredUserToken = regRes.body.data.token;
      registeredUserId = regRes.body.data.user.id;

      // Profile update
      const profRes = await request(baseUrl, '/api/auth/profile', {
        method: 'PUT',
        token: registeredUserToken,
        body: JSON.stringify({ jobTitle: 'Senior Backend Engineer', phone: '9876543210' }),
      });
      assert.strictEqual(profRes.status, 200);
      assert.strictEqual(profRes.body.data.jobTitle, 'Senior Backend Engineer');

      // Change password
      const chgRes = await request(baseUrl, '/api/auth/change-password', {
        method: 'PUT',
        token: registeredUserToken,
        body: JSON.stringify({
          currentPassword: 'Password@123',
          newPassword: 'NewPassword@456',
        }),
      });
      assert.strictEqual(chgRes.status, 200);

      // Forgot & reset password
      const forgotRes = await request(baseUrl, '/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: 'aarav@roomflow.com' }),
      });
      assert.strictEqual(forgotRes.status, 200);
      assert.ok(getSentEmailsLog().some((email) => email.eventType === 'PASSWORD_RESET'));
      const resetOtp = latestPasswordResetOtp();
      assert.match(resetOtp || '', /^\d{6}$/);
      const unknownEmailRes = await request(baseUrl, '/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: 'not-registered@roomflow.com' }),
      });
      assert.strictEqual(unknownEmailRes.status, 200);
      assert.strictEqual(unknownEmailRes.body.message, forgotRes.body.message);

      const resetRes = await request(baseUrl, '/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email: 'aarav@roomflow.com', otp: resetOtp, password: 'ResetPassword@789' }),
      });
      assert.strictEqual(resetRes.status, 200);
      const reusedTokenRes = await request(baseUrl, '/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email: 'aarav@roomflow.com', otp: resetOtp, password: 'AnotherPassword@123' }),
      });
      assert.strictEqual(reusedTokenRes.status, 400);

      // Verify login works with reset password
      const loginAfterReset = await request(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'aarav@roomflow.com', password: 'ResetPassword@789' }),
      });
      assert.strictEqual(loginAfterReset.status, 200);

      const outstandingReset = await request(baseUrl, '/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: 'aarav@roomflow.com' }),
      });
      const outstandingOtp = latestPasswordResetOtp();
      const changeAfterForgot = await request(baseUrl, '/api/auth/change-password', {
        method: 'PUT',
        token: loginAfterReset.body.data.token,
        body: JSON.stringify({
          currentPassword: 'ResetPassword@789',
          newPassword: 'FinalPassword@987',
        }),
      });
      assert.strictEqual(changeAfterForgot.status, 200);
      const invalidatedReset = await request(baseUrl, '/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          email: 'aarav@roomflow.com',
          otp: outstandingOtp,
          password: 'AnotherPassword@123',
        }),
      });
      assert.strictEqual(invalidatedReset.status, 400);
    });

    // 3. RBAC enforcement (401 / 403)
    await test('3. Enforce 401 unauthenticated and 403 RBAC role restrictions', async () => {
      const noTokenRes = await request(baseUrl, '/api/auth/me');
      assert.strictEqual(noTokenRes.status, 401);

      const empCreateRoom = await request(baseUrl, '/api/rooms', {
        method: 'POST',
        token: employeeToken,
        body: JSON.stringify({ name: 'Unauthorized Room', capacity: 5 }),
      });
      assert.strictEqual(empCreateRoom.status, 403);

      const mgrManageUsers = await request(baseUrl, '/api/users', {
        token: managerToken,
      });
      assert.strictEqual(mgrManageUsers.status, 403);

      const empAnalytics = await request(baseUrl, '/api/analytics', {
        token: employeeToken,
      });
      assert.strictEqual(empAnalytics.status, 403);
    });

    // 4. Phase 2: Admin Room Management (Create, Edit, Capacity, Facilities, Status, Filter, Delete)
    await test('4. Admin Room Management CRUD & Employee Room Search/Filter', async () => {
      const createRoomRes = await request(baseUrl, '/api/rooms', {
        method: 'POST',
        token: adminToken,
        body: JSON.stringify({
          name: 'Innovation Hub',
          roomNumber: 'IH-401',
          location: 'Building B · West',
          capacity: 14,
          floor: 'Floor 4',
          description: 'Creative workshop studio',
          facilities: ['Projector', 'Whiteboard', 'Wi-Fi', 'Video Conferencing'],
          availabilityStatus: 'Available',
        }),
      });
      assert.strictEqual(createRoomRes.status, 201);
      createdRoomId = createRoomRes.body.data.id;
      assert.strictEqual(createRoomRes.body.data.roomNumber, 'IH-401');

      // Employee searches & filters rooms by minCapacity & facilities
      const filterRes = await request(
        baseUrl,
        '/api/rooms?search=Innovation&minCapacity=12&facilities=Projector,Video%20Conferencing',
        { token: employeeToken }
      );
      assert.strictEqual(filterRes.status, 200);
      assert.strictEqual(filterRes.body.data.length, 1);
      assert.strictEqual(filterRes.body.data[0].name, 'Innovation Hub');

      // Get full room details
      const detailRes = await request(baseUrl, `/api/rooms/${createdRoomId}`, {
        token: employeeToken,
      });
      assert.strictEqual(detailRes.status, 200);
      assert.strictEqual(detailRes.body.data.capacity, 14);

      // Admin updates room capacity & facilities
      const updateRes = await request(baseUrl, `/api/rooms/${createdRoomId}`, {
        method: 'PUT',
        token: adminToken,
        body: JSON.stringify({
          capacity: 16,
          facilities: ['Projector', 'Whiteboard', 'Wi-Fi', 'Air Conditioning', 'Television'],
        }),
      });
      assert.strictEqual(updateRes.status, 200);
      assert.strictEqual(updateRes.body.data.capacity, 16);

      // Admin toggles room to Maintenance -> booking rejected
      const maintRes = await request(baseUrl, `/api/rooms/${createdRoomId}/status`, {
        method: 'PATCH',
        token: adminToken,
        body: JSON.stringify({ availabilityStatus: 'Maintenance' }),
      });
      assert.strictEqual(maintRes.status, 200);

      const bookMaintRes = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: employeeToken,
        body: JSON.stringify({
          roomName: 'Innovation Hub',
          bookingDate: bookingTestDate,
          startTime: '10:00',
          endTime: '11:00',
        }),
      });
      assert.strictEqual(bookMaintRes.status, 400);

      // Reactivate room
      const activateRes = await request(baseUrl, `/api/rooms/${createdRoomId}/status`, {
        method: 'PATCH',
        token: adminToken,
        body: JSON.stringify({ availabilityStatus: 'Available' }),
      });
      assert.strictEqual(activateRes.status, 200);
    });

    // 5. Employee personal booking edit & ownership enforcement
    await test('5. Employee edit personal booking & ownership RBAC protection', async () => {
      const b1 = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: employeeToken,
        body: JSON.stringify({
          roomName: 'Innovation Hub',
          bookingDate: bookingTestDate,
          startTime: '09:00',
          endTime: '10:00',
          purpose: 'Sprint Review',
        }),
      });
      assert.strictEqual(b1.status, 201);
      empBookingId = b1.body.data.id;

      // Another employee cannot edit or cancel employee's booking
      const forbiddenEdit = await request(baseUrl, `/api/bookings/${empBookingId}`, {
        method: 'PATCH',
        token: registeredUserToken,
        body: JSON.stringify({ startTime: '10:00', endTime: '11:00' }),
      });
      assert.strictEqual(forbiddenEdit.status, 403);

      const forbiddenCancel = await request(baseUrl, `/api/bookings/${empBookingId}`, {
        method: 'DELETE',
        token: registeredUserToken,
      });
      assert.strictEqual(forbiddenCancel.status, 403);

      // Owner can edit their booking
      const ownEdit = await request(baseUrl, `/api/bookings/${empBookingId}`, {
        method: 'PATCH',
        token: employeeToken,
        body: JSON.stringify({ startTime: '09:30', endTime: '10:30' }),
      });
      assert.strictEqual(ownEdit.status, 200);
      assert.strictEqual(ownEdit.body.data.startTime, '09:30');
    });

    // 6. Policies & Manager Approval/Rejection + Notifications
    await test('6. Admin booking policy approval mode, Manager approve/reject, and notifications', async () => {
      // Enable manager approval policy
      const polRes = await request(baseUrl, '/api/policies', {
        method: 'PUT',
        token: adminToken,
        body: JSON.stringify({ requireApprovalForBookings: true }),
      });
      assert.strictEqual(polRes.status, 200);
      assert.strictEqual(polRes.body.data.requireApprovalForBookings, true);

      // Employee creates booking -> Pending approval
      const reqRes = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: employeeToken,
        body: JSON.stringify({
          roomName: 'Conference Room A',
          bookingDate: approvalTestDate,
          startTime: '14:00',
          endTime: '15:00',
        }),
      });
      assert.strictEqual(reqRes.status, 201);
      assert.strictEqual(reqRes.body.data.approvalStatus, 'Pending');
      secondBookingId = reqRes.body.data.id;

      // Employee cannot approve
      const empApprove = await request(baseUrl, `/api/bookings/${secondBookingId}/approve`, {
        method: 'PATCH',
        token: employeeToken,
      });
      assert.strictEqual(empApprove.status, 403);

      // Manager approves
      const mgrApprove = await request(baseUrl, `/api/bookings/${secondBookingId}/approve`, {
        method: 'PATCH',
        token: managerToken,
      });
      assert.strictEqual(mgrApprove.status, 200);
      assert.strictEqual(mgrApprove.body.data.approvalStatus, 'Approved');

      // Manager rejects -> frees slot for rebooking
      const mgrReject = await request(baseUrl, `/api/bookings/${secondBookingId}/reject`, {
        method: 'PATCH',
        token: managerToken,
        body: JSON.stringify({ reason: 'Executive priority' }),
      });
      assert.strictEqual(mgrReject.status, 400);

      const rejectReq = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: employeeToken,
        body: JSON.stringify({
          roomName: 'Conference Room A',
          bookingDate: approvalTestDate,
          startTime: '15:00',
          endTime: '16:00',
        }),
      });
      assert.strictEqual(rejectReq.status, 201);
      const mgrRejectPending = await request(baseUrl, `/api/bookings/${rejectReq.body.data.id}/reject`, {
        method: 'PATCH',
        token: managerToken,
        body: JSON.stringify({ reason: 'Executive priority' }),
      });
      assert.strictEqual(mgrRejectPending.status, 200);
      assert.strictEqual(mgrRejectPending.body.data.approvalStatus, 'Rejected');

      // Same slot can now be booked again
      const rebookRes = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: registeredUserToken,
        body: JSON.stringify({
          roomName: 'Conference Room A',
          bookingDate: approvalTestDate,
          startTime: '15:00',
          endTime: '16:00',
        }),
      });
      assert.strictEqual(rebookRes.status, 201);

      // Employee has real notifications stored in MongoDB
      const notifRes = await request(baseUrl, '/api/notifications', {
        token: employeeToken,
      });
      assert.strictEqual(notifRes.status, 200);
      assert.ok(notifRes.body.data.length >= 3);
    });

    // 7. Admin Analytics & User Management
    await test('7. Admin Analytics reports & User management', async () => {
      const analyticsRes = await request(baseUrl, '/api/analytics', {
        token: adminToken,
      });
      assert.strictEqual(analyticsRes.status, 200);
      assert.ok(analyticsRes.body.data.summary.totalBookings >= 2);
      assert.ok(analyticsRes.body.data.bookingsByRoom.length >= 1);

      const updateRoleRes = await request(baseUrl, `/api/users/${registeredUserId}`, {
        method: 'PATCH',
        token: adminToken,
        body: JSON.stringify({ role: 'Manager' }),
      });
      assert.strictEqual(updateRoleRes.status, 200);
      assert.strictEqual(updateRoleRes.body.data.role, 'Manager');

      const delUserRes = await request(baseUrl, `/api/users/${registeredUserId}`, {
        method: 'DELETE',
        token: adminToken,
      });
      assert.strictEqual(delUserRes.status, 200);

      // Delete created Innovation Hub (blocked if active booking exists, allowed after cancelling)
      const blockedDel = await request(baseUrl, `/api/rooms/${createdRoomId}`, {
        method: 'DELETE',
        token: adminToken,
      });
      assert.strictEqual(blockedDel.status, 409);

      await request(baseUrl, `/api/bookings/${empBookingId}`, {
        method: 'DELETE',
        token: adminToken,
      });

      const delRoomRes = await request(baseUrl, `/api/rooms/${createdRoomId}`, {
        method: 'DELETE',
        token: adminToken,
      });
      assert.strictEqual(delRoomRes.status, 200);
    });

    const failed = results.filter((r) => !r.passed);
    console.log(
      `\nSummary: ${results.length - failed.length}/${results.length} Phase 1 & 2 tests passed.`
    );
    if (failed.length > 0) process.exitCode = 1;
  } finally {
    await Promise.all([
      Booking.deleteMany({}).catch(() => {}),
      BookingLock.deleteMany({}).catch(() => {}),
      Notification.deleteMany({}).catch(() => {}),
      BookingPolicy.deleteMany({}).catch(() => {}),
      User.deleteMany({}).catch(() => {}),
    ]);
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await mongoose.connection.close().catch(() => {});
  }
}

runPhaseTests();

