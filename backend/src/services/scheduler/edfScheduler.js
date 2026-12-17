const { buildSlots, getDayKey } = require('./slotBuilder');
const { allocateSessionMinutes } = require('./taskSplitter');
const { checkFeasibility } = require('./feasibilityChecker');
const { validateSchedule } = require('./conflictDetector');

const MS_PER_MINUTE = 60_000;
const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };

const DEFAULT_PREFERENCES = {
  maxDailyStudyMinutes: 240,
  preferredSessionMinutes: 50,
  minSessionMinutes: 20,
  breakMinutes: 10,
  timezone: 'Asia/Kolkata',
};

/**
 * Sort comparator for EDF + priority tie-breaking.
 */
function compareTasksEDF(a, b, remainingByTask) {
  const deadlineDiff = a.deadlineMs - b.deadlineMs;
  if (deadlineDiff !== 0) return deadlineDiff;

  const prioDiff = (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1);
  if (prioDiff !== 0) return prioDiff;

  const remA = remainingByTask.get(a.id) ?? 0;
  const remB = remainingByTask.get(b.id) ?? 0;
  if (remA !== remB) return remA - remB;

  return a.id.localeCompare(b.id);
}

/**
 * Pure constraint-aware EDF scheduling engine.
 *
 * @param {Object} params
 * @param {Array<Object>} [params.tasks=[]]
 * @param {Array<Object>} [params.availability=[]]
 * @param {Object} [params.preferences={}]
 * @param {Date} [params.now=new Date()]
 * @param {Array<Object>} [params.existingSessions=[]]
 * @returns {{
 *   sessions: Array<{
 *     taskId: string,
 *     startTime: Date,
 *     endTime: Date,
 *     plannedDuration: number,
 *     status: 'scheduled',
 *     dayKey: string
 *   }>,
 *   infeasibleTasks: Array<{ taskId: string, shortfallMinutes: number }>,
 *   warnings: string[],
 *   generationTimeMs: number
 * }}
 */
function generateSchedule({
  tasks = [],
  availability = [],
  preferences = {},
  now = new Date(),
  existingSessions = [],
} = {}) {
  const startTimer = performance.now();

  const prefs = { ...DEFAULT_PREFERENCES, ...preferences };
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowMs = nowDate.getTime();

  const activeTasks = tasks
    .filter((t) => t.status !== 'completed')
    .map((t) => {
      const id = String(t._id ?? t.id);
      const remaining = t.remainingDuration ?? t.estimatedDuration ?? 0;
      return {
        raw: t,
        id,
        title: t.title,
        priority: t.priority ?? 'medium',
        deadlineMs: new Date(t.deadline).getTime(),
        remaining,
      };
    })
    .filter((t) => t.remaining > 0);

  if (activeTasks.length === 0) {
    return {
      sessions: [],
      infeasibleTasks: [],
      warnings: [],
      generationTimeMs: Math.round((performance.now() - startTimer) * 100) / 100,
    };
  }

  // Remaining-minutes counter per task
  const remainingByTask = new Map();
  for (const t of activeTasks) {
    remainingByTask.set(t.id, t.remaining);
  }

  // Regeneration: keep completed sessions and in-flight scheduled sessions (started <= now < end);
  // discard future scheduled sessions (start > now) and missed/cancelled sessions.
  const keptSessions = [];
  const usedByDay = new Map();

  for (const s of existingSessions) {
    const startMs = new Date(s.startTime).getTime();
    const endMs = new Date(s.endTime).getTime();
    const isCompleted = s.status === 'completed';
    const isInProgress = s.status === 'scheduled' && startMs <= nowMs && endMs > nowMs;

    if (!isCompleted && !isInProgress) continue;

    keptSessions.push(s);
    const dayKey = getDayKey(s.startTime, prefs.timezone);
    const planned = s.plannedDuration ?? Math.round((endMs - startMs) / MS_PER_MINUTE);
    const used = isCompleted ? (s.actualDuration ?? planned) : planned;
    usedByDay.set(dayKey, (usedByDay.get(dayKey) ?? 0) + used);

    // In-progress scheduled sessions still reserve their task's remaining work
    if (isInProgress) {
      const tId = String(s.taskId);
      if (remainingByTask.has(tId)) {
        remainingByTask.set(tId, Math.max(0, remainingByTask.get(tId) - planned));
      }
    }
  }

  const latestDeadlineMs = Math.max(...activeTasks.map((t) => t.deadlineMs));

  // Build concrete free slots from `now` until `latestDeadline`
  const freeSlots = buildSlots({
    availability,
    timezone: prefs.timezone,
    startDate: nowDate,
    endDate: new Date(latestDeadlineMs),
    minSessionMinutes: 1, // allow tiny tasks < minSessionMinutes; taskSplitter enforces minSessionMinutes for normal tasks
    existingSessions: keptSessions,
    breakMinutes: prefs.breakMinutes,
  });

  const sessions = [];

  for (const slot of freeSlots) {
    let cursorMs = slot.startTime.getTime();
    const slotEndMs = slot.endTime.getTime();

    while (cursorMs < slotEndMs) {
      const slotRemaining = Math.floor((slotEndMs - cursorMs) / MS_PER_MINUTE);
      const dayUsed = usedByDay.get(slot.dayKey) ?? 0;
      const dailyLeft = prefs.maxDailyStudyMinutes - dayUsed;

      if (slotRemaining <= 0 || dailyLeft <= 0) break;

      // Eligible tasks: have remaining minutes > 0 and can fit at least a valid session before deadline
      const eligible = activeTasks.filter((t) => {
        const rem = remainingByTask.get(t.id) ?? 0;
        if (rem <= 0) return false;
        const minNeeded = Math.min(rem, prefs.minSessionMinutes);
        return cursorMs + minNeeded * MS_PER_MINUTE <= t.deadlineMs;
      });

      if (eligible.length === 0) break;

      eligible.sort((a, b) => compareTasksEDF(a, b, remainingByTask));

      // Try eligible tasks in EDF order; if taskSplitter returns 0 for the top task
      // (e.g. tight gap that would leave an orphan tail), try the next eligible task.
      let allocated = 0;
      let chosenTask = null;

      for (const candidate of eligible) {
        const taskRemaining = remainingByTask.get(candidate.id) ?? 0;
        const deadlineCap = Math.floor((candidate.deadlineMs - cursorMs) / MS_PER_MINUTE);
        const effectiveSlotCap = Math.min(slotRemaining, deadlineCap);

        const mins = allocateSessionMinutes({
          taskRemaining,
          slotRemaining: effectiveSlotCap,
          dailyLeft,
          preferredSessionMinutes: prefs.preferredSessionMinutes,
          minSessionMinutes: prefs.minSessionMinutes,
        });

        if (mins > 0) {
          allocated = mins;
          chosenTask = candidate;
          break;
        }
      }

      if (!chosenTask || allocated <= 0) break;

      const sessionStart = new Date(cursorMs);
      const sessionEnd = new Date(cursorMs + allocated * MS_PER_MINUTE);

      sessions.push({
        taskId: chosenTask.id,
        startTime: sessionStart,
        endTime: sessionEnd,
        plannedDuration: allocated,
        status: 'scheduled',
        dayKey: slot.dayKey,
      });

      remainingByTask.set(chosenTask.id, (remainingByTask.get(chosenTask.id) ?? 0) - allocated);
      usedByDay.set(slot.dayKey, dayUsed + allocated);

      // Advance cursor by session duration + breakMinutes
      cursorMs += (allocated + prefs.breakMinutes) * MS_PER_MINUTE;
    }
  }

  const feasibility = checkFeasibility({
    tasks: activeTasks.map((t) => t.raw),
    remainingByTask,
    availability,
    now: nowDate,
  });

  // Built-in safety check: validate generated sessions against all conflict rules
  const generatedViolations = validateSchedule(sessions, {
    availability,
    preferences: prefs,
    tasks: activeTasks.map((t) => t.raw),
  });

  // buildSlots already excludes kept intervals. Historical overlaps shouldn't
  // prevent the user from generating a new plan.
  if (generatedViolations.length > 0) {
    throw new Error(
      `Scheduler invariant violation detected: ${generatedViolations.map((v) => v.message).join(' | ')}`
    );
  }

  const generationTimeMs = Math.round((performance.now() - startTimer) * 100) / 100;

  return {
    sessions,
    infeasibleTasks: feasibility.infeasibleTasks,
    warnings: feasibility.warnings,
    generationTimeMs,
  };
}

module.exports = {
  generateSchedule,
  DEFAULT_PREFERENCES,
};
