const mongoose = require('mongoose');
const { computeBookingStatus } = require('../utils/timeUtils');

const APPROVAL_STATUSES = ['Approved', 'Pending', 'Rejected', 'Cancelled'];
const BOOKING_PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'];
const RECURRENCE_FREQUENCIES = ['None', 'Daily', 'Weekly', 'Monthly'];

const bookingSchema = new mongoose.Schema(
  {
    roomName: {
      type: String,
      required: [true, 'Room name is required'],
      trim: true,
      index: true,
    },
    roomId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Room',
      default: null,
    },
    bookingDate: {
      type: String,
      required: [true, 'Booking date is required'],
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Booking date must be in YYYY-MM-DD format'],
      index: true,
    },
    startTime: {
      type: String,
      required: [true, 'Start time is required'],
      match: [/^([01]\d|2[0-3]):[0-5]\d$/, 'Start time must be in HH:mm format'],
    },
    endTime: {
      type: String,
      required: [true, 'End time is required'],
      match: [/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/, 'End time must be in HH:mm format'],
    },
    startMinutes: {
      type: Number,
      required: true,
      min: 0,
      max: 1439,
    },
    endMinutes: {
      type: Number,
      required: true,
      min: 1,
      max: 1440,
    },
    userName: {
      type: String,
      required: [true, 'User name is required'],
      trim: true,
      minlength: [2, 'User name must be at least 2 characters'],
      maxlength: [80, 'User name must not exceed 80 characters'],
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    department: {
      type: String,
      trim: true,
      default: 'General',
    },
    purpose: {
      type: String,
      trim: true,
      default: '',
      maxlength: [200, 'Meeting purpose must not exceed 200 characters'],
    },
    topic: {
      type: String,
      trim: true,
      default: '',
      maxlength: [200, 'Meeting topic must not exceed 200 characters'],
    },
    venue: {
      type: String,
      trim: true,
      default: '',
    },
    attendees: {
      type: [
        {
          userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
          name: { type: String, trim: true },
          email: { type: String, trim: true },
          phone: { type: String, trim: true, default: '' },
          attendanceStatus: { type: String, enum: ['Invited', 'Accepted', 'Declined', 'Present', 'Absent'], default: 'Invited' },
          checkedInAt: { type: Date, default: null },
          checkedInBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        },
      ],
      default: [],
    },
    isVideoMeeting: {
      type: Boolean,
      default: false,
    },
    meetingRoomId: {
      type: String,
      default: null,
      index: true,
    },
    priority: {
      type: String,
      enum: BOOKING_PRIORITIES,
      default: 'Normal',
      index: true,
    },
    isRecurring: {
      type: Boolean,
      default: false,
    },
    recurrenceFrequency: {
      type: String,
      enum: RECURRENCE_FREQUENCIES,
      default: 'None',
    },
    recurrenceGroupId: {
      type: String,
      default: null,
      index: true,
    },
    recurrenceIndex: {
      type: Number,
      default: 1,
    },
    recurrenceTotal: {
      type: Number,
      default: 1,
    },
    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Rejected', 'Cancelled', 'Completed', 'Confirmed'],
      default: 'Approved',
    },
    approvalStatus: {
      type: String,
      enum: APPROVAL_STATUSES,
      default: 'Approved',
      index: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedByName: {
      type: String,
      trim: true,
      default: '',
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: '',
    },
    cancellationReason: {
      type: String,
      trim: true,
      default: '',
    },
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    cancelledByName: {
      type: String,
      trim: true,
      default: '',
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    reminder30Sent: {
      type: Boolean,
      default: false,
      index: true,
    },
    reminder15Sent: {
      type: Boolean,
      default: false,
      index: true,
    },
    checkedInAt: {
      type: Date,
      default: null,
    },
    checkedInBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    checkedInByName: {
      type: String,
      trim: true,
      default: '',
    },
    attendanceStatus: {
      type: String,
      enum: ['Pending', 'Checked-In', 'Completed', 'No-Show'],
      default: 'Pending',
      index: true,
    },
    qrNonce: {
      type: String,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    completedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    completedByName: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform: (_doc, ret) => {
        ret.id = ret._id.toString();
        ret.approvalStatus = ret.approvalStatus || 'Approved';
        ret.priority = ret.priority || 'Normal';
        ret.topic = ret.topic || ret.purpose || '';
        ret.purpose = ret.purpose || ret.topic || '';
        ret.venue = ret.venue || ret.roomName;

        const timeLifecycle = computeBookingStatus(
          ret.bookingDate,
          ret.startMinutes,
          ret.endMinutes
        );
        ret.liveState = timeLifecycle;

        if (ret.approvalStatus === 'Cancelled') {
          ret.bookingStatus = 'Cancelled';
        } else if (ret.approvalStatus === 'Rejected') {
          ret.bookingStatus = 'Rejected';
        } else if (ret.approvalStatus === 'Pending') {
          ret.bookingStatus = 'Pending';
        } else if (ret.completedAt || timeLifecycle === 'Completed') {
          ret.bookingStatus = 'Completed';
        } else {
          ret.bookingStatus = 'Approved';
        }

        ret.attendanceStatus = ret.attendanceStatus || 'Pending';

        delete ret.__v;
        return ret;
      },
    },
    toObject: { virtuals: true },
  }
);

bookingSchema.index({ roomId: 1, bookingDate: 1, startMinutes: 1, endMinutes: 1 });
bookingSchema.index({ bookingDate: 1, startMinutes: 1 });
bookingSchema.index({ userId: 1, bookingDate: 1 });
bookingSchema.index({ bookingDate: 1, approvalStatus: 1, reminder30Sent: 1, reminder15Sent: 1 });

// Partial unique index only over active (Approved/Pending) bookings so Rejected/Cancelled slots can be rebooked
bookingSchema.index(
  { roomId: 1, bookingDate: 1, startMinutes: 1, endMinutes: 1 },
  {
    unique: true,
    name: 'unique_active_room_date_slot',
    partialFilterExpression: {
      approvalStatus: { $in: ['Approved', 'Pending'] },
      roomId: { $type: 'objectId' },
    },
  }
);

const Booking = mongoose.model('Booking', bookingSchema);

module.exports = Booking;
module.exports.APPROVAL_STATUSES = APPROVAL_STATUSES;
module.exports.BOOKING_PRIORITIES = BOOKING_PRIORITIES;
module.exports.RECURRENCE_FREQUENCIES = RECURRENCE_FREQUENCIES;
