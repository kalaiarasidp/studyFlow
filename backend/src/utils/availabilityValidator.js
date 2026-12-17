const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const END_TIME_RE = /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/;

/**
 * Convert an HH:mm string to integer minutes since 00:00.
 * Returns null if invalid.
 */
function parseTimeToMinutes(value, { allowMidnightEnd = false } = {}) {
  if (typeof value !== 'string') return null;
  const pattern = allowMidnightEnd ? END_TIME_RE : TIME_RE;
  if (!pattern.test(value)) return null;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

/**
 * Validate availability windows against:
 * - array type
 * - dayOfWeek integer 0..6
 * - valid HH:mm format and startTime < endTime
 * - minimum duration >= minSessionMinutes
 * - no overlapping windows on the same day
 *
 * Returns { valid: true, slots } or { valid: false, errors } where each error
 * has { path, msg, dayOfWeek, index }.
 */
function validateAvailability(availability, minSessionMinutes = 20) {
  if (!Array.isArray(availability)) {
    return {
      valid: false,
      errors: [{ path: 'availability', msg: 'availability must be an array of time windows' }],
    };
  }

  const errors = [];
  const normalized = [];

  availability.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      errors.push({
        path: `availability[${index}]`,
        index,
        msg: `Window #${index + 1} must be an object with dayOfWeek, startTime, and endTime`,
      });
      return;
    }

    const { dayOfWeek, startTime, endTime } = raw;

    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
      errors.push({
        path: `availability[${index}].dayOfWeek`,
        index,
        msg: `Window #${index + 1}: dayOfWeek must be an integer between 0 (Sunday) and 6 (Saturday)`,
      });
      return;
    }

    const dayLabel = DAY_NAMES[dayOfWeek];
    const startMin = parseTimeToMinutes(startTime, { allowMidnightEnd: false });
    const endMin = parseTimeToMinutes(endTime, { allowMidnightEnd: true });

    if (startMin === null) {
      errors.push({
        path: `availability[${index}].startTime`,
        index,
        dayOfWeek,
        msg: `${dayLabel} window #${index + 1}: startTime must be a valid 24-hour HH:mm time`,
      });
    }

    if (endMin === null) {
      errors.push({
        path: `availability[${index}].endTime`,
        index,
        dayOfWeek,
        msg: `${dayLabel} window #${index + 1}: endTime must be a valid 24-hour HH:mm time (up to 24:00)`,
      });
    }

    if (startMin === null || endMin === null) return;

    if (startMin >= endMin) {
      errors.push({
        path: `availability[${index}]`,
        index,
        dayOfWeek,
        msg: `${dayLabel} (${startTime}–${endTime}): startTime must be earlier than endTime`,
      });
      return;
    }

    const duration = endMin - startMin;
    if (duration < minSessionMinutes) {
      errors.push({
        path: `availability[${index}]`,
        index,
        dayOfWeek,
        msg: `${dayLabel} (${startTime}–${endTime}): duration (${duration} min) must be at least minSessionMinutes (${minSessionMinutes} min)`,
      });
      return;
    }

    normalized.push({
      index,
      dayOfWeek,
      startTime,
      endTime,
      startMin,
      endMin,
    });
  });

  // Check overlapping windows per day (sort by startMin, then endMin)
  const byDay = new Map();
  for (const slot of normalized) {
    if (!byDay.has(slot.dayOfWeek)) byDay.set(slot.dayOfWeek, []);
    byDay.get(slot.dayOfWeek).push(slot);
  }

  for (const [dayOfWeek, slots] of byDay.entries()) {
    slots.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
    const dayLabel = DAY_NAMES[dayOfWeek];

    for (let i = 1; i < slots.length; i += 1) {
      const prev = slots[i - 1];
      const curr = slots[i];
      if (curr.startMin < prev.endMin) {
        errors.push({
          path: `availability[${curr.index}]`,
          index: curr.index,
          dayOfWeek,
          msg: `Overlapping windows on ${dayLabel}: ${prev.startTime}–${prev.endTime} overlaps with ${curr.startTime}–${curr.endTime}`,
        });
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  // Canonical sort: dayOfWeek asc, startTime asc
  const sortedSlots = normalized
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startMin - b.startMin)
    .map(({ dayOfWeek, startTime, endTime }) => ({ dayOfWeek, startTime, endTime }));

  return { valid: true, slots: sortedSlots };
}

module.exports = {
  DAY_NAMES,
  parseTimeToMinutes,
  validateAvailability,
};
