/**
 * Frontend date/time formatting and validation helpers.
 * Uses local calendar strings ("YYYY-MM-DD" and "HH:mm") to prevent UTC shift bugs.
 */

const pad2 = (n) => String(n).padStart(2, '0');

export function getTodayDateString() {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function getTomorrowDateString() {
  const now = new Date();
  now.setDate(now.getDate() + 1);
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function getCurrentTimeString() {
  const now = new Date();
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

export function timeToMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== 'string' || !hhmm.includes(':')) return NaN;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return NaN;
  return h * 60 + m;
}

export function minutesToTime(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

export function formatTime12h(hhmm) {
  if (!hhmm) return '';
  if (hhmm === '24:00') return '12:00 AM';
  const [hStr, mStr] = hhmm.split(':');
  let h = Number(hStr);
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${pad2(h)}:${mStr} ${suffix}`;
}

export function formatReadableDate(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDuration(startTime, endTime) {
  const diff = timeToMinutes(endTime) - timeToMinutes(startTime);
  if (Number.isNaN(diff) || diff <= 0) return '';
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
}

/**
 * Generates standard 30-minute time slot blocks from 08:00 to 20:00
 * for interactive visual availability inspection.
 */
export function generateDaySlots(startHour = 8, endHour = 20) {
  const slots = [];
  for (let mins = startHour * 60; mins < endHour * 60; mins += 30) {
    slots.push({
      startTime: minutesToTime(mins),
      endTime: minutesToTime(mins + 30),
      startMinutes: mins,
      endMinutes: mins + 30,
    });
  }
  return slots;
}

