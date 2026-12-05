const { Server } = require('socket.io');

let io = null;

/**
 * Initializes Socket.IO on the shared HTTP server and manages room subscriptions.
 */
function initSocket(httpServer, allowedOrigins = ['http://localhost:5173','https://miniroombooking.netlify.app']) {
  io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (
          !origin ||
          allowedOrigins.includes('*') ||
          allowedOrigins.includes(origin)
        ) {
          return callback(null, true);
        }
        return callback(new Error('Not allowed by CORS policy'));
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      credentials: true,
    },
  });

  io.on('connection', (socket) => {
    // Global workspace room for dashboard, bookings list, and calendar updates
    socket.join('workspace:all');

    socket.on('join:user', (userId) => {
      if (userId) {
        socket.join(`user:${String(userId)}`);
      }
    });

    socket.on('join:room', ({ roomName, date } = {}) => {
      if (roomName) {
        socket.join(`room:${roomName}`);
        if (date) {
          socket.join(`room:${roomName}:${date}`);
        }
      }
    });

    socket.on('leave:room', ({ roomName, date } = {}) => {
      if (roomName) {
        socket.leave(`room:${roomName}`);
        if (date) {
          socket.leave(`room:${roomName}:${date}`);
        }
      }
    });

    // --- WebRTC Video Conference Signaling ---
    socket.data.webrtcRooms = new Set();

    socket.on('webrtc:join', async ({ meetingId, user } = {}) => {
      if (!meetingId) return;
      const roomKey = `webrtc:${meetingId}`;
      socket.data.webrtcUser = user || { name: 'Guest' };
      socket.data.webrtcRooms.add(roomKey);

      const existingSockets = await io.in(roomKey).fetchSockets();
      const peers = existingSockets
        .filter((s) => s.id !== socket.id)
        .map((s) => ({
          socketId: s.id,
          user: s.data.webrtcUser || { name: 'Participant' },
        }));

      socket.join(roomKey);
      socket.emit('webrtc:peers', { meetingId, peers });
      socket.to(roomKey).emit('webrtc:user-joined', {
        meetingId,
        socketId: socket.id,
        user: socket.data.webrtcUser,
      });
    });

    socket.on('webrtc:offer', ({ meetingId, targetSocketId, offer } = {}) => {
      if (!targetSocketId || !offer) return;
      io.to(targetSocketId).emit('webrtc:offer', {
        meetingId,
        fromSocketId: socket.id,
        user: socket.data.webrtcUser,
        offer,
      });
    });

    socket.on('webrtc:answer', ({ meetingId, targetSocketId, answer } = {}) => {
      if (!targetSocketId || !answer) return;
      io.to(targetSocketId).emit('webrtc:answer', {
        meetingId,
        fromSocketId: socket.id,
        answer,
      });
    });

    socket.on('webrtc:ice-candidate', ({ meetingId, targetSocketId, candidate } = {}) => {
      if (!targetSocketId || !candidate) return;
      io.to(targetSocketId).emit('webrtc:ice-candidate', {
        meetingId,
        fromSocketId: socket.id,
        candidate,
      });
    });

    socket.on('webrtc:media-state', ({ meetingId, audioEnabled, videoEnabled } = {}) => {
      if (!meetingId) return;
      socket.to(`webrtc:${meetingId}`).emit('webrtc:media-state', {
        socketId: socket.id,
        audioEnabled,
        videoEnabled,
      });
    });

    socket.on('webrtc:chat', ({ meetingId, message, senderName } = {}) => {
      if (!meetingId || !message) return;
      io.to(`webrtc:${meetingId}`).emit('webrtc:chat', {
        id: `${Date.now()}-${socket.id.slice(-4)}`,
        senderName: senderName || socket.data.webrtcUser?.name || 'Participant',
        message: String(message).trim(),
        sentAt: new Date().toISOString(),
      });
    });

    const leaveAllWebRtcRooms = () => {
      for (const roomKey of socket.data.webrtcRooms) {
        socket.to(roomKey).emit('webrtc:user-left', {
          socketId: socket.id,
          user: socket.data.webrtcUser,
        });
        socket.leave(roomKey);
      }
      socket.data.webrtcRooms.clear();
    };

    socket.on('webrtc:leave', () => leaveAllWebRtcRooms());
    socket.on('disconnect', () => leaveAllWebRtcRooms());
  });

  return io;
}

function getIO() {
  return io;
}

function emitBookingCreated({ booking, seriesCount = 1 }) {
  if (!io || !booking) return;
  const payload = {
    booking,
    seriesCount,
    roomName: booking.roomName,
    bookingDate: booking.bookingDate,
    message: `${booking.roomName} booked for ${booking.startTime}–${booking.endTime} on ${booking.bookingDate} by ${booking.userName}.`,
  };
  io.to('workspace:all').emit('booking:created', payload);
  io.to(`room:${booking.roomName}`).emit('room:availability', payload);
  io.to(`room:${booking.roomName}:${booking.bookingDate}`).emit(
    'room:slot-booked',
    payload
  );
}

function emitBookingUpdated({ booking, previousRoomName, previousDate }) {
  if (!io || !booking) return;
  const payload = {
    booking,
    previousRoomName,
    previousDate,
    roomName: booking.roomName,
    bookingDate: booking.bookingDate,
    message: `${booking.roomName} reservation updated to ${booking.bookingDate} (${booking.startTime}–${booking.endTime}).`,
  };
  io.to('workspace:all').emit('booking:updated', payload);
  io.to(`room:${booking.roomName}`).emit('room:availability', payload);
  io.to(`room:${booking.roomName}:${booking.bookingDate}`).emit(
    'room:availability',
    payload
  );
  if (previousRoomName && previousDate) {
    io.to(`room:${previousRoomName}`).emit('room:availability', payload);
    io.to(`room:${previousRoomName}:${previousDate}`).emit(
      'room:availability',
      payload
    );
  }
}

function emitBookingCancelled({ booking, reason }) {
  if (!io || !booking) return;
  const payload = {
    booking,
    bookingId: booking.id || booking._id?.toString(),
    roomName: booking.roomName,
    bookingDate: booking.bookingDate,
    reason: reason || '',
    message: `${booking.roomName} slot (${booking.startTime}–${booking.endTime} on ${booking.bookingDate}) is now available.`,
  };
  io.to('workspace:all').emit('booking:cancelled', payload);
  io.to(`room:${booking.roomName}`).emit('room:availability', payload);
  io.to(`room:${booking.roomName}:${booking.bookingDate}`).emit(
    'room:slot-freed',
    payload
  );
}

function emitBookingReviewed({ booking, status }) {
  if (!io || !booking) return;
  const payload = {
    booking,
    status,
    roomName: booking.roomName,
    bookingDate: booking.bookingDate,
    message: `Booking for ${booking.roomName} (${booking.bookingDate}) was ${status.toLowerCase()}.`,
  };
  io.to('workspace:all').emit('booking:reviewed', payload);
  io.to(`room:${booking.roomName}`).emit('room:availability', payload);
  io.to(`room:${booking.roomName}:${booking.bookingDate}`).emit(
    'room:availability',
    payload
  );
  if (booking.userId) {
    io.to(`user:${booking.userId.toString()}`).emit('booking:reviewed', payload);
  }
}

function emitBookingConflict({ roomName, bookingDate, startTime, endTime, attemptedBy, reason }) {
  if (!io || !roomName || !bookingDate) return;
  const payload = {
    roomName,
    bookingDate,
    startTime,
    endTime,
    attemptedBy,
    reason,
    message: `Booking conflict detected in ${roomName} on ${bookingDate} (${startTime}–${endTime}).`,
  };
  io.to(`room:${roomName}:${bookingDate}`).emit('booking:conflict', payload);
  io.to(`room:${roomName}`).emit('booking:conflict', payload);
}

function emitRoomUpdated({ room, action = 'updated' }) {
  if (!io || !room) return;
  io.to('workspace:all').emit('room:updated', { room, action });
}

function emitUserNotification(userId, notification) {
  if (!io || !userId || !notification) return;
  io.to(`user:${String(userId)}`).emit('notification:new', { notification });
}

module.exports = {
  initSocket,
  getIO,
  emitBookingCreated,
  emitBookingUpdated,
  emitBookingCancelled,
  emitBookingReviewed,
  emitBookingConflict,
  emitRoomUpdated,
  emitUserNotification,
};
