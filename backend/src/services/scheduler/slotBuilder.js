const { DateTime } = require('luxon');

const MS_PER_MINUTE = 60_000;

/**
 * Convert a Date (or timestamp/ISO string) to a DateTime in the given IANA timezone.
 */
function toZonedDateTime(value, timezone) {
  const date = value instanceof Date ? value : new Date(value);
  const dt = DateTime.fromJSDate(date, { zone: timezone });
  if (!dt.isValid) {
    throw new Error(`Invalid date or timezone ("${timezone}"): ${dt.invalidExplanation}`);
  }
  return dt;
}

/**
 * Return the YYYY-MM-DD local calendar day key for a timestamp in `timezone`.
 */
function getDayKey(date, timezone = 'UTC') {
  return toZonedDateTime(date, timezone).toISODate();
}

/**
 * Resolve an HH:mm boundary (supporting "24:00" as next local midnight) on a given local day.
 */
function parseWindowBoundary(dayStart, hhmm) {
  if (hhmm === '24:00') {
    return dayStart.plus({ days: 1 }).startOf('day');
  }
  const [hour, minute] = hhmm.split(':').map(Number);
  return dayStart.set({ hour, minute, second: 0, millisecond: 0 });
}

/**
 * Subtract a list of blocked [startMs, endMs] intervals from [segStart, segEnd].
 */
function subtractBlockedIntervals(segStart, segEnd, blocked) {
  let segments = [{ start: segStart, end: segEnd }];

  for (const block of blocked) {
    if (block.end <= segStart || block.start >= segEnd) continue;
    const next = [];
    for (const seg of segments) {
      if (block.end <= seg.start || block.start >= seg.end) {
        next.push(seg);
      } else {
        if (block.start > seg.start) {
          next.push({ start: seg.start, end: block.start });
        }
        if (block.end < seg.end) {
          next.push({ start: block.end, end: seg.end });
        }
      }
    }
    segments = next;
    if (segments.length === 0) break;
  }

  return segments;
}

/**
 * Convert recurring weekly availability windows into concrete dated free slots
 * in the user's timezone from `startDate` up to `endDate`.
 *
 * StudyFlow uses JS dayOfWeek (0 = Sunday .. 6 = Saturday), while Luxon uses
 * ISO weekday (1 = Monday .. 7 = Sunday). `dt.weekday % 7` maps Luxon -> StudyFlow.
 *
 * @param {Object} params
 * @param {Array<{ dayOfWeek: number, startTime: string, endTime: string }>} params.availability
 * @param {string} [params.timezone='UTC']
 * @param {Date} params.startDate
 * @param {Date} params.endDate
 * @param {number} [params.minSessionMinutes=1]
 * @param {Array<Object>} [params.existingSessions=[]] - Locked sessions to carve out of windows
 * @param {number} [params.breakMinutes=0]
 * @returns {Array<{
 *   startTime: Date,
 *   endTime: Date,
 *   durationMinutes: number,
 *   dayKey: string,
 *   dayOfWeek: number
 * }>}
 */
function buildSlots({
  availability = [],
  timezone = 'UTC',
  startDate,
  endDate,
  minSessionMinutes = 1,
  existingSessions = [],
  breakMinutes = 0,
}) {
  if (!Array.isArray(availability) || availability.length === 0) {
    return [];
  }

  const startMs = new Date(startDate).getTime();
  const endMs = new Date(endDate).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return [];
  }

  const byDay = new Map();
  for (const win of availability) {
    if (!byDay.has(win.dayOfWeek)) byDay.set(win.dayOfWeek, []);
    byDay.get(win.dayOfWeek).push(win);
  }
  for (const list of byDay.values()) {
    list.sort((a, b) => a.startTime.localeCompare(b.startTime));
  }

  const breakMs = Math.max(0, breakMinutes) * MS_PER_MINUTE;
  const blocked = existingSessions
    .filter((s) => s.status !== 'cancelled' && s.status !== 'missed')
    .map((s) => ({
      start: new Date(s.startTime).getTime() - breakMs,
      end: new Date(s.endTime).getTime() + breakMs,
    }))
    .filter((b) => Number.isFinite(b.start) && Number.isFinite(b.end) && b.end > b.start);

  const startDt = toZonedDateTime(startMs, timezone);
  const endDt = toZonedDateTime(endMs, timezone);

  let cursorDay = startDt.startOf('day');
  const lastDay = endDt.startOf('day');
  const slots = [];

  while (cursorDay <= lastDay) {
    const dayOfWeek = cursorDay.weekday % 7;
    const dayKey = cursorDay.toISODate();
    const windows = byDay.get(dayOfWeek) ?? [];

    for (const win of windows) {
      const winStartMs = parseWindowBoundary(cursorDay, win.startTime).toMillis();
      const winEndMs = parseWindowBoundary(cursorDay, win.endTime).toMillis();

      const clippedStart = Math.max(winStartMs, startMs);
      const clippedEnd = Math.min(winEndMs, endMs);
      if (clippedEnd <= clippedStart) continue;

      const freeSegments = subtractBlockedIntervals(clippedStart, clippedEnd, blocked);
      for (const seg of freeSegments) {
        const durationMinutes = Math.floor((seg.end - seg.start) / MS_PER_MINUTE);
        if (durationMinutes >= minSessionMinutes) {
          slots.push({
            startTime: new Date(seg.start),
            endTime: new Date(seg.end),
            durationMinutes,
            dayKey,
            dayOfWeek,
          });
        }
      }
    }

    cursorDay = cursorDay.plus({ days: 1 });
  }

  slots.sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
  return slots;
}

/**
 * Check whether [startTime, endTime] lies completely inside a single configured
 * weekly availability window in `timezone`.
 */
function isIntervalInsideAvailability(startTime, endTime, availability = [], timezone = 'UTC') {
  if (!Array.isArray(availability) || availability.length === 0) return false;

  const startDt = toZonedDateTime(startTime, timezone);
  const endDt = toZonedDateTime(endTime, timezone);
  const startMs = startDt.toMillis();
  const endMs = endDt.toMillis();
  if (endMs <= startMs) return false;

  const dayStart = startDt.startOf('day');
  const dayOfWeek = dayStart.weekday % 7;

  return availability.some((win) => {
    if (win.dayOfWeek !== dayOfWeek) return false;
    const winStartMs = parseWindowBoundary(dayStart, win.startTime).toMillis();
    const winEndMs = parseWindowBoundary(dayStart, win.endTime).toMillis();
    return startMs >= winStartMs && endMs <= winEndMs;
  });
}

module.exports = {
  buildSlots,
  getDayKey,
  isIntervalInsideAvailability,
  parseWindowBoundary,
};
