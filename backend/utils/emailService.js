const nodemailer = require('nodemailer');
const { formatTime12h } = require('./timeUtils');

let transporter = null;
const sentEmailsLog = [];

function parseSender(rawFrom) {
  const str =
    rawFrom ||
    process.env.BREVO_SENDER_EMAIL ||
    process.env.SMTP_FROM ||
    'RoomFlow Workspace <noreply@roomflow.com>';

  const match = /^(.*?)<([^>]+)>$/.exec(str.trim());
  if (match) {
    return {
      name: match[1].replace(/["']/g, '').trim() || 'RoomFlow Workspace',
      email: match[2].trim(),
    };
  }
  return {
    name: process.env.BREVO_SENDER_NAME || 'RoomFlow Workspace',
    email: str.trim(),
  };
}

function getTransporter() {
  if (transporter) return transporter;

  const isTest = process.env.NODE_ENV === 'test';

  // Option 1: Brevo SMTP Relay via BREVO_SMTP_KEY or xsmtpsib- key placed in BREVO_API_KEY
  const brevoSmtpKey =
    process.env.BREVO_SMTP_KEY ||
    (process.env.BREVO_API_KEY && process.env.BREVO_API_KEY.startsWith('xsmtpsib-')
      ? process.env.BREVO_API_KEY
      : null);
  const brevoSmtpUser =
    process.env.BREVO_SMTP_USER || process.env.BREVO_SENDER_EMAIL || process.env.SMTP_USER;

  if (!isTest && brevoSmtpKey && brevoSmtpUser) {
    transporter = nodemailer.createTransport({
      host: process.env.BREVO_SMTP_HOST || 'smtp-relay.brevo.com',
      // Render Free blocks outbound SMTP on 25/465/587. Brevo supports 2525.
      // Keep this fixed so an old Render SMTP_PORT setting cannot reintroduce
      // the connection timeout.
      port: 2525,
      secure: false,
      auth: {
        user: brevoSmtpUser,
        pass: brevoSmtpKey,
      },
    });
    return transporter;
  }

  // Option 2: Generic SMTP (supports smtp-relay.brevo.com or any SMTP provider)
  if (!isTest && process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === 'true',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
    return transporter;
  }

  // Fallback: Nodemailer JSON transport (tests & unconfigured local dev)
  transporter = nodemailer.createTransport({
    jsonTransport: true,
  });
  return transporter;
}

async function sendViaBrevoApi({ to, subject, text, html, from }) {
  const sender = parseSender(from);
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'api-key': process.env.BREVO_API_KEY,
    },
    body: JSON.stringify({
      sender,
      to: [{ email: to }],
      subject,
      htmlContent: html,
      textContent: text,
    }),
  });

  if (!res.ok) {
    const bodyText = await res.text();
    throw new Error(`Brevo API ${res.status}: ${bodyText}`);
  }
  return res.json();
}

async function sendEmail({ to, subject, text, html, eventType = 'GENERAL' }) {
  if (!to) return null;

  const from =
    process.env.SMTP_FROM ||
    (process.env.BREVO_SENDER_EMAIL
      ? `${process.env.BREVO_SENDER_NAME || 'RoomFlow Workspace'} <${process.env.BREVO_SENDER_EMAIL}>`
      : 'RoomFlow Workspace <noreply@roomflow.com>');

  const isTest = process.env.NODE_ENV === 'test';

  try {
    let provider = 'json-transport';
    let messageId = null;

    const hasBrevoRestKey =
      !isTest &&
      process.env.BREVO_API_KEY &&
      process.env.BREVO_API_KEY.startsWith('xkeysib-');

    if (hasBrevoRestKey) {
      provider = 'brevo-api';
      const brevoRes = await sendViaBrevoApi({ to, subject, text, html, from });
      messageId = brevoRes?.messageId || null;
    } else {
      const info = await getTransporter().sendMail({
        from,
        to,
        subject,
        text,
        html,
      });
      const hasSmtp =
        !isTest &&
        (process.env.BREVO_SMTP_KEY ||
          (process.env.BREVO_API_KEY && process.env.BREVO_API_KEY.startsWith('xsmtpsib-')) ||
          process.env.SMTP_HOST);
      provider = hasSmtp ? 'brevo-smtp' : 'json-transport';
      messageId = info.messageId;
    }

    sentEmailsLog.unshift({
      to,
      subject,
      eventType,
      provider,
      messageId,
      ...(isTest ? { text } : {}),
      sentAt: new Date().toISOString(),
    });
    if (sentEmailsLog.length > 100) sentEmailsLog.pop();

    if (process.env.NODE_ENV === 'development') {
      console.log(`[Email:${provider}:${eventType}] To: ${to} | Subject: ${subject}`);
    }
    return { messageId, provider };
  } catch (err) {
    console.error(`[Email Error:${eventType}]`, err.message);
    return null;
  }
}

function buildBookingDetailsHtml(booking, extraHtml = '') {
  return `
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;color:#0f172a;">
      <h2 style="margin:0 0 12px;color:#4f46e5;">RoomFlow Meeting Notification</h2>
      <div style="background:#f8fafc;border-radius:8px;padding:16px;margin:16px 0;font-size:14px;line-height:1.6;">
        <div><strong>Room:</strong> ${booking.roomName}</div>
        <div><strong>Date:</strong> ${booking.bookingDate}</div>
        <div><strong>Time:</strong> ${formatTime12h(booking.startTime)} – ${formatTime12h(booking.endTime)}</div>
        <div><strong>Priority:</strong> ${booking.priority || 'Normal'}</div>
        <div><strong>Status:</strong> ${booking.bookingStatus || booking.approvalStatus}</div>
        ${booking.purpose ? `<div><strong>Purpose:</strong> ${booking.purpose}</div>` : ''}
      </div>
      ${extraHtml}
      <p style="font-size:12px;color:#64748b;margin-top:20px;">RoomFlow Smart Meeting Room Management System</p>
    </div>
  `;
}

async function sendBookingConfirmationEmail(recipientEmail, booking, seriesCount = 1) {
  const isSeries = seriesCount > 1;
  const subject = isSeries
    ? `Recurring Booking Confirmed (${seriesCount} meetings) — ${booking.roomName}`
    : `Booking ${booking.approvalStatus === 'Pending' ? 'Submitted' : 'Confirmed'} — ${booking.roomName} (${booking.bookingDate})`;

  const text = `Your booking for ${booking.roomName} on ${booking.bookingDate} (${formatTime12h(
    booking.startTime
  )} - ${formatTime12h(booking.endTime)}) has status: ${booking.approvalStatus}.`;

  return sendEmail({
    to: recipientEmail,
    subject,
    text,
    html: buildBookingDetailsHtml(
      booking,
      isSeries
        ? `<p style="font-size:14px;">Created <strong>${seriesCount}</strong> recurring occurrences starting ${booking.bookingDate}.</p>`
        : ''
    ),
    eventType: 'BOOKING_CREATED',
  });
}

async function sendBookingApprovedEmail(recipientEmail, booking, reviewerName) {
  return sendEmail({
    to: recipientEmail,
    subject: `Booking Approved — ${booking.roomName} (${booking.bookingDate})`,
    text: `Your booking for ${booking.roomName} on ${booking.bookingDate} was approved by ${reviewerName}.`,
    html: buildBookingDetailsHtml(
      booking,
      `<p style="font-size:14px;color:#059669;">Approved by <strong>${reviewerName}</strong>.</p>`
    ),
    eventType: 'BOOKING_APPROVED',
  });
}

async function sendBookingRejectedEmail(recipientEmail, booking, reviewerName, reason) {
  return sendEmail({
    to: recipientEmail,
    subject: `Booking Rejected — ${booking.roomName} (${booking.bookingDate})`,
    text: `Your booking for ${booking.roomName} on ${booking.bookingDate} was rejected by ${reviewerName}. Reason: ${reason}`,
    html: buildBookingDetailsHtml(
      booking,
      `<p style="font-size:14px;color:#e11d48;">Rejected by <strong>${reviewerName}</strong>. Reason: ${reason}</p>`
    ),
    eventType: 'BOOKING_REJECTED',
  });
}

async function sendBookingCancelledEmail(recipientEmail, booking, reason) {
  return sendEmail({
    to: recipientEmail,
    subject: `Booking Cancelled — ${booking.roomName} (${booking.bookingDate})`,
    text: `Your booking for ${booking.roomName} on ${booking.bookingDate} was cancelled. Reason: ${reason}`,
    html: buildBookingDetailsHtml(
      booking,
      `<p style="font-size:14px;color:#475569;">Cancellation reason: ${reason}</p>`
    ),
    eventType: 'BOOKING_CANCELLED',
  });
}

async function sendBookingRescheduledEmail(recipientEmail, booking) {
  return sendEmail({
    to: recipientEmail,
    subject: `Booking Rescheduled — ${booking.roomName} (${booking.bookingDate})`,
    text: `Your booking has been updated to ${booking.roomName} on ${booking.bookingDate} (${formatTime12h(
      booking.startTime
    )} - ${formatTime12h(booking.endTime)}).`,
    html: buildBookingDetailsHtml(
      booking,
      `<p style="font-size:14px;color:#2563eb;">Your reservation details have been updated.</p>`
    ),
    eventType: 'BOOKING_RESCHEDULED',
  });
}

async function sendBookingReminderEmail(recipientEmail, booking, minutesBefore, qrImageDataUrl = '', qrToken = '') {
  return sendEmail({
    to: recipientEmail,
    subject: `Reminder: Meeting in ${minutesBefore} minutes — ${booking.roomName}`,
    text: `Upcoming meeting in ${minutesBefore} minutes at ${booking.roomName} (${formatTime12h(
      booking.startTime
    )} - ${formatTime12h(booking.endTime)}).${qrToken ? `\nYour personal QR check-in token:\n${qrToken}` : ''}`,
    html: buildBookingDetailsHtml(
      booking,
      `<p style="font-size:14px;color:#4f46e5;"><strong>Starts in ${minutesBefore} minutes.</strong> Please check in at the room on time using your QR pass.</p>${qrToken ? '<p style="font-size:14px;">Your personal QR check-in token:</p><p style="padding:12px;background:#f1f5f9;word-break:break-all;font-family:monospace;">' + qrToken + '</p>' : ''}${qrImageDataUrl ? '<img alt="Personal meeting QR check-in pass" width="240" height="240" src="' + qrImageDataUrl + '" />' : ''}`
    ),
    eventType: `REMINDER_${minutesBefore}M`,
  });
}

async function sendTeamMeetingInviteEmail(recipientEmail, booking, managerName, qrImageDataUrl = '', qrToken = '') {
  const topic = booking.topic || booking.purpose || 'Team Meeting';
  const venue = booking.venue || booking.roomName;
  return sendEmail({
    to: recipientEmail,
    subject: `Meeting Invitation: ${topic} — ${booking.bookingDate} (${formatTime12h(
      booking.startTime
    )})`,
    text: `${managerName} has scheduled a meeting.\nTopic: ${topic}\nDate: ${booking.bookingDate}\nTime: ${formatTime12h(
      booking.startTime
    )} - ${formatTime12h(booking.endTime)}\nVenue: ${venue}${qrToken ? `\nYour individual QR check-in token (paste this at the QR Check-In page):\n${qrToken}` : ''}`,
    html: buildBookingDetailsHtml(
      booking,
      `<p style="font-size:14px;"><strong>Scheduled by:</strong> ${managerName}<br/><strong>Topic:</strong> ${topic}<br/><strong>Venue:</strong> ${venue}</p>${qrToken ? '<p style="font-size:14px;">Your individual QR check-in token (paste this on the QR Check-In page if scanning is unavailable):</p><p style="padding:12px;background:#f1f5f9;word-break:break-all;font-family:monospace;">' + qrToken + '</p>' : ''}${qrImageDataUrl ? '<p style="font-size:14px;">Your personal QR check-in pass is below. Present it at the room entrance.</p><img alt="Personal meeting QR check-in pass" width="240" height="240" src="' + qrImageDataUrl + '" />' : ''}`
    ),
    eventType: 'MEETING_INVITATION',
  });
}

async function sendPasswordResetEmail(recipientEmail, otp) {
  return sendEmail({
    to: recipientEmail,
    subject: 'Your RoomFlow password reset code',
    text: `Your RoomFlow password reset code is ${otp}. It expires in 15 minutes. If you did not request this code, you can ignore this email.`,
    html: `<p>Your RoomFlow password reset code is:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${otp}</p><p>This code expires in 15 minutes. If you did not request it, you can ignore this email.</p>`,
    eventType: 'PASSWORD_RESET',
  });
}

function getSentEmailsLog() {
  return [...sentEmailsLog];
}

function clearSentEmailsLog() {
  sentEmailsLog.length = 0;
}

module.exports = {
  sendEmail,
  sendBookingConfirmationEmail,
  sendBookingApprovedEmail,
  sendBookingRejectedEmail,
  sendBookingCancelledEmail,
  sendBookingRescheduledEmail,
  sendBookingReminderEmail,
  sendTeamMeetingInviteEmail,
  sendPasswordResetEmail,
  getSentEmailsLog,
  clearSentEmailsLog,
};
