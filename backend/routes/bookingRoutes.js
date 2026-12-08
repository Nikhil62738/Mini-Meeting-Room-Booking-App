const express = require('express');
const {
  createBooking,
  getAllBookings,
  getMyBookings,
  getMyInvitations,
  updateInvitationStatus,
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
  authorize,
} = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/my', authenticate, getMyBookings);
router.get('/invitations', authenticate, getMyInvitations);
router.patch('/invitations/:id', authenticate, updateInvitationStatus);
router.get('/team', authenticate, authorize('Admin'), getTeamBookings);
router.get('/attendance', authenticate, authorize('Admin'), getAttendanceReport);
router.get('/audit-overlaps', authenticate, authorize('Admin'), auditScheduleOverlaps);
router.get('/meeting/:meetingRoomId', authenticate, getVideoMeetingRoom);
router.get('/history', authenticate, getBookingHistory);
router.get('/export/excel', authenticate, authorize('Admin'), exportBookingsExcel);
router.get('/export/pdf', authenticate, authorize('Admin'), exportBookingsPdf);
router.post('/verify-qr', authenticate, verifyBookingQr);

router
  .route('/')
  .post(authenticate, createBookingRules, handleValidationErrors, createBooking)
  .get(authenticate, getAllBookings);

router
  .route('/:id')
  .get(authenticate, getBookingById)
  .patch(authenticate, updateBooking)
  .put(authenticate, updateBooking)
  .delete(authenticate, cancelBooking);

router.get('/:id/history', authenticate, getSingleBookingHistory);
router.get('/:id/qr', authenticate, getBookingQrToken);
router.patch('/:id/complete', authenticate, completeBooking);
router.patch('/:id/cancel', authenticate, cancelBookingWithReason);
router.patch('/:id/approve', authenticate, authorize('Manager', 'Admin'), approveBooking);
router.patch('/:id/reject', authenticate, authorize('Manager', 'Admin'), rejectBooking);

module.exports = router;
