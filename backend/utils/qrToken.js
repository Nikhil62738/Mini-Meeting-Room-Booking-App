const crypto = require('crypto');
const QRCode = require('qrcode');

function getQrSecret() {
  return (
    process.env.QR_SECRET ||
    process.env.JWT_SECRET ||
    'roomflow_dev_qr_hmac_secret_change_me'
  );
}

/**
 * Generates an HMAC-SHA256 signed QR check-in token for a booking.
 * Token format: base64url(payload).base64url(hmacSignature)
 */
function signBookingQrToken(booking) {
  const payloadObj = {
    bid: booking.id || booking._id.toString(),
    room: booking.roomName,
    date: booking.bookingDate,
    start: booking.startTime,
    end: booking.endTime,
    nonce: booking.qrNonce || '',
    attendeeId: booking.attendeeId ? booking.attendeeId.toString() : undefined,
    iat: Date.now(),
  };

  const encodedPayload = Buffer.from(JSON.stringify(payloadObj)).toString(
    'base64url'
  );
  const signature = crypto
    .createHmac('sha256', getQrSecret())
    .update(encodedPayload)
    .digest('base64url');

  return `${encodedPayload}.${signature}`;
}

/**
 * Generates a scannable PNG Data URL for the signed QR token.
 */
async function generateBookingQrDataUrl(qrToken) {
  return QRCode.toDataURL(qrToken, {
    width: 240,
    margin: 2,
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

/**
 * Verifies an HMAC-SHA256 QR token using constant-time comparison.
 * Returns decoded payload on success or null if invalid/tampered.
 */
function verifyBookingQrToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;

  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getQrSecret())
    .update(encodedPayload)
    .digest('base64url');

  const bufProvided = Buffer.from(providedSig);
  const bufExpected = Buffer.from(expectedSig);

  if (bufProvided.length !== bufExpected.length) {
    return null;
  }

  if (!crypto.timingSafeEqual(bufProvided, bufExpected)) {
    return null;
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    );
    if (!decoded || !decoded.bid) return null;
    return decoded;
  } catch {
    return null;
  }
}

module.exports = {
  signBookingQrToken,
  generateBookingQrDataUrl,
  verifyBookingQrToken,
};
