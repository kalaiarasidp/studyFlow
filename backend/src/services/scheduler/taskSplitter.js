/**
 * Pure task-splitting utilities for the StudyFlow EDF scheduler.
 * No database, Express, or Socket.IO dependencies.
 */

/**
 * Determine how many minutes to allocate for the next study session
 * of a task within the current slot and daily limit, avoiding tiny
 * unschedulable leftover fragments (< minSessionMinutes).
 *
 * @param {Object} params
 * @param {number} params.taskRemaining - Minutes still needed by the task (> 0)
 * @param {number} params.slotRemaining - Available minutes in the current slot before task deadline
 * @param {number} params.dailyLeft - Remaining daily study capacity for the slot's local day
 * @param {number} params.preferredSessionMinutes - Target session duration
 * @param {number} params.minSessionMinutes - Minimum acceptable session duration
 * @returns {number} Minutes to allocate (0 if no valid session fits here)
 */
function allocateSessionMinutes({
  taskRemaining,
  slotRemaining,
  dailyLeft,
  preferredSessionMinutes,
  minSessionMinutes,
}) {
  if (taskRemaining <= 0 || slotRemaining <= 0 || dailyLeft <= 0) {
    return 0;
  }

  // If the entire task itself is smaller than minSessionMinutes, schedule it
  // as one indivisible block whenever the slot and daily cap can fit it whole.
  if (taskRemaining < minSessionMinutes) {
    return slotRemaining >= taskRemaining && dailyLeft >= taskRemaining
      ? taskRemaining
      : 0;
  }

  const maxAlloc = Math.min(
    preferredSessionMinutes,
    taskRemaining,
    slotRemaining,
    dailyLeft
  );

  if (maxAlloc < minSessionMinutes) {
    return 0;
  }

  const leftover = taskRemaining - maxAlloc;

  // Avoid leaving an orphan tail shorter than minSessionMinutes.
  if (leftover > 0 && leftover < minSessionMinutes) {
    const pulledBack = taskRemaining - minSessionMinutes;
    if (pulledBack >= minSessionMinutes && pulledBack <= maxAlloc) {
      return pulledBack;
    }

    // taskRemaining is between minSessionMinutes and 2 * minSessionMinutes,
    // and maxAlloc couldn't take the whole task at once. Skip this tight cap
    // so a larger slot/day can absorb the whole task in one session.
    return 0;
  }

  return maxAlloc;
}

/**
 * Split a total duration (in minutes) into a sequence of session lengths
 * respecting preferredSessionMinutes and minSessionMinutes without leaving
 * tiny trailing fragments.
 *
 * @param {number} totalMinutes
 * @param {Object} [options]
 * @param {number} [options.preferredSessionMinutes=50]
 * @param {number} [options.minSessionMinutes=20]
 * @returns {number[]} Array of session durations summing to totalMinutes (or [] if <= 0)
 */
function splitTask(
  totalMinutes,
  { preferredSessionMinutes = 50, minSessionMinutes = 20 } = {}
) {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) {
    return [];
  }

  const chunks = [];
  let remaining = Math.round(totalMinutes);

  while (remaining > 0) {
    const next = allocateSessionMinutes({
      taskRemaining: remaining,
      slotRemaining: remaining,
      dailyLeft: remaining,
      preferredSessionMinutes,
      minSessionMinutes,
    });

    if (next <= 0) break;
    chunks.push(next);
    remaining -= next;
  }

  return chunks;
}

module.exports = {
  allocateSessionMinutes,
  splitTask,
};
