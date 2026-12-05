const BookingPolicy = require('../models/BookingPolicy');
const Booking = require('../models/Booking');
const Room = require('../models/Room');
const User = require('../models/User');
const { normalizeTime, timeToMinutes, getCurrentDateTimeInZone } = require('../utils/timeUtils');

/**
 * GET /api/policies
 */
async function getPolicies(_req, res, next) {
  try {
    const policy = await BookingPolicy.getActivePolicy();
    return res.status(200).json({
      success: true,
      message: 'Booking policies fetched successfully',
      data: policy.toJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PUT /api/policies (Admin only)
 */
async function updatePolicies(req, res, next) {
  try {
    const policy = await BookingPolicy.getActivePolicy();
    const {
      minBookingDurationMinutes,
      maxBookingDurationMinutes,
      maxDailyBookingHoursPerEmployee,
      maxAdvanceBookingDays,
      requireApprovalForBookings,
      requireApprovalForHighPriority,
      allowSameDayBooking,
      allowRecurringBookings,
      maxRecurringOccurrences,
      workingHoursStart,
      workingHoursEnd,
      maxActiveBookingsPerUser,
    } = req.body;

    if (minBookingDurationMinutes !== undefined) {
      const val = Number(minBookingDurationMinutes);
      if (Number.isNaN(val) || val < 5 || val > 240) {
        return res.status(400).json({
          success: false,
          message: 'Minimum booking duration must be between 5 and 240 minutes.',
        });
      }
      policy.minBookingDurationMinutes = val;
    }

    if (maxBookingDurationMinutes !== undefined) {
      const val = Number(maxBookingDurationMinutes);
      if (Number.isNaN(val) || val < 15 || val > 1440) {
        return res.status(400).json({
          success: false,
          message: 'Maximum booking duration must be between 15 and 1440 minutes.',
        });
      }
      policy.maxBookingDurationMinutes = val;
    }

    if (policy.minBookingDurationMinutes > policy.maxBookingDurationMinutes) {
      return res.status(400).json({
        success: false,
        message: 'Minimum booking duration cannot exceed maximum booking duration.',
      });
    }

    if (maxDailyBookingHoursPerEmployee !== undefined) {
      const val = Number(maxDailyBookingHoursPerEmployee);
      if (Number.isNaN(val) || val < 1 || val > 24) {
        return res.status(400).json({
          success: false,
          message: 'Maximum daily booking hours per employee must be between 1 and 24.',
        });
      }
      policy.maxDailyBookingHoursPerEmployee = val;
    }

    if (maxAdvanceBookingDays !== undefined) {
      const val = Number(maxAdvanceBookingDays);
      if (Number.isNaN(val) || val < 1 || val > 365) {
        return res.status(400).json({
          success: false,
          message: 'Advance booking window must be between 1 and 365 days.',
        });
      }
      policy.maxAdvanceBookingDays = val;
    }

    if (maxRecurringOccurrences !== undefined) {
      const val = Number(maxRecurringOccurrences);
      if (Number.isNaN(val) || val < 2 || val > 60) {
        return res.status(400).json({
          success: false,
          message: 'Max recurring occurrences must be between 2 and 60.',
        });
      }
      policy.maxRecurringOccurrences = val;
    }

    if (maxActiveBookingsPerUser !== undefined) {
      const val = Number(maxActiveBookingsPerUser);
      if (Number.isNaN(val) || val < 1 || val > 200) {
        return res.status(400).json({
          success: false,
          message: 'Max active bookings per user must be between 1 and 200.',
        });
      }
      policy.maxActiveBookingsPerUser = val;
    }

    if (requireApprovalForBookings !== undefined) {
      policy.requireApprovalForBookings = Boolean(requireApprovalForBookings);
    }

    if (requireApprovalForHighPriority !== undefined) {
      policy.requireApprovalForHighPriority = Boolean(requireApprovalForHighPriority);
    }

    if (allowSameDayBooking !== undefined) {
      policy.allowSameDayBooking = Boolean(allowSameDayBooking);
    }

    if (allowRecurringBookings !== undefined) {
      policy.allowRecurringBookings = Boolean(allowRecurringBookings);
    }

    const nextStart =
      workingHoursStart !== undefined
        ? normalizeTime(String(workingHoursStart), { allow24End: false })
        : policy.workingHoursStart;
    const nextEnd =
      workingHoursEnd !== undefined
        ? normalizeTime(String(workingHoursEnd), { allow24End: true })
        : policy.workingHoursEnd;

    if (!nextStart || !nextEnd) {
      return res.status(400).json({
        success: false,
        message: 'Invalid working hours format. Use HH:mm.',
      });
    }

    if (timeToMinutes(nextEnd) <= timeToMinutes(nextStart)) {
      return res.status(400).json({
        success: false,
        message: 'Working hours end must be later than working hours start.',
      });
    }

    policy.workingHoursStart = nextStart;
    policy.workingHoursEnd = nextEnd;
    policy.updatedBy = req.user._id;

    await policy.save();

    return res.status(200).json({
      success: true,
      message: 'Booking policies updated successfully',
      data: policy.toJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/analytics (Admin only)
 */
async function getAnalytics(_req, res, next) {
  try {
    const current = getCurrentDateTimeInZone();

    const [
      totalBookings,
      todaysBookings,
      totalRooms,
      activeRooms,
      totalUsers,
      bookingsByRoom,
      bookingsByApproval,
      bookingsByDepartment,
      topOrganizers,
      hourlyBreakdown,
    ] = await Promise.all([
      Booking.countDocuments(),
      Booking.countDocuments({ bookingDate: current.date }),
      Room.countDocuments(),
      Room.countDocuments({ isActive: true, availabilityStatus: 'Available' }),
      User.countDocuments(),
      Booking.aggregate([
        {
          $group: {
            _id: '$roomName',
            totalBookings: { $sum: 1 },
            totalMinutes: { $sum: { $subtract: ['$endMinutes', '$startMinutes'] } },
          },
        },
        { $sort: { totalBookings: -1 } },
      ]),
      Booking.aggregate([
        {
          $group: {
            _id: { $ifNull: ['$approvalStatus', 'Approved'] },
            count: { $sum: 1 },
          },
        },
      ]),
      Booking.aggregate([
        {
          $group: {
            _id: { $ifNull: ['$department', 'General'] },
            count: { $sum: 1 },
          },
        },
        { $sort: { count: -1 } },
      ]),
      Booking.aggregate([
        {
          $group: {
            _id: '$userName',
            bookings: { $sum: 1 },
          },
        },
        { $sort: { bookings: -1 } },
        { $limit: 5 },
      ]),
      Booking.aggregate([
        {
          $project: {
            startHour: { $floor: { $divide: ['$startMinutes', 60] } },
          },
        },
        {
          $group: {
            _id: '$startHour',
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

    return res.status(200).json({
      success: true,
      message: 'Analytics fetched successfully',
      data: {
        summary: {
          totalBookings,
          todaysBookings,
          totalRooms,
          activeRooms,
          totalUsers,
        },
        bookingsByRoom: bookingsByRoom.map((r) => ({
          roomName: r._id,
          totalBookings: r.totalBookings,
          totalHours: Number((r.totalMinutes / 60).toFixed(1)),
        })),
        bookingsByApproval: bookingsByApproval.map((s) => ({
          status: s._id,
          count: s.count,
        })),
        bookingsByDepartment: bookingsByDepartment.map((d) => ({
          department: d._id,
          count: d.count,
        })),
        topOrganizers: topOrganizers.map((u) => ({
          userName: u._id,
          bookings: u.bookings,
        })),
        peakHours: hourlyBreakdown.map((h) => ({
          hour: `${String(h._id).padStart(2, '0')}:00`,
          count: h.count,
        })),
      },
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getPolicies,
  updatePolicies,
  getAnalytics,
};

