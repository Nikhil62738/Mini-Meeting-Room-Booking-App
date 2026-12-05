/**
 * Timezone-safe date and time normalization helpers.
 * Dates are normalized to "YYYY-MM-DD" strings and times to 24h "HH:mm" strings,
 * avoiding UTC offset shift bugs during comparison and storage.
 */

const pad2 = (num) => String(num).padStart(2, '0');

/**
 * Validates and normalizes a date string to "YYYY-MM-DD".
 * Returns null if invalid.
 */
function normalizeDate(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  // Verify calendar validity in UTC to avoid local DST/timezone shifts
  const utcCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    utcCheck.getUTCFullYear() !== year ||
    utcCheck.getUTCMonth() !== month - 1 ||
    utcCheck.getUTCDate() !== day
  ) {
    return null;
  }

  return `${match[1]}-${match[2]}-${match[3]}`;
}

/**
 * Validates and normalizes a time string ("HH:mm", "H:mm", or "hh:mm AM/PM")
 * to 24-hour "HH:mm". Supports "24:00" only when allow24End is true.
 * Returns null if invalid.
 */
function normalizeTime(value, { allow24End = false } = {}) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();

  // 24-hour format: H:mm or HH:mm
  const match24 = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (match24) {
    const hours = Number(match24[1]);
    const minutes = Number(match24[2]);
    if (minutes < 0 || minutes > 59) return null;
    if (hours === 24 && minutes === 0 && allow24End) return '24:00';
    if (hours < 0 || hours > 23) return null;
    return `${pad2(hours)}:${pad2(minutes)}`;
  }

  // 12-hour format: h:mm AM/PM or hh:mm AM/PM
  const match12 = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(trimmed);
  if (match12) {
    let hours = Number(match12[1]);
    const minutes = Number(match12[2]);
    const meridiem = match12[3].toUpperCase();

    if (hours < 1 || hours > 12 || minutes < 0 || minutes > 59) return null;
    if (meridiem === 'AM' && hours === 12) hours = 0;
    if (meridiem === 'PM' && hours !== 12) hours += 12;

    return `${pad2(hours)}:${pad2(minutes)}`;
  }

  return null;
}

/**
 * Converts a normalized "HH:mm" string to minutes since midnight (0..1440).
 */
function timeToMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Formats "HH:mm" into human-readable 12-hour format (e.g. "10:00 AM").
 */
function formatTime12h(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return '';
  if (hhmm === '24:00') return '12:00 AM (Next Day)';
  const [hStr, mStr] = hhmm.split(':');
  let h = Number(hStr);
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${pad2(h)}:${mStr} ${suffix}`;
}

/**
 * Returns the current date ("YYYY-MM-DD"), time ("HH:mm"), and minutes since midnight
 * in the configured APP_TIMEZONE (or local system timezone if APP_TIMEZONE is unset).
 */
function getCurrentDateTimeInZone() {
  const now = new Date();
  const timeZone = process.env.APP_TIMEZONE || undefined;

  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

    const parts = formatter.formatToParts(now);
    const map = {};
    for (const part of parts) {
      map[part.type] = part.value;
    }

    const hour = map.hour === '24' ? '00' : map.hour;
    const date = `${map.year}-${map.month}-${map.day}`;
    const time = `${hour}:${map.minute}`;
    return {
      date,
      time,
      minutes: timeToMinutes(time),
    };
  } catch {
    const date = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
    const time = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
    return {
      date,
      time,
      minutes: timeToMinutes(time),
    };
  }
}

/**
 * Checks whether a normalized (bookingDate, startMinutes) falls in the past.
 */
function isPastDateTime(bookingDate, startMinutes) {
  const current = getCurrentDateTimeInZone();
  if (bookingDate < current.date) return { isPast: true, reason: 'date' };
  if (bookingDate === current.date && startMinutes < current.minutes) {
    return { isPast: true, reason: 'time' };
  }
  return { isPast: false, reason: null };
}

/**
 * Computes dynamic lifecycle status for display without mutating DB state.
 */
function computeBookingStatus(bookingDate, startMinutes, endMinutes) {
  const current = getCurrentDateTimeInZone();
  if (
    bookingDate < current.date ||
    (bookingDate === current.date && endMinutes <= current.minutes)
  ) {
    return 'Completed';
  }
  if (
    bookingDate === current.date &&
    startMinutes <= current.minutes &&
    current.minutes < endMinutes
  ) {
    return 'Ongoing';
  }
  return 'Upcoming';
}

/**
 * Generates normalized "YYYY-MM-DD" dates for recurring bookings (Daily, Weekly, Monthly).
 * Handles month-end clamping safely in UTC (e.g., Jan 31 -> Feb 28/29 -> Mar 31).
 */
function generateRecurringDates(startDateStr, frequency, occurrences = 1) {
  const normalizedStart = normalizeDate(startDateStr);
  if (!normalizedStart) return [];

  if (!frequency || frequency === 'None' || occurrences <= 1) {
    return [normalizedStart];
  }

  const [startY, startM, startD] = normalizedStart.split('-').map(Number);
  const dates = [normalizedStart];

  for (let i = 1; i < occurrences; i += 1) {
    let dt;
    if (frequency === 'Daily') {
      dt = new Date(Date.UTC(startY, startM - 1, startD + i));
    } else if (frequency === 'Weekly') {
      dt = new Date(Date.UTC(startY, startM - 1, startD + i * 7));
    } else if (frequency === 'Monthly') {
      const targetMonthIdx = startM - 1 + i;
      const targetYear = startY + Math.floor(targetMonthIdx / 12);
      const targetMonth = targetMonthIdx % 12;
      const daysInTargetMonth = new Date(
        Date.UTC(targetYear, targetMonth + 1, 0)
      ).getUTCDate();
      const clampedDay = Math.min(startD, daysInTargetMonth);
      dt = new Date(Date.UTC(targetYear, targetMonth, clampedDay));
    } else {
      break;
    }

    const yyyy = dt.getUTCFullYear();
    const mm = pad2(dt.getUTCMonth() + 1);
    const dd = pad2(dt.getUTCDate());
    dates.push(`${yyyy}-${mm}-${dd}`);
  }

  return dates;
}

module.exports = {
  normalizeDate,
  normalizeTime,
  timeToMinutes,
  formatTime12h,
  getCurrentDateTimeInZone,
  isPastDateTime,
  computeBookingStatus,
  generateRecurringDates,
};

