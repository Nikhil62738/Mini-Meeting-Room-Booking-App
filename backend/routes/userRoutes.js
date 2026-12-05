const express = require('express');
const {
  getTeamMembers,
  getUsers,
  createUser,
  updateUser,
  deleteUser,
} = require('../controllers/userController');
const { authenticate, authorize } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/team', authenticate, authorize('Manager', 'Admin'), getTeamMembers);

router.use(authenticate, authorize('Admin'));

router.route('/').get(getUsers).post(createUser);
router.route('/:id').patch(updateUser).delete(deleteUser);

module.exports = router;
