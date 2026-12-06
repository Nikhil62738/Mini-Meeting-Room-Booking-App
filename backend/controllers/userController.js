const User = require('../models/User');
const { USER_ROLES } = require('../models/User');
const { validateObjectId } = require('../utils/bookingValidation');
const {
  isStrongPassword,
  PASSWORD_POLICY_MESSAGE,
} = require('../utils/passwordValidation');

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * GET /api/users/team (Manager & Admin)
 * Lists active team employees so Managers can assign meeting attendees & notifications.
 */
async function getTeamMembers(req, res, next) {
  try {
    const filter = { isActive: true, role: 'Employee' };
    if (req.user.role === 'Manager') {
      filter.department = req.user.department || '__NO_MANAGER_DEPARTMENT__';
    }
    const members = await User.find(filter)
      .select('name email department jobTitle phone role')
      .sort({ name: 1 });

    return res.status(200).json({
      success: true,
      message: 'Team members fetched successfully',
      count: members.length,
      data: members.map((m) => m.toJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/users (Admin only)
 */
async function getUsers(req, res, next) {
  try {
    const filter = {};
    if (req.query.role && USER_ROLES.includes(req.query.role)) {
      filter.role = req.query.role;
    }
    if (req.query.search && String(req.query.search).trim()) {
      const q = escapeRegex(String(req.query.search).trim());
      filter.$or = [
        { name: { $regex: q, $options: 'i' } },
        { email: { $regex: q, $options: 'i' } },
        { department: { $regex: q, $options: 'i' } },
      ];
    }

    const users = await User.find(filter).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      message: 'Users fetched successfully',
      count: users.length,
      data: users.map((u) => u.toJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/users (Admin only)
 */
async function createUser(req, res, next) {
  try {
    const { name, email, password, role, department, jobTitle, phone } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Name, email, and password are required.',
      });
    }

    if (!isStrongPassword(String(password))) {
      return res.status(400).json({
        success: false,
        message: PASSWORD_POLICY_MESSAGE,
      });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: 'A user with this email already exists.',
      });
    }

    const assignedRole = USER_ROLES.includes(role) ? role : 'Employee';
    const user = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      password: String(password),
      role: assignedRole,
      department: department ? String(department).trim() : 'General',
      jobTitle: jobTitle ? String(jobTitle).trim() : 'Team Member',
      phone: phone ? String(phone).trim() : '',
    });

    return res.status(201).json({
      success: true,
      message: 'User created successfully',
      data: user.toJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/users/:id (Admin only)
 */
async function updateUser(req, res, next) {
  try {
    const { id } = req.params;
    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid user ID format.',
      });
    }

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    const { name, role, department, jobTitle, phone, isActive } = req.body;

    if (role !== undefined) {
      if (!USER_ROLES.includes(role)) {
        return res.status(400).json({
          success: false,
          message: `Invalid role. Allowed roles: ${USER_ROLES.join(', ')}.`,
        });
      }
      if (id === req.user._id.toString() && role !== 'Admin') {
        return res.status(400).json({
          success: false,
          message: 'You cannot demote your own Admin role.',
        });
      }
      user.role = role;
    }

    if (isActive !== undefined) {
      if (id === req.user._id.toString() && isActive === false) {
        return res.status(400).json({
          success: false,
          message: 'You cannot deactivate your own account.',
        });
      }
      user.isActive = Boolean(isActive);
    }

    if (name !== undefined && String(name).trim()) {
      user.name = String(name).trim();
    }
    if (department !== undefined) {
      user.department = String(department).trim() || 'General';
    }
    if (jobTitle !== undefined) {
      user.jobTitle = String(jobTitle).trim() || 'Team Member';
    }
    if (phone !== undefined) {
      user.phone = String(phone).trim();
    }

    await user.save();

    return res.status(200).json({
      success: true,
      message: 'User updated successfully',
      data: user.toJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/users/:id (Admin only)
 */
async function deleteUser(req, res, next) {
  try {
    const { id } = req.params;
    if (!validateObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid user ID format.',
      });
    }

    if (id === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: 'You cannot delete your own account.',
      });
    }

    const deleted = await User.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'User deleted successfully',
      data: deleted.toJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getTeamMembers,
  getUsers,
  createUser,
  updateUser,
  deleteUser,
};

