/**
 * Password complexity constraint:
 * Minimum 8 characters, at least 1 uppercase letter, 1 lowercase letter,
 * 1 digit, and 1 special character.
 */
const STRONG_PASSWORD_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

const PASSWORD_POLICY_MESSAGE =
  'Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.';

function isStrongPassword(password) {
  if (typeof password !== 'string') return false;
  return STRONG_PASSWORD_REGEX.test(password);
}

module.exports = {
  STRONG_PASSWORD_REGEX,
  PASSWORD_POLICY_MESSAGE,
  isStrongPassword,
};
