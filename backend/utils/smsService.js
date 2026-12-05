const { formatTime12h } = require('./timeUtils');

const sentSmsLog = [];

function normalizePhoneNumber(phone) {
  if (!phone || typeof phone !== 'string') return null;
  const cleaned = phone.replace(/[\s\-().]/g, '').trim();
  if (!/^\+?\d{10,15}$/.test(cleaned)) return null;
  // Default to +91 if 10-digit Indian mobile number without country code
  if (/^\d{10}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  return cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
}

function getBrevoSmsApiKey() {
  if (process.env.BREVO_SMS_API_KEY && process.env.BREVO_SMS_API_KEY.startsWith('xkeysib-')) {
    return process.env.BREVO_SMS_API_KEY;
  }
  if (process.env.BREVO_API_KEY && process.env.BREVO_API_KEY.startsWith('xkeysib-')) {
    return process.env.BREVO_API_KEY;
  }
  return null;
}

/**
 * Sends a transactional SMS via Brevo REST API v3 when an xkeysib- API key is configured.
 * Falls back to an in-memory/dev log when running tests or before an xkeysib- key is added.
 */
async function sendSms({ to, content, eventType = 'GENERAL' }) {
  const recipient = normalizePhoneNumber(to);
  if (!recipient || !content) return null;

  const isTest = process.env.NODE_ENV === 'test';
  const apiKey = !isTest ? getBrevoSmsApiKey() : null;
  const sender = (process.env.BREVO_SMS_SENDER || 'RoomFlow').slice(0, 11);

  try {
    let provider = 'dev-log';
    let messageId = null;

    if (apiKey) {
      provider = 'brevo-sms';
      const response = await fetch('https://api.brevo.com/v3/transactionalSMS/sms', {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'api-key': apiKey,
        },
        body: JSON.stringify({
          sender,
          recipient,
          content: String(content).slice(0, 320),
          type: 'transactional',
        }),
      });

      if (!response.ok) {
        const errBody = await response.text();
        throw new Error(`Brevo SMS API ${response.status}: ${errBody}`);
      }
      const data = await response.json();
      messageId = data?.messageId || data?.reference || null;
    }

    sentSmsLog.unshift({
      to: recipient,
      content,
      eventType,
      provider,
      messageId,
      sentAt: new Date().toISOString(),
    });
    if (sentSmsLog.length > 100) sentSmsLog.pop();

    if (process.env.NODE_ENV === 'development') {
      console.log(`[SMS:${provider}:${eventType}] To: ${recipient} | ${content}`);
    }
    return { provider, messageId, to: recipient };
  } catch (err) {
    console.error(`[SMS Error:${eventType}]`, err.message);
    return null;
  }
}

async function sendMeetingInviteSms(phone, booking, managerName) {
  const topic = booking.topic || booking.purpose || 'Team Meeting';
  const msg = `RoomFlow: ${managerName} scheduled "${topic}" on ${booking.bookingDate} (${formatTime12h(
    booking.startTime
  )}-${formatTime12h(booking.endTime)}) at ${booking.venue || booking.roomName}.`;
  return sendSms({ to: phone, content: msg, eventType: 'MEETING_INVITATION' });
}

async function sendReminderSms(phone, booking, minutesBefore) {
  const topic = booking.topic || booking.purpose || 'Meeting';
  const msg = `RoomFlow Reminder (${minutesBefore}m): "${topic}" starts at ${formatTime12h(
    booking.startTime
  )} in ${booking.venue || booking.roomName}.`;
  return sendSms({ to: phone, content: msg, eventType: `REMINDER_${minutesBefore}M` });
}

function getSentSmsLog() {
  return [...sentSmsLog];
}

function clearSentSmsLog() {
  sentSmsLog.length = 0;
}

module.exports = {
  normalizePhoneNumber,
  sendSms,
  sendMeetingInviteSms,
  sendReminderSms,
  getSentSmsLog,
  clearSentSmsLog,
};
