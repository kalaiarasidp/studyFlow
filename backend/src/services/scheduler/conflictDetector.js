const { getDayKey, isIntervalInsideAvailability } = require('./slotBuilder');

/**
 * Validate a schedule against all 5 StudyFlow scheduling invariants:
 * 1. OVERLAP: two active sessions overlap in time
 * 2. OUTSIDE_AVAILABILITY: a scheduled session falls outside weekly availability
 * 3. DAILY_LIMIT_EXCEEDED: total study minutes on a local day exceed maxDailyStudyMinutes
 * 4. AFTER_DEADLINE: a scheduled session finishes after its task's deadline
 * 5. OVER_ALLOCATION: total scheduled minutes for a task exceed its remainingDuration
 *
 * @param {Array<Object>} sessions
 * @param {Object} constraints
 * @param {Array<Object>} [constraints.availability=[]]
 * @param {Object} [constraints.preferences={}]
 * @param {Array<Object>} [constraints.tasks=[]]
 * @returns {Array<{
 *   type: 'OVERLAP' | 'OUTSIDE_AVAILABILITY' | 'DAILY_LIMIT_EXCEEDED' | 'AFTER_DEADLINE' | 'OVER_ALLOCATION',
 *   message: string,
 *   sessionIds: string[],
 *   taskId?: string,
 *   dayKey?: string
 * }>}
 */
function validateSchedule(sessions = [], constraints = {}) {
  const { availability = [], preferences = {}, tasks = [] } = constraints;
  const timezone = preferences.timezone ?? 'UTC';
  const maxDailyStudyMinutes = preferences.maxDailyStudyMinutes ?? Infinity;

  const violations = [];
  const taskMap = new Map();
  for (const task of tasks) {
    taskMap.set(String(task._id ?? task.id), task);
  }

  const activeSessions = sessions
    .filter((s) => s.status !== 'cancelled' && s.status !== 'missed')
    .map((s, idx) => ({
      raw: s,
      id: String(s._id ?? s.id ?? `session-${idx}`),
      taskId: String(s.taskId),
      startMs: new Date(s.startTime).getTime(),
      endMs: new Date(s.endTime).getTime(),
      plannedDuration:
        s.plannedDuration ??
        Math.round((new Date(s.endTime).getTime() - new Date(s.startTime).getTime()) / 60_000),
      actualDuration: s.actualDuration,
      status: s.status ?? 'scheduled',
    }));

  // Compare every intersecting pair. A long block can contain multiple
  // shorter blocks that don't overlap each other.
  const byTime = [...activeSessions].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  for (const [i, prev] of byTime.entries()) {
    for (let j = i + 1; j < byTime.length && byTime[j].startMs < prev.endMs; j += 1) {
      const curr = byTime[j];
      violations.push({
        type: 'OVERLAP',
        message: `Session ${prev.id} overlaps with ${curr.id}.`,
        sessionIds: [prev.id, curr.id],
      });
    }
  }

  // Track daily totals and per-task totals while checking per-session rules
  const minutesByDay = new Map();
  const sessionsByDay = new Map();
  const scheduledByTask = new Map();
  const sessionsByTask = new Map();

  for (const s of activeSessions) {
    // 2. OUTSIDE_AVAILABILITY (applies to scheduled sessions)
    if (
      s.status === 'scheduled' &&
      !isIntervalInsideAvailability(s.raw.startTime, s.raw.endTime, availability, timezone)
    ) {
      violations.push({
        type: 'OUTSIDE_AVAILABILITY',
        message: `Scheduled session ${s.id} falls outside user availability windows.`,
        sessionIds: [s.id],
        taskId: s.taskId,
      });
    }

    // 4. AFTER_DEADLINE (applies to scheduled sessions)
    const task = taskMap.get(s.taskId);
    if (s.status === 'scheduled' && task && task.deadline) {
      const deadlineMs = new Date(task.deadline).getTime();
      if (s.endMs > deadlineMs) {
        violations.push({
          type: 'AFTER_DEADLINE',
          message: `Scheduled session ${s.id} ends after deadline for task ${s.taskId}.`,
          sessionIds: [s.id],
          taskId: s.taskId,
        });
      }
    }

    // Accumulate daily usage in user's timezone
    const dayKey = s.raw.dayKey ?? getDayKey(s.raw.startTime, timezone);
    const used = s.status === 'completed' ? (s.actualDuration ?? s.plannedDuration) : s.plannedDuration;
    minutesByDay.set(dayKey, (minutesByDay.get(dayKey) ?? 0) + used);
    if (!sessionsByDay.has(dayKey)) sessionsByDay.set(dayKey, []);
    sessionsByDay.get(dayKey).push(s.id);

    // Accumulate future scheduled minutes per task
    if (s.status === 'scheduled') {
      scheduledByTask.set(s.taskId, (scheduledByTask.get(s.taskId) ?? 0) + s.plannedDuration);
      if (!sessionsByTask.has(s.taskId)) sessionsByTask.set(s.taskId, []);
      sessionsByTask.get(s.taskId).push(s.id);
    }
  }

  // 3. DAILY_LIMIT_EXCEEDED
  for (const [dayKey, totalMinutes] of minutesByDay.entries()) {
    if (totalMinutes > maxDailyStudyMinutes) {
      violations.push({
        type: 'DAILY_LIMIT_EXCEEDED',
        message: `Study time on ${dayKey} (${totalMinutes} min) exceeds maxDailyStudyMinutes (${maxDailyStudyMinutes} min).`,
        sessionIds: sessionsByDay.get(dayKey) ?? [],
        dayKey,
      });
    }
  }

  // 5. OVER_ALLOCATION
  for (const [taskId, totalScheduled] of scheduledByTask.entries()) {
    const task = taskMap.get(taskId);
    if (!task) continue;
    const remainingCap = task.remainingDuration ?? task.estimatedDuration;
    if (remainingCap != null && totalScheduled > remainingCap) {
      violations.push({
        type: 'OVER_ALLOCATION',
        message: `Task ${taskId} is allocated ${totalScheduled} min, exceeding remainingDuration (${remainingCap} min).`,
        sessionIds: sessionsByTask.get(taskId) ?? [],
        taskId,
      });
    }
  }

  return violations;
}

module.exports = {
  validateSchedule,
};
