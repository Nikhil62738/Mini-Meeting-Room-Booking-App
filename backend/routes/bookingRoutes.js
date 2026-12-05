const express = require('express');
const {
  createBooking,
  getAllBookings,
  getMyBookings,
  getTeamBookings,
  getBookingHistory,
  getSingleBookingHistory,
  getBookingById,
  updateBooking,
  approveBooking,
  rejectBooking,
  cancelBookingWithReason,
  cancelBooking,
  getBookingQrToken,
  verifyBookingQr,
  completeBooking,
  getAttendanceReport,
  auditScheduleOverlaps,
  getVideoMeetingRoom,
} = require('../controllers/bookingController');
const {
  exportBookingsExcel,
  exportBookingsPdf,
} = require('../controllers/exportController');
const {
  createBookingRules,
  handleValidationErrors,
} = require('../utils/bookingValidation');
const {
  authenticate,
  optionalAuthenticate,
  authorize,
} = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/my', authenticate, getMyBookings);
router.get('/team', authenticate, authorize('Manager', 'Admin'), getTeamBookings);
router.get('/attendance', authenticate, authorize('Manager', 'Admin'), getAttendanceReport);
router.get('/audit-overlaps', authenticate, authorize('Admin'), auditScheduleOverlaps);
router.get('/meeting/:meetingRoomId', authenticate, getVideoMeetingRoom);
router.get('/history', authenticate, getBookingHistory);
router.get('/export/excel', authenticate, exportBookingsExcel);
router.get('/export/pdf', authenticate, exportBookingsPdf);
router.post('/verify-qr', authenticate, verifyBookingQr);

router
  .route('/')
  .post(optionalAuthenticate, createBookingRules, handleValidationErrors, createBooking)
  .get(optionalAuthenticate, getAllBookings);

router
  .route('/:id')
  .get(optionalAuthenticate, getBookingById)
  .patch(authenticate, updateBooking)
  .put(authenticate, updateBooking)
  .delete(optionalAuthenticate, cancelBooking);

router.get('/:id/history', authenticate, getSingleBookingHistory);
router.get('/:id/qr', authenticate, getBookingQrToken);
router.patch('/:id/complete', authenticate, completeBooking);
router.patch('/:id/cancel', authenticate, cancelBookingWithReason);
router.patch('/:id/approve', authenticate, authorize('Manager', 'Admin'), approveBooking);
router.patch('/:id/reject', authenticate, authorize('Manager', 'Admin'), rejectBooking);

module.exports = router;
