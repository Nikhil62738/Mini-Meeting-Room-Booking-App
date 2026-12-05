const express = require('express');
const {
  getPolicies,
  updatePolicies,
} = require('../controllers/policyController');
const { authenticate, authorize } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/', authenticate, getPolicies);
router.put('/', authenticate, authorize('Admin'), updatePolicies);

module.exports = router;

