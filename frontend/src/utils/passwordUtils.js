export const STRONG_PASSWORD_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

export const PASSWORD_POLICY_MESSAGE =
  'Password must be at least 8 characters and include an uppercase letter, lowercase letter, number, and special character.';

export function getPasswordChecks(password = '') {
  const value = String(password || '');
  return [
    { key: 'length', label: '8+ characters', met: value.length >= 8 },
    { key: 'upper', label: 'Uppercase (A-Z)', met: /[A-Z]/.test(value) },
    { key: 'lower', label: 'Lowercase (a-z)', met: /[a-z]/.test(value) },
    { key: 'number', label: 'Number (0-9)', met: /\d/.test(value) },
    {
      key: 'special',
      label: 'Special char (!@#$...)',
      met: /[^A-Za-z0-9]/.test(value),
    },
  ];
}

export function isStrongPassword(password) {
  return STRONG_PASSWORD_REGEX.test(String(password || ''));
}
