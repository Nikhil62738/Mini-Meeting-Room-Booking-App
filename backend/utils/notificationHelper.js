const Notification = require('../models/Notification');
const User = require('../models/User');
const { emitUserNotification } = require('./socket');

/**
 * Persists a notification for a specific user (non-fatal if notification write fails).
 */
async function createNotification({ userId, type, title, message, bookingId = null }) {
  if (!userId) return null;
  try {
    const created = await Notification.create({
      userId,
      type,
      title,
      message,
      bookingId,
    });
    emitUserNotification(userId, created.toJSON());
    return created;
  } catch (err) {
    console.error('[Notification Error]', err.message);
    return null;
  }
}

/**
 * Notifies Managers (in the same department or all Managers/Admins) when a booking requires approval.
 */
async function notifyApprovers({ department, title, message, bookingId }) {
  try {
    const query = {
      isActive: true,
      $or: [
        { role: 'Admin' },
        { role: 'Manager', ...(department ? { department } : {}) },
      ],
    };
    const approvers = await User.find(query).select('_id').lean();
    if (approvers.length === 0) return;

    const inserted = await Notification.insertMany(
      approvers.map((approver) => ({
        userId: approver._id,
        type: 'APPROVAL_REQUESTED',
        title,
        message,
        bookingId,
      }))
    );
    for (const item of inserted) {
      emitUserNotification(item.userId, item.toJSON());
    }
  } catch (err) {
    console.error('[Approver Notification Error]', err.message);
  }
}

module.exports = {
  createNotification,
  notifyApprovers,
};

