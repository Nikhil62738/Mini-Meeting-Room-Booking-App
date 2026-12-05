const mongoose = require('mongoose');

/**
 * Distributed per-room-and-date mutex lock collection.
 * Serializes concurrent booking creation requests targeting the exact same
 * (roomName, bookingDate) pair so overlap checks + inserts are race-free
 * across both standalone MongoDB and replica-set deployments.
 */
const bookingLockSchema = new mongoose.Schema(
  {
    _id: {
      type: String, // Format: `${roomName}::${bookingDate}`
      required: true,
    },
    lockToken: {
      type: String,
      required: true,
    },
    lockedUntil: {
      type: Date,
      required: true,
    },
  },
  {
    versionKey: false,
  }
);

// Safeguard TTL cleanup if a process crashes before releasing a lock
bookingLockSchema.index({ lockedUntil: 1 }, { expireAfterSeconds: 0 });

const BookingLock = mongoose.model('BookingLock', bookingLockSchema);

module.exports = BookingLock;

