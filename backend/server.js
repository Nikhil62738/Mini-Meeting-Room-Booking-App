require('dotenv').config();
const http = require('http');
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const Room = require('./models/Room');
const User = require('./models/User');
const Booking = require('./models/Booking');
const BookingPolicy = require('./models/BookingPolicy');
const bookingRoutes = require('./routes/bookingRoutes');
const roomRoutes = require('./routes/roomRoutes');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const policyRoutes = require('./routes/policyRoutes');
const { getAnalytics } = require('./controllers/policyController');
const {
  exportBookingsExcel,
  exportBookingsPdf,
} = require('./controllers/exportController');
const { authenticate, authorize } = require('./middleware/authMiddleware');
const { notFoundHandler, errorHandler } = require('./middleware/errorMiddleware');
const {
  securityHeaders,
  sanitizeInputs,
  apiRateLimiter,
  authRateLimiter,
} = require('./middleware/securityMiddleware');
const { initSocket } = require('./utils/socket');
const {
  startReminderScheduler,
  stopReminderScheduler,
} = require('./utils/reminderScheduler');

const app = express();
app.set('trust proxy', 1);

// Configure CORS for single or comma-separated allowed origins
const allowedOrigins = (
  process.env.CORS_ORIGIN ||
  'http://localhost:5173,https://miniroombooking.netlify.app'
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(securityHeaders);
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      const corsErr = new Error('Not allowed by CORS policy');
      corsErr.statusCode = 403;
      return callback(corsErr);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(express.json({ limit: '200kb' }));
app.use(sanitizeInputs);
app.use('/api', apiRateLimiter);

// Health check endpoint
app.get('/api/health', (_req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  res.status(dbReady ? 200 : 503).json({
    success: dbReady,
    message: dbReady ? 'Server is healthy' : 'Database connection unavailable',
    data: {
      status: dbReady ? 'ok' : 'degraded',
      database: dbReady ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    },
  });
});

// API Routes
app.use('/api/auth', authRateLimiter, authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/policies', policyRoutes);
app.get('/api/analytics', authenticate, authorize('Admin'), getAnalytics);
app.get('/api/analytics/export/excel', authenticate, authorize('Admin', 'Manager'), exportBookingsExcel);
app.get('/api/analytics/export/pdf', authenticate, authorize('Admin', 'Manager'), exportBookingsPdf);

// Error Handling Middleware
app.use(notFoundHandler);
app.use(errorHandler);

const PORT = Number(process.env.PORT) || 5000;

async function initializeAppData() {
  try {
    await Booking.collection.dropIndex('unique_exact_room_date_slot');
  } catch {
    // Index does not exist on fresh DBs
  }
  await Promise.all([
    Room.seedDefaults(),
    User.seedDefaults(),
    BookingPolicy.getActivePolicy(),
  ]);

  const rooms = await Room.find().select('_id name').lean();
  await Promise.all(
    rooms.map((room) =>
      Booking.updateMany(
        { roomId: null, roomName: room.name },
        { $set: { roomId: room._id } }
      )
    )
  );
  await Booking.syncIndexes();
}

async function startServer() {
  try {
    await connectDB();
    await initializeAppData();

    const httpServer = http.createServer(app);
    initSocket(httpServer, allowedOrigins);
    startReminderScheduler();

    httpServer.listen(PORT, () => {
      console.log(
        `Server & Socket.IO running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`
      );
    });

    const shutdown = async (signal) => {
      console.log(`${signal} received. Shutting down gracefully...`);
      stopReminderScheduler();
      httpServer.close(async () => {
        await mongoose.connection.close();
        process.exit(0);
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (err) {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer, initializeAppData };
