const mongoose = require('mongoose');

const bookingPolicySchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'default',
      unique: true,
    },
    minBookingDurationMinutes: {
      type: Number,
      default: 15,
      min: 5,
      max: 240,
    },
    maxBookingDurationMinutes: {
      type: Number,
      default: 480,
      min: 15,
      max: 1440,
    },
    maxDailyBookingHoursPerEmployee: {
      type: Number,
      default: 8,
      min: 1,
      max: 24,
    },
    maxAdvanceBookingDays: {
      type: Number,
      default: 90,
      min: 1,
      max: 365,
    },
    requireApprovalForBookings: {
      type: Boolean,
      default: false,
    },
    requireApprovalForHighPriority: {
      type: Boolean,
      default: false,
    },
    allowSameDayBooking: {
      type: Boolean,
      default: true,
    },
    allowRecurringBookings: {
      type: Boolean,
      default: true,
    },
    maxRecurringOccurrences: {
      type: Number,
      default: 30,
      min: 2,
      max: 60,
    },
    workingHoursStart: {
      type: String,
      default: '00:00',
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },
    workingHoursEnd: {
      type: String,
      default: '24:00',
      match: /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/,
    },
    maxActiveBookingsPerUser: {
      type: Number,
      default: 20,
      min: 1,
      max: 200,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        ret.id = ret._id.toString();
        delete ret.__v;
        return ret;
      },
    },
  }
);

bookingPolicySchema.statics.getActivePolicy = async function getActivePolicy() {
  let policy = await this.findOne({ key: 'default' });
  if (!policy) {
    policy = await this.create({ key: 'default' });
  }
  return policy;
};

const BookingPolicy = mongoose.model('BookingPolicy', bookingPolicySchema);

module.exports = BookingPolicy;
