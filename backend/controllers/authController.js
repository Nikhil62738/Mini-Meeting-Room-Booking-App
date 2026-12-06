const crypto = require('crypto');
const { body } = require('express-validator');
const User = require('../models/User');
const { signToken } = require('../middleware/authMiddleware');
const { sendPasswordResetEmail } = require('../utils/emailService');
const { dispatchMessage } = require('../utils/messageDispatcher');
const {
  isStrongPassword,
  PASSWORD_POLICY_MESSAGE,
} = require('../utils/passwordValidation');

const registerRules = [
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Full name is required.')
    .isLength({ min: 2, max: 80 })
    .withMessage('Name must be between 2 and 80 characters.'),
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email address is required.')
    .isEmail()
    .withMessage('Please enter a valid email address.')
    .normalizeEmail(),
  body('password')
    .notEmpty()
    .withMessage('Password is required.')
    .custom((value) => {
      if (!isStrongPassword(String(value))) {
        throw new Error(PASSWORD_POLICY_MESSAGE);
      }
      return true;
    }),
];

const loginRules = [
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email address is required.')
    .isEmail()
    .withMessage('Please enter a valid email address.')
    .normalizeEmail(),
  body('password').notEmpty().withMessage('Password is required.'),
];

/**
 * POST /api/auth/register
 */
async function register(req, res, next) {
  try {
    const { name, email, password, department, jobTitle, phone } = req.body;
    const normalizedEmail = String(email).trim().toLowerCase();

    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email address already exists.',
      });
    }

    // Public self-registration always assigns Employee role for RBAC security
    const user = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      password,
      role: 'Employee',
      department: department ? String(department).trim() : 'General',
      jobTitle: jobTitle ? String(jobTitle).trim() : 'Team Member',
      phone: phone ? String(phone).trim() : '',
    });

    const token = signToken(user);

    return res.status(201).json({
      success: true,
      message: 'Account registered successfully',
      data: {
        token,
        user: user.toJSON(),
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/auth/login
 */
async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    const normalizedEmail = String(email).trim().toLowerCase();

    const user = await User.findOne({ email: normalizedEmail }).select('+password');
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        message: 'Your account has been deactivated. Contact an administrator.',
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    const token = signToken(user);

    return res.status(200).json({
      success: true,
      message: 'Logged in successfully',
      data: {
        token,
        user: user.toJSON(),
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/auth/logout
 */
async function logout(_req, res) {
  return res.status(200).json({
    success: true,
    message: 'Logged out successfully',
  });
}

/**
 * POST /api/auth/forgot-password
 */
async function forgotPassword(req, res, next) {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!email) {
      return res.status(400).json({
        success: false,
        message: 'Email address is required.',
      });
    }

    const user = await User.findOne({ email });
    if (user) {
      const otp = user.createPasswordResetOtp();
      await user.save({ validateBeforeSave: false });
      await dispatchMessage('Password reset email', () =>
        sendPasswordResetEmail(user.email, otp)
      );
    }

    return res.status(200).json({
      success: true,
      message: 'If an account exists with that email, a password reset code has been sent.',
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/auth/reset-password
 */
async function resetPassword(req, res, next) {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const otp = String(req.body.otp || '').trim();
    const { password } = req.body;
    if (!email || !/^\d{6}$/.test(otp) || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email, six-digit verification code, and new password are required.',
      });
    }

    if (!isStrongPassword(String(password))) {
      return res.status(400).json({
        success: false,
        message: PASSWORD_POLICY_MESSAGE,
      });
    }

    const otpSecret = process.env.PASSWORD_RESET_OTP_SECRET || process.env.JWT_SECRET;
    const hashedOtp = crypto
      .createHmac('sha256', otpSecret || 'roomflow_dev_reset_otp_secret')
      .update(otp)
      .digest('hex');

    const user = await User.findOne({ email }).select(
      '+resetPasswordToken +resetPasswordExpires +resetPasswordOtpAttempts'
    );

    if (
      !user ||
      !user.resetPasswordToken ||
      !user.resetPasswordExpires ||
      user.resetPasswordExpires <= new Date() ||
      user.resetPasswordOtpAttempts >= 5
    ) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired verification code. Request a new code and try again.',
      });
    }

    const storedHash = Buffer.from(user.resetPasswordToken, 'hex');
    const providedHash = Buffer.from(hashedOtp, 'hex');
    const validOtp = storedHash.length === providedHash.length &&
      crypto.timingSafeEqual(storedHash, providedHash);
    if (!validOtp) {
      user.resetPasswordOtpAttempts += 1;
      if (user.resetPasswordOtpAttempts >= 5) {
        user.resetPasswordToken = undefined;
        user.resetPasswordExpires = undefined;
      }
      await user.save({ validateBeforeSave: false });
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired verification code. Request a new code and try again.',
      });
    }

    user.password = String(password);
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    user.resetPasswordOtpAttempts = 0;
    await user.save();

    return res.status(200).json({
      success: true,
      message: 'Password has been reset successfully. You can now log in.',
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/auth/me
 */
async function getMe(req, res) {
  return res.status(200).json({
    success: true,
    message: 'Profile fetched successfully',
    data: req.user.toJSON(),
  });
}

/**
 * PUT /api/auth/profile
 */
async function updateProfile(req, res, next) {
  try {
    const { name, department, jobTitle, phone } = req.body;

    if (name !== undefined) {
      const trimmed = String(name).trim();
      if (trimmed.length < 2 || trimmed.length > 80) {
        return res.status(400).json({
          success: false,
          message: 'Name must be between 2 and 80 characters.',
        });
      }
      req.user.name = trimmed;
    }

    if (department !== undefined) {
      req.user.department = String(department).trim() || 'General';
    }
    if (jobTitle !== undefined) {
      req.user.jobTitle = String(jobTitle).trim() || 'Team Member';
    }
    if (phone !== undefined) {
      req.user.phone = String(phone).trim();
    }

    await req.user.save();

    return res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      data: req.user.toJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PUT /api/auth/change-password
 */
async function changePassword(req, res, next) {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Current password and new password are required.',
      });
    }

    if (!isStrongPassword(String(newPassword))) {
      return res.status(400).json({
        success: false,
        message: PASSWORD_POLICY_MESSAGE,
      });
    }

    const user = await User.findById(req.user._id).select('+password');
    const isMatch = await user.comparePassword(String(currentPassword));
    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: 'Current password is incorrect.',
      });
    }

    user.password = String(newPassword);
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    user.resetPasswordOtpAttempts = 0;
    await user.save();

    return res.status(200).json({
      success: true,
      message: 'Password changed successfully',
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  registerRules,
  loginRules,
  register,
  login,
  logout,
  forgotPassword,
  resetPassword,
  getMe,
  updateProfile,
  changePassword,
};

