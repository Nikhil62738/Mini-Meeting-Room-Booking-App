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
const {
  getSentEmailsLog,
  clearSentEmailsLog,
} = require('../utils/emailService');
const { getSentSmsLog, clearSentSmsLog } = require('../utils/smsService');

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

function waitForEvent(socket, eventName, timeoutMs = 4000) {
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

function getFutureDate(daysAhead = 5) {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysAhead);
  return dt.toISOString().slice(0, 10);
}

async function runTests() {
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

    console.log(`\nRunning Password Policy, Team Invites, Admin Overlap Audit & WebRTC Tests on ${baseUrl}\n`);

    const [emp1Login, emp2Login, mgrLogin, admLogin] = await Promise.all([
      request(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: 'employee@roomflow.com',
          password: process.env.DEFAULT_EMPLOYEE_PASSWORD || 'Employee@123',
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

    const emp1Token = emp1Login.body.data.token;
    const emp1Id = emp1Login.body.data.user.id;
    const emp2Token = emp2Login.body.data.token;
    const mgrToken = mgrLogin.body.data.token;
    const admToken = admLogin.body.data.token;

    // Give Employee 1 a phone number so Brevo SMS invitation fires
    await request(baseUrl, '/api/auth/profile', {
      method: 'PUT',
      token: emp1Token,
      body: JSON.stringify({ phone: '+919876543210' }),
    });

    await test('1. Strong Password Policy enforces 8+ chars with upper, lower, number, and special char', async () => {
      const weakPayloads = [
        { name: 'Weak One', email: 'w1@roomflow.com', password: 'Pass@1' }, // < 8 chars
        { name: 'Weak Two', email: 'w2@roomflow.com', password: 'password@123' }, // no uppercase
        { name: 'Weak Three', email: 'w3@roomflow.com', password: 'PASSWORD@123' }, // no lowercase
        { name: 'Weak Four', email: 'w4@roomflow.com', password: 'Password@abc' }, // no number
        { name: 'Weak Five', email: 'w5@roomflow.com', password: 'Password123' }, // no special char
      ];

      for (const payload of weakPayloads) {
        const res = await request(baseUrl, '/api/auth/register', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        assert.strictEqual(res.status, 400, `Expected 400 for ${payload.password}`);
      }

      const validRes = await request(baseUrl, '/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Strong User',
          email: 'strong@roomflow.com',
          password: 'StrongUser@2026',
        }),
      });
      assert.strictEqual(validRes.status, 201);

      const weakChange = await request(baseUrl, '/api/auth/change-password', {
        method: 'PUT',
        token: validRes.body.data.token,
        body: JSON.stringify({
          currentPassword: 'StrongUser@2026',
          newPassword: 'WeakPassword1',
        }),
      });
      assert.strictEqual(weakChange.status, 400);

      const weakAdminCreate = await request(baseUrl, '/api/users', {
        method: 'POST',
        token: admToken,
        body: JSON.stringify({
          name: 'Weak Admin Target',
          email: 'weakadmin@roomflow.com',
          password: 'Password123',
        }),
      });
      assert.strictEqual(weakAdminCreate.status, 400);
    });

    let meetingRoomId;
    const meetingDate = getFutureDate(4);

    await test('2. Manager schedules team meeting -> Employee gets Date/Time/Venue/Topic notification, Email & SMS', async () => {
      clearSentEmailsLog();
      clearSentSmsLog();

      // Manager fetches team members
      const teamRes = await request(baseUrl, '/api/users/team', {
        token: mgrToken,
      });
      assert.strictEqual(teamRes.status, 200);
      assert.ok(teamRes.body.data.some((u) => u.id === emp1Id));

      const createRes = await request(baseUrl, '/api/bookings', {
        method: 'POST',
        token: mgrToken,
        body: JSON.stringify({
          roomName: 'Board Room',
          bookingDate: meetingDate,
          startTime: '11:00',
          endTime: '12:00',
          purpose: 'Q4 Sprint Architecture Review',
          topic: 'Q4 Sprint Architecture Review',
          isVideoMeeting: true,
          attendeeIds: [emp1Id],
        }),
      });

      assert.strictEqual(createRes.status, 201);
      const booking = createRes.body.data;
      assert.strictEqual(booking.topic, 'Q4 Sprint Architecture Review');
      assert.strictEqual(booking.isVideoMeeting, true);
      assert.ok(booking.venue.includes('Board Room'));
      assert.ok(booking.meetingRoomId);
      meetingRoomId = booking.meetingRoomId;

      // Employee 1 sees the meeting in /api/bookings/my
      const myRes = await request(baseUrl, '/api/bookings/my', {
        token: emp1Token,
      });
      assert.strictEqual(myRes.status, 200);
      assert.ok(myRes.body.data.some((b) => b.id === booking.id));

      // Employee 1 received MEETING_INVITATION in-app notification with date/time/venue/topic
      const notifRes = await request(baseUrl, '/api/notifications', {
        token: emp1Token,
      });
      const inviteNotif = notifRes.body.data.find(
        (n) => n.type === 'MEETING_INVITATION'
      );
      assert.ok(inviteNotif, 'Expected MEETING_INVITATION notification');
      assert.ok(inviteNotif.message.includes(meetingDate));
      assert.ok(inviteNotif.message.includes('Q4 Sprint Architecture Review'));
      assert.ok(inviteNotif.message.includes('Board Room'));

      // Brevo Email and SMS logs captured invitation
      const emails = getSentEmailsLog();
      assert.ok(
        emails.some(
          (e) =>
            e.to === 'employee@roomflow.com' &&
            e.subject.includes('Q4 Sprint Architecture Review')
        ),
        'Expected team invitation email'
      );

      const smsList = getSentSmsLog();
      assert.ok(
        smsList.some(
          (s) => s.to.includes('9876543210') && s.content.includes('Q4 Sprint Architecture Review')
        ),
        'Expected Brevo SMS log entry'
      );
    });

    await test('3. Admin Schedule Cross-Check Audit verifies zero overlaps and blocks non-Admin roles', async () => {
      const empAudit = await request(baseUrl, '/api/bookings/audit-overlaps', {
        token: emp1Token,
      });
      assert.strictEqual(empAudit.status, 403);

      const mgrAudit = await request(baseUrl, '/api/bookings/audit-overlaps', {
        token: mgrToken,
      });
      assert.strictEqual(mgrAudit.status, 403);

      const admAudit = await request(baseUrl, '/api/bookings/audit-overlaps', {
        token: admToken,
      });
      assert.strictEqual(admAudit.status, 200);
      assert.strictEqual(admAudit.body.data.isClean, true);
      assert.strictEqual(admAudit.body.data.overlapCount, 0);
      assert.ok(admAudit.body.data.totalBookingsChecked >= 1);
    });

    await test('4. WebRTC video meeting authorization & Socket.IO peer signaling relay', async () => {
      // Uninvited Employee 2 cannot enter private team call
      const uninvitedRes = await request(
        baseUrl,
        `/api/bookings/meeting/${meetingRoomId}`,
        { token: emp2Token }
      );
      assert.strictEqual(uninvitedRes.status, 403);

      // Invited Employee 1 can load meeting room
      const invitedRes = await request(
        baseUrl,
        `/api/bookings/meeting/${meetingRoomId}`,
        { token: emp1Token }
      );
      assert.strictEqual(invitedRes.status, 200);
      assert.strictEqual(invitedRes.body.data.meetingRoomId, meetingRoomId);

      // Connect two Socket.IO clients and test WebRTC offer/answer/chat signaling
      socketA = ioClient(baseUrl, { transports: ['websocket'] });
      socketB = ioClient(baseUrl, { transports: ['websocket'] });
      await Promise.all([
        waitForEvent(socketA, 'connect'),
        waitForEvent(socketB, 'connect'),
      ]);

      const peersPromiseA = waitForEvent(socketA, 'webrtc:peers');
      socketA.emit('webrtc:join', {
        meetingId: meetingRoomId,
        user: { name: 'Riya Manager', role: 'Manager' },
      });
      const peersA = await peersPromiseA;
      assert.strictEqual(peersA.peers.length, 0);

      const userJoinedOnA = waitForEvent(socketA, 'webrtc:user-joined');
      const peersPromiseB = waitForEvent(socketB, 'webrtc:peers');
      socketB.emit('webrtc:join', {
        meetingId: meetingRoomId,
        user: { name: 'Aarav Employee', role: 'Employee' },
      });

      const [joinedPayload, peersB] = await Promise.all([
        userJoinedOnA,
        peersPromiseB,
      ]);
      assert.strictEqual(peersB.peers.length, 1);
      assert.strictEqual(joinedPayload.user.name, 'Aarav Employee');

      // Offer relay from B -> A
      const offerOnA = waitForEvent(socketA, 'webrtc:offer');
      socketB.emit('webrtc:offer', {
        meetingId: meetingRoomId,
        targetSocketId: peersB.peers[0].socketId,
        offer: { type: 'offer', sdp: 'v=0-mock-sdp' },
      });
      const relayedOffer = await offerOnA;
      assert.strictEqual(relayedOffer.offer.sdp, 'v=0-mock-sdp');

      // Chat relay in room
      const chatOnB = waitForEvent(socketB, 'webrtc:chat');
      socketA.emit('webrtc:chat', {
        meetingId: meetingRoomId,
        message: 'Joining screen share now',
        senderName: 'Riya Manager',
      });
      const chatMsg = await chatOnB;
      assert.strictEqual(chatMsg.message, 'Joining screen share now');
    });
  } finally {
    if (socketA) socketA.disconnect();
    if (socketB) socketB.disconnect();
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await mongoose.connection.close();
  }

  const passed = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passed}/${results.length} tests passed\n`);
  if (passed !== results.length) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
