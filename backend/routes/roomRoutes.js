const express = require('express');
const {
  getRooms,
  getRoomById,
  createRoom,
  updateRoom,
  updateRoomStatus,
  deleteRoom,
} = require('../controllers/roomController');
const {
  authenticate,
  optionalAuthenticate,
  authorize,
} = require('../middleware/authMiddleware');

const router = express.Router();

router
  .route('/')
  .get(optionalAuthenticate, getRooms)
  .post(authenticate, authorize('Admin'), createRoom);

router
  .route('/:id')
  .get(optionalAuthenticate, getRoomById)
  .put(authenticate, authorize('Admin'), updateRoom)
  .delete(authenticate, authorize('Admin'), deleteRoom);

router.patch('/:id/status', authenticate, authorize('Admin'), updateRoomStatus);

module.exports = router;
