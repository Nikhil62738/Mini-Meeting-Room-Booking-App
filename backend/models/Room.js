const mongoose = require('mongoose');
const { DEFAULT_ROOMS, ROOM_STATUSES } = require('../config/rooms');

const roomSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Room name is required'],
      unique: true,
      trim: true,
    },
    roomNumber: {
      type: String,
      trim: true,
      default: '',
    },
    location: {
      type: String,
      trim: true,
      default: 'Main Building',
    },
    capacity: {
      type: Number,
      required: [true, 'Room capacity is required'],
      min: [1, 'Capacity must be at least 1'],
      max: [500, 'Capacity cannot exceed 500'],
    },
    floor: {
      type: String,
      trim: true,
      default: 'Floor 1',
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: [600, 'Description must not exceed 600 characters'],
    },
    facilities: {
      type: [String],
      default: [],
    },
    // Backward-compatible mirror of facilities
    amenities: {
      type: [String],
      default: [],
    },
    availabilityStatus: {
      type: String,
      enum: ROOM_STATUSES,
      default: 'Available',
    },
    imageUrl: {
      type: String,
      trim: true,
      default: '',
    },
    accentColor: {
      type: String,
      default: 'indigo',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        ret.id = ret._id.toString();
        ret.facilities =
          Array.isArray(ret.facilities) && ret.facilities.length > 0
            ? ret.facilities
            : ret.amenities || [];
        ret.amenities = ret.facilities;
        delete ret.__v;
        return ret;
      },
    },
  }
);

roomSchema.pre('save', function syncFields(next) {
  if (Array.isArray(this.facilities) && this.facilities.length > 0) {
    this.amenities = [...this.facilities];
  } else if (Array.isArray(this.amenities) && this.amenities.length > 0) {
    this.facilities = [...this.amenities];
  }

  if (this.availabilityStatus === 'Inactive') {
    this.isActive = false;
  } else if (!this.isActive) {
    this.availabilityStatus = 'Inactive';
  }
  next();
});

/**
 * Seeds default rooms when empty and enriches legacy room documents
 * with Phase 2 attributes without overwriting custom edits.
 */
roomSchema.statics.seedDefaults = async function seedDefaults() {
  const count = await this.countDocuments();
  if (count === 0) {
    await this.insertMany(DEFAULT_ROOMS);
    console.log(`Seeded ${DEFAULT_ROOMS.length} default meeting rooms`);
    return;
  }

  for (const def of DEFAULT_ROOMS) {
    const existing = await this.findOne({ name: def.name });
    if (existing && !existing.roomNumber) {
      existing.roomNumber = def.roomNumber;
      existing.location = def.location;
      existing.floor = def.floor;
      existing.description = def.description;
      existing.facilities = def.facilities;
      existing.amenities = def.facilities;
      existing.availabilityStatus = existing.isActive ? 'Available' : 'Inactive';
      existing.imageUrl = def.imageUrl;
      await existing.save();
    }
  }
};

const Room = mongoose.model('Room', roomSchema);

module.exports = Room;
