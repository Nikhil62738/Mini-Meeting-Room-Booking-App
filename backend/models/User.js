const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const {
  STRONG_PASSWORD_REGEX,
  PASSWORD_POLICY_MESSAGE,
} = require('../utils/passwordValidation');

const USER_ROLES = ['Employee', 'Manager', 'Admin'];

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters'],
      maxlength: [80, 'Name must not exceed 80 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email address is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please enter a valid email address'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [8, 'Password must be at least 8 characters'],
      validate: {
        validator: (val) => STRONG_PASSWORD_REGEX.test(val),
        message: PASSWORD_POLICY_MESSAGE,
      },
      select: false,
    },
    role: {
      type: String,
      enum: USER_ROLES,
      default: 'Employee',
    },
    department: {
      type: String,
      trim: true,
      default: 'General',
    },
    jobTitle: {
      type: String,
      trim: true,
      default: 'Team Member',
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    resetPasswordToken: {
      type: String,
      select: false,
    },
    resetPasswordExpires: {
      type: Date,
      select: false,
    },
    resetPasswordOtpAttempts: {
      type: Number,
      default: 0,
      select: false,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        ret.id = ret._id.toString();
        delete ret.password;
        delete ret.resetPasswordToken;
        delete ret.resetPasswordExpires;
        delete ret.resetPasswordOtpAttempts;
        delete ret.__v;
        return ret;
      },
    },
  }
);

userSchema.pre('save', async function hashPassword(next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

userSchema.methods.createPasswordResetOtp = function createPasswordResetOtp() {
  const otp = crypto.randomInt(0, 1000000).toString().padStart(6, '0');
  const secret = process.env.PASSWORD_RESET_OTP_SECRET || process.env.JWT_SECRET;
  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('PASSWORD_RESET_OTP_SECRET or JWT_SECRET must be configured in production.');
  }
  this.resetPasswordToken = crypto
    .createHmac('sha256', secret || 'roomflow_dev_reset_otp_secret')
    .update(otp)
    .digest('hex');
  this.resetPasswordExpires = new Date(Date.now() + 15 * 60 * 1000);
  this.resetPasswordOtpAttempts = 0;
  return otp;
};

/**
 * Seeds default role accounts once when the users collection is empty.
 */
userSchema.statics.seedDefaults = async function seedDefaults() {
  const count = await this.countDocuments();
  if (count > 0) return;

  const defaultUsers = [
    {
      name: 'System Admin',
      email: 'admin@roomflow.com',
      password: process.env.DEFAULT_ADMIN_PASSWORD || 'Admin@123',
      role: 'Admin',
      department: 'Operations',
      jobTitle: 'Workspace Administrator',
    },
    {
      name: 'Engineering Manager',
      email: 'manager@roomflow.com',
      password: process.env.DEFAULT_MANAGER_PASSWORD || 'Manager@123',
      role: 'Manager',
      department: 'Engineering',
      jobTitle: 'Engineering Manager',
    },
    {
      name: 'Nikhil Employee',
      email: 'employee@roomflow.com',
      password: process.env.DEFAULT_EMPLOYEE_PASSWORD || 'Employee@123',
      role: 'Employee',
      department: 'Engineering',
      jobTitle: 'Software Engineer',
    },
  ];

  for (const userData of defaultUsers) {
    await this.create(userData);
  }
  console.log('Seeded 3 default role accounts (Admin, Manager, Employee)');
};

const User = mongoose.model('User', userSchema);

module.exports = User;
module.exports.USER_ROLES = USER_ROLES;

