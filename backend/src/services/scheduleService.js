const mongoose = require('mongoose');
const User = require('../models/User');
const Task = require('../models/Task');
const Schedule = require('../models/Schedule');
const StudySession = require('../models/StudySession');
const { generateSchedule } = require('./scheduler/edfScheduler');
const { validateSchedule } = require('./scheduler/conflictDetector');
const { emitToUser } = require('../sockets');
const notificationService = require('./notificationService');

// Per-user in-process mutex map to prevent concurrent regenerations from racing
const userLocks = new Map();

/**
 * Serialize async operations per userId so rapid back-to-back mutations
 * (e.g. creating/updating multiple tasks) never interleave or create
 * duplicate active schedules.
 */
function runWithUserLock(userId, fn) {
  const key = String(userId);
  const previous = userLocks.get(key) ?? Promise.resolve();

  const current = previous.then(fn, fn);
  const tail = current.then(
    () => {
      if (userLocks.get(key) === tail) userLocks.delete(key);
    },
    () => {
      if (userLocks.get(key) === tail) userLocks.delete(key);
    }
  );

  userLocks.set(key, tail);
  return current;
}

/**
 * Detect MongoDB errors where multi-document transactions cannot be used
 * (e.g. standalone mongod without a replica set, or unmocked disconnected state).
 */
function isTransactionUnsupportedError(err) {
  const candidates = [err, err?.originalError, err?.cause].filter(Boolean);
  return candidates.some((e) => {
    const msg = e?.message ?? '';
    return (
      e?.code === 20 ||
      e?.codeName === 'IllegalOperation' ||
      e?.name === 'MongoNotConnectedError' ||
      /Transaction numbers are only allowed on a replica set/i.test(msg) ||
      /does not support retryable writes/i.test(msg) ||
      /Client must be connected/i.test(msg)
    );
  });
}

/**
 * Compute and persist a new Schedule + StudySessions for `userId`.
 *
 * @param {string|Object} userId
 * @param {Object} [options]
 * @param {'generate'|'regenerate'} [options.mode='regenerate']
 * @param {Date} [options.now=new Date()]
 */
async function executeScheduleBuild(userId, { mode = 'regenerate', now = new Date() } = {}) {
  const nowDate = now instanceof Date ? now : new Date(now);

  // 1. Load user (availability + preferences), incomplete tasks, and existing sessions
  const [user, tasks, latestSchedule] = await Promise.all([
    User.findById(userId).select('availability preferences').lean(),
    Task.find({ userId, status: { $ne: 'completed' } }).lean(),
    Schedule.findOne({ userId }).sort({ version: -1 }).select('version').lean(),
  ]);

  if (!user) {
    const err = new Error('User not found');
    err.statusCode = 404;
    throw err;
  }

  // Both entry points replace the future plan and must respect time that
  // has already been used or is reserved by a session in progress.
  const existingSessions = await StudySession.find({
    userId,
    $or: [
      { status: 'completed' },
      { status: 'scheduled', startTime: { $lte: nowDate }, endTime: { $gt: nowDate } },
    ],
  }).lean();

  // 2. Run pure EDF scheduler
  const result = generateSchedule({
    tasks,
    availability: user.availability ?? [],
    preferences: user.preferences ?? {},
    now: nowDate,
    existingSessions,
  });

  // 3. Explicit safety validation before touching database state
  const violations = validateSchedule(result.sessions, {
    availability: user.availability ?? [],
    preferences: user.preferences ?? {},
    tasks,
  });

  if (violations.length > 0) {
    const err = new Error(
      `Generated schedule failed validation: ${violations.map((v) => v.message).join(' | ')}`
    );
    err.statusCode = 500;
    throw err;
  }

  const nextVersion = (latestSchedule?.version ?? 0) + 1;

  // 4. Persist atomically: try MongoDB transaction first, fall back to safe staged ordering
  const persistWithSession = async (dbSession = null) => {
    const sessionOpt = dbSession ? { session: dbSession } : {};

    if (dbSession) {
      // Transactional path: all writes commit or abort atomically
      await Schedule.updateMany(
        { userId, status: 'active' },
        { $set: { status: 'superseded' } },
        sessionOpt
      );

      // Delete future 'scheduled' sessions from superseded schedules (keep completed/missed/past)
      await StudySession.deleteMany(
        {
          userId,
          status: 'scheduled',
          startTime: { $gt: nowDate },
        },
        sessionOpt
      );

      const [newSchedule] = await Schedule.create(
        [
          {
            userId,
            version: nextVersion,
            generatedAt: nowDate,
            generationTimeMs: result.generationTimeMs,
            status: 'active',
            infeasibleTasks: result.infeasibleTasks,
            warnings: result.warnings,
          },
        ],
        sessionOpt
      );

      let createdSessions = [];
      if (result.sessions.length > 0) {
        const docs = result.sessions.map((s) => ({
          userId,
          taskId: s.taskId,
          scheduleId: newSchedule._id,
          startTime: s.startTime,
          endTime: s.endTime,
          plannedDuration: s.plannedDuration,
          status: 'scheduled',
        }));
        createdSessions = await StudySession.insertMany(docs, sessionOpt);
      }

      return { schedule: newSchedule, sessions: createdSessions };
    }

    // Safe-ordering fallback (for standalone MongoDB without replica set):
    // Stage the new Schedule as 'superseded' first so GET /current never sees partial state.
    const stagedSchedule = await Schedule.create({
      userId,
      version: nextVersion,
      generatedAt: nowDate,
      generationTimeMs: result.generationTimeMs,
      status: 'superseded',
      infeasibleTasks: result.infeasibleTasks,
      warnings: result.warnings,
    });

    let createdSessions = [];
    try {
      if (result.sessions.length > 0) {
        const docs = result.sessions.map((s) => ({
          userId,
          taskId: s.taskId,
          scheduleId: stagedSchedule._id,
          startTime: s.startTime,
          endTime: s.endTime,
          plannedDuration: s.plannedDuration,
          status: 'scheduled',
        }));
        createdSessions = await StudySession.insertMany(docs);
      }

      // Readers pick the highest active version. Publish first so a failed
      // activation cannot leave the user without their previous schedule.
      stagedSchedule.status = 'active';
      await stagedSchedule.save();
    } catch (err) {
      // Roll back staged records so the previous active schedule stays intact
      await StudySession.deleteMany({ scheduleId: stagedSchedule._id }).catch(() => {});
      await Schedule.deleteOne({ _id: stagedSchedule._id }).catch(() => {});
      throw err;
    }

    // Publication is the commit point. Cleanup failures must never roll it back.
    try {
      await Schedule.updateMany(
        { userId, status: 'active', version: { $lt: nextVersion }, _id: { $ne: stagedSchedule._id } },
        { $set: { status: 'superseded' } }
      );
      await StudySession.deleteMany({
        userId,
        scheduleId: { $ne: stagedSchedule._id },
        status: 'scheduled',
        startTime: { $gt: nowDate },
      });
    } catch (err) {
      console.error('Schedule published, cleanup pending until next regeneration', err.message);
    }
    return { schedule: stagedSchedule, sessions: createdSessions };
  };

  let persisted;
  let mongoSession = null;
  const topologyType = mongoose.connection?.client?.topology?.description?.type;
  const isStandalone = topologyType === 'Single' && !mongoose.startSession?.mock;

  if (isStandalone) {
    persisted = await persistWithSession(null);
  } else {
    try {
      mongoSession = await mongoose.startSession();
      let txResult;
      await mongoSession.withTransaction(async () => {
        txResult = await persistWithSession(mongoSession);
      });
      persisted = txResult;
    } catch (err) {
      if (isTransactionUnsupportedError(err)) {
        persisted = await persistWithSession(null);
      } else {
        throw err;
      }
    } finally {
      if (mongoSession) {
        await mongoSession.endSession().catch(() => {});
      }
    }
  }

  const payload = {
    action: mode === 'regenerate' ? 'regenerated' : 'generated',
    version: persisted.schedule.version,
    scheduleId: String(persisted.schedule._id),
    generationTimeMs: result.generationTimeMs,
  };

  if (mode === 'regenerate') {
    emitToUser(userId, 'schedule:regenerated', payload);
    await notificationService
      .createNotification(
        userId,
        'schedule_generated',
        `Schedule regenerated (v${persisted.schedule.version}) with ${persisted.sessions.length} study session${persisted.sessions.length === 1 ? '' : 's'}.`
      )
      .catch(() => {});
  }
  emitToUser(userId, 'schedule:updated', payload);

  if (result.infeasibleTasks.length > 0) {
    const taskMap = new Map(tasks.map((t) => [String(t._id), t]));
    for (const item of result.infeasibleTasks) {
      const taskTitle = taskMap.get(String(item.taskId))?.title ?? 'Task';
      await notificationService
        .createNotification(
          userId,
          'task_infeasible',
          `Task "${taskTitle}" cannot fit before its deadline (${item.shortfallMinutes} min short).`,
          { taskId: item.taskId }
        )
        .catch(() => {});
    }
  }

  return {
    schedule: persisted.schedule,
    sessions: persisted.sessions,
    infeasibleTasks: result.infeasibleTasks,
    warnings: result.warnings,
    generationTimeMs: result.generationTimeMs,
  };
}

/**
 * Generate a fresh schedule for `userId` (marks previous schedule superseded).
 */
function generateForUser(userId, options = {}) {
  return runWithUserLock(userId, () =>
    executeScheduleBuild(userId, { ...options, mode: 'generate' })
  );
}

/**
 * Regenerate the schedule for `userId`, preserving completed, missed, and past/in-progress
 * sessions while recomputing future scheduled sessions from current remaining durations.
 */
function regenerateForUser(userId, options = {}) {
  return runWithUserLock(userId, () =>
    executeScheduleBuild(userId, { ...options, mode: 'regenerate' })
  );
}

/**
 * Fetch the active schedule with its sessions populated with task details.
 */
async function getCurrentSchedule(userId) {
  const schedule = await Schedule.findOne({ userId, status: 'active' })
    .sort({ version: -1 })
    .populate('infeasibleTasks.taskId', 'title subject priority deadline status')
    .lean();

  if (!schedule) {
    return {
      schedule: null,
      sessions: [],
      warnings: [],
      infeasibleTasks: [],
    };
  }

  const sessions = await StudySession.find({
    userId,
    $or: [
      { scheduleId: schedule._id },
      { status: { $in: ['completed', 'missed'] } },
      { status: 'scheduled', startTime: { $lte: schedule.generatedAt }, endTime: { $gt: schedule.generatedAt } },
    ],
  })
    .sort({ startTime: 1 })
    .populate('taskId', 'title subject priority deadline status estimatedDuration remainingDuration')
    .lean({ virtuals: true });

  return {
    schedule,
    sessions,
    warnings: schedule.warnings ?? [],
    infeasibleTasks: schedule.infeasibleTasks ?? [],
  };
}

/**
 * Fetch all schedule versions for `userId`, newest first.
 */
async function getScheduleHistory(userId) {
  return Schedule.find({ userId })
    .sort({ version: -1 })
    .populate('infeasibleTasks.taskId', 'title subject deadline')
    .lean();
}

module.exports = {
  runWithUserLock,
  generateForUser,
  regenerateForUser,
  getCurrentSchedule,
  getScheduleHistory,
};
