const crypto = require('crypto');
const BookingLock = require('../models/BookingLock');

const DEFAULT_LOCK_LEASE_MS = 5000;
const DEFAULT_ACQUIRE_TIMEOUT_MS = 4000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function acquireSingleLock(lockKey, lockToken, deadline) {
  while (true) {
    const now = new Date();
    const lockedUntil = new Date(now.getTime() + DEFAULT_LOCK_LEASE_MS);

    try {
      const doc = await BookingLock.findOneAndUpdate(
        {
          _id: lockKey,
          $or: [
            { lockedUntil: { $lte: now } },
            { lockedUntil: { $exists: false } },
          ],
        },
        {
          $set: {
            lockToken,
            lockedUntil,
          },
        },
        {
          upsert: true,
          new: true,
        }
      );

      if (doc && doc.lockToken === lockToken) {
        return true;
      }
    } catch (err) {
      if (err.code !== 11000) {
        throw err;
      }
    }

    if (Date.now() >= deadline) {
      const busyError = new Error(
        'Another booking request for this room and date is currently in progress. Please try again.'
      );
      busyError.statusCode = 503;
      throw busyError;
    }

    await sleep(15 + Math.floor(Math.random() * 25));
  }
}

/**
 * Executes an async operation inside a per-(roomName, bookingDate) distributed
 * MongoDB mutex lock. Prevents race conditions when concurrent requests attempt
 * to book overlapping slots for the same room and date simultaneously.
 */
async function withRoomDateLock(roomName, bookingDate, fn) {
  return withMultiRoomDateLocks(roomName, [bookingDate], fn);
}

/**
 * Acquires distributed locks for multiple (roomName, bookingDate) pairs in
 * deterministic sorted order to prevent deadlocks during recurring series creation
 * or cross-date rescheduling, then executes `fn` and releases all locks.
 */
async function withMultiRoomDateLocks(roomName, bookingDates, fn) {
  const uniqueDates = [...new Set(bookingDates)].sort();
  const lockKeys = uniqueDates.map((d) => `${roomName}::${d}`).sort();
  const lockToken = crypto.randomUUID();
  const deadline = Date.now() + DEFAULT_ACQUIRE_TIMEOUT_MS;
  const acquiredKeys = [];

  try {
    for (const lockKey of lockKeys) {
      await acquireSingleLock(lockKey, lockToken, deadline);
      acquiredKeys.push(lockKey);
    }

    return await fn();
  } finally {
    if (acquiredKeys.length > 0) {
      try {
        await BookingLock.deleteMany({
          _id: { $in: acquiredKeys },
          lockToken,
        });
      } catch (releaseErr) {
        console.error('Failed to release booking locks:', releaseErr.message);
      }
    }
  }
}

module.exports = { withRoomDateLock, withMultiRoomDateLocks };
