const Room = require('../models/Room');
const Booking = require('../models/Booking');
const { ROOM_FACILITIES, ROOM_STATUSES } = require('../config/rooms');
const { normalizeDate, getCurrentDateTimeInZone } = require('../utils/timeUtils');
const { validateObjectId } = require('../utils/bookingValidation');
const { emitRoomUpdated } = require('../utils/socket');

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function normalizeFacilitiesInput(facilities) {
  if (!Array.isArray(facilities)) return [];
  const canonicalMap = new Map(
    ROOM_FACILITIES.map((f) => [f.toLowerCase(), f])
  );
  const cleaned = [];
  for (const item of facilities) {
    const trimmed = String(item || '').trim();
    if (!trimmed) continue;
    const match = canonicalMap.get(trimmed.toLowerCase()) || trimmed;
    if (!cleaned.includes(match)) cleaned.push(match);
  }
  return cleaned;
}

/**
 * GET /api/rooms
 * Supports ?date=YYYY-MM-DD, ?search=, ?minCapacity=, ?facilities=a,b, ?floor=, ?status=, ?includeInactive=true
 */
async function getRooms(req, res, next) {
  try {
    const current = getCurrentDateTimeInZone();
    let targetDate = current.date;

    if (req.query.date) {
      const normalized = normalizeDate(String(req.query.date));
      if (!normalized) {
        return res.status(400).json({
          success: false,
          message: 'Invalid date query parameter. Use YYYY-MM-DD format.',
        });
      }
      targetDate = normalized;
    }

    const roomFilter = {};
    const includeInactive =
      req.query.includeInactive === 'true' &&
      req.user &&
      ['Admin', 'Manager'].includes(req.user.role);

    if (!includeInactive) {
      roomFilter.isActive = true;
    }

    if (req.query.status && ROOM_STATUSES.includes(req.query.status)) {
      roomFilter.availabilityStatus = req.query.status;
    }

    if (req.query.minCapacity !== undefined && req.query.minCapacity !== '') {
      const minCap = Number(req.query.minCapacity);
      if (Number.isNaN(minCap) || minCap < 1) {
        return res.status(400).json({
          success: false,
          message: 'minCapacity must be a positive number.',
        });
      }
      roomFilter.capacity = { $gte: minCap };
    }

    if (req.query.floor && String(req.query.floor).trim()) {
      roomFilter.floor = {
        $regex: escapeRegex(String(req.query.floor).trim()),
        $options: 'i',
      };
    }

    if (req.query.facilities && String(req.query.facilities).trim()) {
      const requestedFacilities = String(req.query.facilities)
        .split(',')
        .map((f) => f.trim())
        .filter(Boolean);
      if (requestedFacilities.length > 0) {
        roomFilter.facilities = { $all: requestedFacilities };
      }
    }

    if (req.query.search && String(req.query.search).trim()) {
      const q = escapeRegex(String(req.query.search).trim());
      roomFilter.$or = [
        { name: { $regex: q, $options: 'i' } },
        { roomNumber: { $regex: q, $options: 'i' } },
        { location: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } },
        { floor: { $regex: q, $options: 'i' } },
      ];
    }

    const [rooms, dayBookings] = await Promise.all([
      Room.find(roomFilter).sort({ name: 1 }),
      Booking.find({
        bookingDate: targetDate,
        approvalStatus: { $in: ['Approved', 'Pending'] },
      })
        .sort({ startMinutes: 1 })
        .lean(),
    ]);

    const bookingsByRoom = new Map();
    for (const booking of dayBookings) {
      if (!bookingsByRoom.has(booking.roomName)) {
        bookingsByRoom.set(booking.roomName, []);
      }
      bookingsByRoom.get(booking.roomName).push({
        id: booking._id.toString(),
        startTime: booking.startTime,
        endTime: booking.endTime,
        startMinutes: booking.startMinutes,
        endMinutes: booking.endMinutes,
        userName: booking.userName,
        approvalStatus: booking.approvalStatus || 'Approved',
      });
    }

    const enrichedRooms = rooms.map((roomDoc) => {
      const room = roomDoc.toJSON();
      const slots = bookingsByRoom.get(room.name) || [];
      const isOccupiedNow =
        targetDate === current.date &&
        slots.some(
          (slot) =>
            slot.startMinutes <= current.minutes && current.minutes < slot.endMinutes
        );

      return {
        ...room,
        date: targetDate,
        bookedSlots: slots,
        bookingsCount: slots.length,
        isOccupiedNow,
      };
    });

    return res.status(200).json({
      success: true,
      message: 'Rooms fetched successfully',
      count: enrichedRooms.length,
      availableFacilities: ROOM_FACILITIES,
      data: enrichedRooms,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/rooms/:id
 * Fetches complete room details plus upcoming reservations for that room.
 */
async function getRoomById(req, res, next) {
  try {
    const { id } = req.params;
    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid room ID format.',
      });
    }

    const room = await Room.findById(id);
    if (!room) {
      return res.status(404).json({
        success: false,
        message: 'Meeting room not found.',
      });
    }

    const current = getCurrentDateTimeInZone();
    const upcomingBookings = await Booking.find({
      roomName: room.name,
      bookingDate: { $gte: current.date },
      approvalStatus: { $in: ['Approved', 'Pending'] },
    })
      .sort({ bookingDate: 1, startMinutes: 1 })
      .limit(10);

    return res.status(200).json({
      success: true,
      message: 'Room details fetched successfully',
      data: {
        ...room.toJSON(),
        upcomingBookings: upcomingBookings.map((b) => b.toJSON()),
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/rooms (Admin only)
 */
async function createRoom(req, res, next) {
  try {
    const {
      name,
      roomNumber,
      location,
      capacity,
      floor,
      description,
      facilities,
      availabilityStatus,
      imageUrl,
      accentColor,
    } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Room name is required.',
      });
    }

    const capNum = Number(capacity);
    if (Number.isNaN(capNum) || capNum < 1) {
      return res.status(400).json({
        success: false,
        message: 'Valid room capacity (at least 1) is required.',
      });
    }

    const trimmedName = String(name).trim();
    const existing = await Room.findOne({
      name: { $regex: `^${escapeRegex(trimmedName)}$`, $options: 'i' },
    });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: `A room named "${existing.name}" already exists.`,
      });
    }

    const status = ROOM_STATUSES.includes(availabilityStatus)
      ? availabilityStatus
      : 'Available';
    const normalizedFacilities = normalizeFacilitiesInput(facilities);

    const room = await Room.create({
      name: trimmedName,
      roomNumber: roomNumber ? String(roomNumber).trim() : '',
      location: location ? String(location).trim() : 'Main Building',
      capacity: capNum,
      floor: floor ? String(floor).trim() : 'Floor 1',
      description: description ? String(description).trim() : '',
      facilities: normalizedFacilities,
      amenities: normalizedFacilities,
      availabilityStatus: status,
      isActive: status !== 'Inactive',
      imageUrl: imageUrl ? String(imageUrl).trim() : '',
      accentColor: accentColor || 'indigo',
    });

    const roomJson = room.toJSON();
    emitRoomUpdated({ room: roomJson, action: 'created' });

    return res.status(201).json({
      success: true,
      message: 'Meeting room created successfully',
      data: roomJson,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PUT /api/rooms/:id (Admin only)
 */
async function updateRoom(req, res, next) {
  try {
    const { id } = req.params;
    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid room ID format.',
      });
    }

    const room = await Room.findById(id);
    if (!room) {
      return res.status(404).json({
        success: false,
        message: 'Meeting room not found.',
      });
    }

    const previousName = room.name;
    const {
      name,
      roomNumber,
      location,
      capacity,
      floor,
      description,
      facilities,
      availabilityStatus,
      isActive,
      imageUrl,
      accentColor,
    } = req.body;

    if (name !== undefined) {
      const trimmedName = String(name).trim();
      if (!trimmedName) {
        return res.status(400).json({
          success: false,
          message: 'Room name cannot be empty.',
        });
      }
      if (trimmedName.toLowerCase() !== previousName.toLowerCase()) {
        const duplicate = await Room.findOne({
          _id: { $ne: id },
          name: { $regex: `^${escapeRegex(trimmedName)}$`, $options: 'i' },
        });
        if (duplicate) {
          return res.status(409).json({
            success: false,
            message: `A room named "${duplicate.name}" already exists.`,
          });
        }
      }
      room.name = trimmedName;
    }

    if (capacity !== undefined) {
      const capNum = Number(capacity);
      if (Number.isNaN(capNum) || capNum < 1) {
        return res.status(400).json({
          success: false,
          message: 'Capacity must be at least 1.',
        });
      }
      room.capacity = capNum;
    }

    if (roomNumber !== undefined) room.roomNumber = String(roomNumber).trim();
    if (location !== undefined) room.location = String(location).trim();
    if (floor !== undefined) room.floor = String(floor).trim();
    if (description !== undefined) room.description = String(description).trim();
    if (imageUrl !== undefined) room.imageUrl = String(imageUrl).trim();
    if (accentColor !== undefined) room.accentColor = String(accentColor).trim();

    if (facilities !== undefined) {
      const normalizedFacilities = normalizeFacilitiesInput(facilities);
      room.facilities = normalizedFacilities;
      room.amenities = normalizedFacilities;
    }

    if (availabilityStatus !== undefined) {
      if (!ROOM_STATUSES.includes(availabilityStatus)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status. Allowed values: ${ROOM_STATUSES.join(', ')}.`,
        });
      }
      room.availabilityStatus = availabilityStatus;
      room.isActive = availabilityStatus !== 'Inactive';
    } else if (isActive !== undefined) {
      room.isActive = Boolean(isActive);
      room.availabilityStatus = room.isActive ? 'Available' : 'Inactive';
    }

    await room.save();

    // Keep existing booking records synchronized if a room was renamed
    if (room.name !== previousName) {
      await Booking.updateMany(
        { roomName: previousName },
        { $set: { roomName: room.name, roomId: room._id } }
      );
    }

    const roomJson = room.toJSON();
    emitRoomUpdated({ room: roomJson, action: 'updated' });

    return res.status(200).json({
      success: true,
      message: 'Meeting room updated successfully',
      data: roomJson,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/rooms/:id/status (Admin only)
 */
async function updateRoomStatus(req, res, next) {
  try {
    const { id } = req.params;
    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid room ID format.',
      });
    }

    const room = await Room.findById(id);
    if (!room) {
      return res.status(404).json({
        success: false,
        message: 'Meeting room not found.',
      });
    }

    const { availabilityStatus, isActive } = req.body;
    if (availabilityStatus !== undefined) {
      if (!ROOM_STATUSES.includes(availabilityStatus)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status. Allowed values: ${ROOM_STATUSES.join(', ')}.`,
        });
      }
      room.availabilityStatus = availabilityStatus;
      room.isActive = availabilityStatus !== 'Inactive';
    } else if (isActive !== undefined) {
      room.isActive = Boolean(isActive);
      room.availabilityStatus = room.isActive ? 'Available' : 'Inactive';
    } else {
      room.isActive = !room.isActive;
      room.availabilityStatus = room.isActive ? 'Available' : 'Inactive';
    }

    await room.save();

    const roomJson = room.toJSON();
    emitRoomUpdated({ room: roomJson, action: 'status' });

    return res.status(200).json({
      success: true,
      message: `Room "${room.name}" status updated to ${room.availabilityStatus}`,
      data: roomJson,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/rooms/:id (Admin only)
 */
async function deleteRoom(req, res, next) {
  try {
    const { id } = req.params;
    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid room ID format.',
      });
    }

    const room = await Room.findById(id);
    if (!room) {
      return res.status(404).json({
        success: false,
        message: 'Meeting room not found.',
      });
    }

    const current = getCurrentDateTimeInZone();
    const upcomingCount = await Booking.countDocuments({
      roomName: room.name,
      bookingDate: { $gte: current.date },
      approvalStatus: { $in: ['Approved', 'Pending'] },
    });

    if (upcomingCount > 0 && req.query.force !== 'true') {
      return res.status(409).json({
        success: false,
        message: `Cannot delete "${room.name}" because it has ${upcomingCount} upcoming booking(s). Deactivate the room or cancel its bookings first.`,
      });
    }

    await Room.findByIdAndDelete(id);
    const roomJson = room.toJSON();
    emitRoomUpdated({ room: roomJson, action: 'deleted' });

    return res.status(200).json({
      success: true,
      message: `Meeting room "${room.name}" deleted successfully`,
      data: roomJson,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getRooms,
  getRoomById,
  createRoom,
  updateRoom,
  updateRoomStatus,
  deleteRoom,
};
