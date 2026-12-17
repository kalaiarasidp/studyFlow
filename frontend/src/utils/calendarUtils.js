const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function resolveTimeZone(preferredTz) {
  return preferredTz || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/**
 * Extract local calendar date and clock parts in `timeZone` using Intl.DateTimeFormat.
 */
export function getZonedParts(value, timeZone = 'UTC') {
  const date = value instanceof Date ? value : new Date(value);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }

  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);

  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    dayKey: `${map.year}-${map.month}-${map.day}`,
    hour,
    minute,
    hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    minutesOfDay: hour * 60 + minute,
  };
}

/**
 * Convert a local YYYY-MM-DD + HH:mm in `timeZone` to a UTC ISO-8601 string.
 */
export function zonedDateTimeToISO(dayKey, hhmm, timeZone = 'UTC') {
  const [y, m, d] = dayKey.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const targetMinutes = hh * 60 + mm;

  let guessMs = Date.UTC(y, m - 1, d, hh, mm);
  for (let i = 0; i < 2; i += 1) {
    const parts = getZonedParts(guessMs, timeZone);
    const actualDateUtc = Date.UTC(parts.year, parts.month - 1, parts.day);
    const targetDateUtc = Date.UTC(y, m - 1, d);
    const dayDiffMinutes = Math.round((targetDateUtc - actualDateUtc) / 60_000);
    const minDiff = targetMinutes - parts.minutesOfDay + dayDiffMinutes;
    guessMs += minDiff * 60_000;
  }

  return new Date(guessMs).toISOString();
}

export function formatTimeInZone(value, timeZone = 'UTC') {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatDateTimeInZone(value, timeZone = 'UTC') {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatHourLabel(hour24) {
  if (hour24 === 0 || hour24 === 24) return '12 AM';
  if (hour24 === 12) return '12 PM';
  return hour24 < 12 ? `${hour24} AM` : `${hour24 - 12} PM`;
}

export function formatDurationMinutes(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/**
 * Shift a YYYY-MM-DD key by `deltaDays` using pure UTC calendar math.
 */
export function shiftDayKey(dayKey, deltaDays) {
  const [y, m, d] = dayKey.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return shifted.toISOString().slice(0, 10);
}

export function formatDayKeyHeader(dayKey) {
  const [y, m, d] = dayKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return {
    dayKey,
    shortDay: WEEKDAY_SHORT[dt.getUTCDay()],
    monthShort: MONTH_SHORT[dt.getUTCMonth()],
    dayNum: dt.getUTCDate(),
    fullLabel: `${WEEKDAY_SHORT[dt.getUTCDay()]}, ${MONTH_SHORT[dt.getUTCMonth()]} ${dt.getUTCDate()}`,
  };
}

/**
 * Return the Monday–Sunday 7-day sequence containing `anchorDayKey`.
 */
export function getWeekDays(anchorDayKey, todayKey) {
  const [y, m, d] = anchorDayKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay(); // 0=Sun..6=Sat
  const offsetToMonday = dow === 0 ? -6 : 1 - dow;
  const mondayKey = shiftDayKey(anchorDayKey, offsetToMonday);

  return Array.from({ length: 7 }, (_, i) => {
    const key = shiftDayKey(mondayKey, i);
    const meta = formatDayKeyHeader(key);
    return {
      ...meta,
      isToday: key === todayKey,
    };
  });
}

/**
 * Expand sessions into day-sliced render blocks in `timeZone`,
 * splitting any session that crosses local midnight cleanly across days.
 */
export function mapSessionsByDay(sessions = [], timeZone = 'UTC') {
  const byDay = {};

  for (const session of sessions) {
    const startParts = getZonedParts(session.startTime, timeZone);
    const endParts = getZonedParts(session.endTime, timeZone);

    const addSlice = (dayKey, startMinutes, endMinutes) => {
      if (endMinutes <= startMinutes) return;
      if (!byDay[dayKey]) byDay[dayKey] = [];
      byDay[dayKey].push({
        session,
        dayKey,
        startMinutes,
        endMinutes,
      });
    };

    if (startParts.dayKey === endParts.dayKey) {
      addSlice(startParts.dayKey, startParts.minutesOfDay, endParts.minutesOfDay);
    } else {
      addSlice(startParts.dayKey, startParts.minutesOfDay, 24 * 60);
      if (endParts.minutesOfDay > 0) {
        addSlice(endParts.dayKey, 0, endParts.minutesOfDay);
      }
    }
  }

  return byDay;
}
