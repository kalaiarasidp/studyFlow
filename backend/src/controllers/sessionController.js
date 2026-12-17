const mongoose = require('mongoose');
const { body, validationResult } = require('express-validator');
const StudySession = require('../models/StudySession');
const Task = require('../models/Task');
const Schedule = require('../models/Schedule');
const User = require('../models/User');
const { validateSchedule } = require('../services/scheduler/conflictDetector');
const { isIntervalInsideAvailability } = require('../services/scheduler/slotBuilder');
const scheduleService = require('../services/scheduleService');
const { emitToUser } = require('../sockets');
const notificationService = require('../services/notificationService');

const MS_PER_MINUTE = 60_000;

const completeRules = [
  body('actualDuration')
    .optional()
    .isInt({ min: 0, max: Number.MAX_SAFE_INTEGER })
    .withMessage('actualDuration must be a non-negative integer (minutes)')
    .bail()
    .toInt(),
];

const rescheduleRules = [
  body('startTime')
    .notEmpty()
    .withMessage('startTime is required')
    .isISO8601({ strict: true })
    .withMessage('startTime must be a valid ISO-8601 date')
    .bail()
    .custom((value) => Number.isFinite(Date.parse(value))),
  body('endTime')
    .optional()
    .isISO8601({ strict: true })
    .withMessage('endTime must be a valid ISO-8601 date')
    .bail()
    .custom((value) => Number.isFinite(Date.parse(value))),
];

const validateRequest = (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const list = errors.array();
    res.status(422).json({
      success: false,
      message: list[0]?.msg ?? 'Validation failed',
      errors: list,
    });
    return false;
  }
  return true;
};

const VIOLATION_REASON = {
  OVERLAP: 'New time overlaps with another study session.',
  OUTSIDE_AVAILABILITY: 'New time falls outside your weekly availability windows.',
  AFTER_DEADLINE: "New end time is after the task's deadline.",
};

async function refreshPlanAfterRecording(userId) {
  try {
    await scheduleService.regenerateForUser(userId);
    return { regenerated: true };
  } catch (error) {
    console.error('Schedule refresh after session recording failed:', error.message);
    return {
      regenerated: false,
      scheduleWarning: 'Your session was saved. Use Regenerate Schedule to refresh your plan.',
    };
  }
}

// Keep the session and task in one transaction on a replica set. On a
// standalone server serialize writes and undo the first save on failure.
async function recordCompletion(userId, sessionId, duration, dbSession) {
  const options = dbSession ? { session: dbSession } : {};
  const session = await StudySession.findOne({ _id: sessionId, userId }, null, options);
  if (!session) throw Object.assign(new Error('Session not found'), { statusCode: 404 });
  if (session.status !== 'scheduled') {
    throw Object.assign(new Error('This session has already been recorded.'), { statusCode: 409 });
  }
  const task = await Task.findOne({ _id: session.taskId, userId }, null, options);
  if (!task) throw Object.assign(new Error('Task not found'), { statusCode: 404 });
  if (task.status === 'completed') {
    throw Object.assign(new Error('This task is already complete.'), { statusCode: 409 });
  }

  const actualDuration = duration ?? session.plannedDuration;
  const remaining = task.remainingDuration ?? task.estimatedDuration;
  task.remainingDuration = Math.max(0, remaining - actualDuration);
  task.status = task.remainingDuration === 0 ? 'completed' : 'in_progress';
  task.completedAt = task.remainingDuration === 0 ? new Date() : null;
  session.status = 'completed';
  session.actualDuration = actualDuration;
  await session.save(options);
  try {
    await task.save(options);
  } catch (error) {
    if (!dbSession) {
      session.status = 'scheduled';
      session.actualDuration = null;
      await session.save();
    }
    throw error;
  }
  return { session, task, actualDuration };
}

const completeSession = async (req, res, next) => {
  try {
    if (!validateRequest(req, res)) return;

    const userId = req.user._id;
    const { session, task, actualDuration } = await scheduleService.runWithUserLock(userId, () => {
      const save = (dbSession) => recordCompletion(userId, req.params.id, req.body?.actualDuration, dbSession);
      const topology = mongoose.connection.client?.topology?.description?.type;
      return ['ReplicaSetWithPrimary', 'Sharded', 'LoadBalanced'].includes(topology)
        ? mongoose.connection.transaction(save)
        : save(null);
    });
    const action = task.status === 'completed' ? 'completed' : 'updated';
    emitToUser(userId, `task:${action}`, { action, task });

    emitToUser(req.user._id, 'session:updated', { action: 'completed', session });
    const scheduleUpdate = task.remainingDuration > 0 || actualDuration !== session.plannedDuration
      ? await refreshPlanAfterRecording(userId)
      : { regenerated: false };

    res.json({
      success: true,
      session,
      task,
      ...scheduleUpdate,
    });
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(404).json({ success: false, message: 'Session not found' });
    }
    next(err);
  }
};

/**
 * POST /api/sessions/:id/miss
 */
const missSession = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const session = await scheduleService.runWithUserLock(userId, async () => {
      const current = await StudySession.findOne({ _id: req.params.id, userId });
      if (!current) throw Object.assign(new Error('Session not found'), { statusCode: 404 });
      if (current.status !== 'scheduled') {
        throw Object.assign(new Error('This session has already been recorded.'), { statusCode: 409 });
      }
      current.status = 'missed';
      current.actualDuration = 0;
      await current.save();
      return current;
    });

    // Leave task.remainingDuration unchanged and trigger regeneration so missed minutes are re-planned
    emitToUser(userId, 'session:updated', { action: 'missed', session });
    const scheduleUpdate = await refreshPlanAfterRecording(userId);

    const taskInfo =
      mongoose.connection.readyState === 1
        ? await Task.findOne({ _id: session.taskId, userId: req.user._id })
            .select('title')
            .lean()
            .catch(() => null)
        : null;
    await notificationService
      .createNotification(
        req.user._id,
        'session_missed',
        `Missed study session${taskInfo?.title ? ` for "${taskInfo.title}"` : ''}. ${scheduleUpdate.regenerated ? 'Your schedule was updated.' : 'Regenerate your schedule to replan the missed time.'}`,
        { taskId: session.taskId }
      )
      .catch(() => {});

    res.json({
      success: true,
      session,
      ...scheduleUpdate,
    });
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(404).json({ success: false, message: 'Session not found' });
    }
    next(err);
  }
};

/**
 * PUT /api/sessions/:id/reschedule
 */
const moveSession = async (req, res, next) => {
  try {
    if (!validateRequest(req, res)) return;

    const session = await StudySession.findOne({
      _id: req.params.id,
      userId: req.user._id,
    });

    if (!session) {
      return res.status(404).json({ success: false, message: 'Session not found' });
    }

    if (session.status !== 'scheduled') {
      return res.status(409).json({
        success: false,
        message: `Only scheduled sessions can be rescheduled (current status: "${session.status}")`,
      });
    }

    const newStart = new Date(req.body.startTime);
    const newEnd = req.body.endTime
      ? new Date(req.body.endTime)
      : new Date(newStart.getTime() + session.plannedDuration * MS_PER_MINUTE);

    if (newStart.getTime() <= Date.now()) {
      return res.status(422).json({ success: false, message: 'Choose a start time in the future.' });
    }

    if (newEnd <= newStart) {
      return res.status(422).json({
        success: false,
        message: 'endTime must be after startTime',
      });
    }

    const newDuration = (newEnd.getTime() - newStart.getTime()) / MS_PER_MINUTE;
    if (!Number.isInteger(newDuration) || newDuration < 1) {
      return res.status(422).json({
        success: false,
        message: 'Session length must be a positive whole number of minutes',
      });
    }

    const [user, task, activeSchedule] = await Promise.all([
      User.findById(req.user._id).select('availability preferences').lean(),
      Task.findOne({ _id: session.taskId, userId: req.user._id }).lean(),
      Schedule.findOne({ userId: req.user._id, status: 'active' }).sort({ version: -1 }).lean(),
    ]);
    if (!task || task.status === 'completed') {
      return res.status(409).json({ success: false, message: 'Only sessions for open tasks can be moved.' });
    }

    const otherSessionsQuery = activeSchedule
      ? {
          userId: req.user._id,
          _id: { $ne: session._id },
          $or: [
            { scheduleId: activeSchedule._id, status: 'scheduled' },
            { status: 'scheduled', startTime: { $lte: activeSchedule.generatedAt }, endTime: { $gt: activeSchedule.generatedAt } },
            { status: 'completed' },
          ],
        }
      : {
          userId: req.user._id,
          _id: { $ne: session._id },
          status: { $in: ['scheduled', 'completed'] },
        };

    const otherSessions = await StudySession.find(otherSessionsQuery).lean();

    const candidateSession = {
      _id: session._id,
      taskId: session.taskId,
      startTime: newStart,
      endTime: newEnd,
      plannedDuration: newDuration,
      status: 'scheduled',
    };

    const allViolations = validateSchedule([...otherSessions, candidateSession], {
      availability: user?.availability ?? [],
      preferences: user?.preferences ?? {},
      tasks: task ? [task] : [],
    });

    const sessionIdStr = String(session._id);
    const relevantViolations = allViolations.filter((v) =>
      v.sessionIds.includes(sessionIdStr)
    );

    if (relevantViolations.length > 0) {
      const reasons = relevantViolations.map(
        (v) => VIOLATION_REASON[v.type] ?? v.message
      );
      return res.status(422).json({
        success: false,
        message: reasons[0],
        errors: reasons,
        violations: relevantViolations,
      });
    }

    if (newDuration !== session.plannedDuration) {
      return res.status(422).json({ success: false, message: 'Choose a new start time without changing the session length.' });
    }

    const { breakMinutes = 0, timezone = 'UTC' } = user?.preferences ?? {};
    if (breakMinutes > 0 && otherSessions.some((other) => {
      const start = new Date(other.startTime);
      const end = new Date(other.endTime);
      const gap = Math.max(newStart - end, start - newEnd);
      if (gap < 0 || gap >= breakMinutes * MS_PER_MINUTE) return false;
      return isIntervalInsideAvailability(
        new Date(Math.min(start, newStart)),
        new Date(Math.max(end, newEnd)),
        user?.availability ?? [],
        timezone
      );
    })) {
      return res.status(422).json({ success: false, message: `Leave a ${breakMinutes}-minute break between sessions.` });
    }

    session.startTime = newStart;
    session.endTime = newEnd;
    if (activeSchedule) session.scheduleId = activeSchedule._id;
    await session.save();

    emitToUser(req.user._id, 'session:updated', { action: 'rescheduled', session });

    res.json({
      success: true,
      session,
    });
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(404).json({ success: false, message: 'Session not found' });
    }
    next(err);
  }
};

const rescheduleSession = (req, res, next) =>
  scheduleService.runWithUserLock(req.user._id, () => moveSession(req, res, next)).catch(next);

module.exports = {
  completeSession,
  completeRules,
  missSession,
  rescheduleSession,
  rescheduleRules,
};
