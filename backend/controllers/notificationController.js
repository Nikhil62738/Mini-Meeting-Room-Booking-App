const Notification = require('../models/Notification');
const { validateObjectId } = require('../utils/bookingValidation');

/**
 * GET /api/notifications
 * Supports optional ?page=1&limit=20&unreadOnly=true
 */
async function getMyNotifications(req, res, next) {
  try {
    const filter = { userId: req.user._id };
    if (req.query.unreadOnly === 'true') {
      filter.isRead = false;
    }

    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));

    const query = Notification.find(filter).sort({ createdAt: -1 });
    if (hasPagination) {
      query.skip((page - 1) * limit).limit(limit);
    } else {
      query.limit(30);
    }

    const [notifications, total, unreadCount] = await Promise.all([
      query,
      Notification.countDocuments(filter),
      Notification.countDocuments({ userId: req.user._id, isRead: false }),
    ]);

    return res.status(200).json({
      success: true,
      message: 'Notifications fetched successfully',
      unreadCount,
      total,
      page,
      limit,
      totalPages: hasPagination ? Math.max(1, Math.ceil(total / limit)) : 1,
      data: notifications.map((n) => n.toJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/notifications/:id/read
 */
async function markNotificationRead(req, res, next) {
  try {
    const { id } = req.params;
    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid notification ID format.',
      });
    }

    const notification = await Notification.findOneAndUpdate(
      { _id: id, userId: req.user._id },
      { $set: { isRead: true } },
      { new: true }
    );

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: 'Notification not found.',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Notification marked as read',
      data: notification.toJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/notifications/read-all
 */
async function markAllNotificationsRead(req, res, next) {
  try {
    await Notification.updateMany(
      { userId: req.user._id, isRead: false },
      { $set: { isRead: true } }
    );

    return res.status(200).json({
      success: true,
      message: 'All notifications marked as read',
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getMyNotifications,
  markNotificationRead,
  markAllNotificationsRead,
};
