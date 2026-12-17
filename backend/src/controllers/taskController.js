const { body, query, param, validationResult } = require('express-validator');
const Task = require('../models/Task');
const { DateTime } = require('luxon');
const { onTaskCreated, onTaskUpdated, onTaskDeleted } = require('../utils/scheduleHooks');
const { emitToUser } = require('../sockets');

// ── Validation rule sets ──────────────────────────────────────────────────────

const createRules = [
  body('title').trim().notEmpty().withMessage('Title is required')
    .isLength({ max: 200 }).withMessage('Title max 200 chars'),
  body('subject').optional().trim().isLength({ max: 100 }),
  body('description').optional().trim().isLength({ max: 1000 }),
  body('deadline')
    .notEmpty().withMessage('Deadline is required')
    .isISO8601().withMessage('Deadline must be a valid date')
    .custom((val) => {
      if (new Date(val) <= new Date()) throw new Error('Deadline must be in the future');
      return true;
    }),
  body('estimatedDuration')
    .notEmpty().withMessage('estimatedDuration is required')
    .isInt({ min: 1, max: Number.MAX_SAFE_INTEGER }).withMessage('estimatedDuration must be a positive integer (minutes)').bail().toInt(),
  body('priority')
    .optional()
    .isIn(['low', 'medium', 'high']).withMessage('priority must be low, medium, or high'),
];

const updateRules = [
  body('title').optional().trim().notEmpty().withMessage('Title cannot be blank')
    .isLength({ max: 200 }),
  body('subject').optional().trim().isLength({ max: 100 }),
  body('description').optional().trim().isLength({ max: 1000 }),
  body('deadline')
    .optional()
    .isISO8601().withMessage('Deadline must be a valid date')
    .custom((val) => {
      if (new Date(val) <= new Date()) throw new Error('Deadline must be in the future');
      return true;
    }),
  body('estimatedDuration')
    .optional()
    .isInt({ min: 1, max: Number.MAX_SAFE_INTEGER }).withMessage('estimatedDuration must be a positive integer').bail().toInt(),
  body('remainingDuration')
    .optional()
    .isInt({ min: 0, max: Number.MAX_SAFE_INTEGER }).withMessage('remainingDuration must be >= 0').bail().toInt(),
  body('priority')
    .optional()
    .isIn(['low', 'medium', 'high']).withMessage('priority must be low, medium, or high'),
  body('status')
    .optional()
    .isIn(['pending', 'in_progress', 'completed']).withMessage('Invalid status'),
];

const listRules = [
  query('status').optional().isIn(['pending', 'in_progress', 'completed']),
  query('subject').optional().isString().bail().trim(),
  query('deadlineFrom').optional().isISO8601().withMessage('deadlineFrom must be a valid date'),
  query('deadlineTo').optional().isISO8601().withMessage('deadlineTo must be a valid date'),
  query('sort').optional().isIn(['deadline', 'priority', '-deadline', '-priority']),
];

// ── Shared helper ─────────────────────────────────────────────────────────────

const validate = (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(422).json({ success: false, errors: errors.array() });
    return false;
  }
  return true;
};

// ── Priority sort order (for in-memory sort when needed) ──────────────────────
const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 };

// ── Controllers ───────────────────────────────────────────────────────────────

const createTask = async (req, res, next) => {
  try {
    if (!validate(req, res)) return;

    const { title, subject, description, deadline, estimatedDuration, priority } = req.body;

    const task = await Task.create({
      userId: req.user._id,
      title,
      subject,
      description,
      deadline: new Date(deadline),
      estimatedDuration,
      // remainingDuration defaults to estimatedDuration via pre-save hook
      priority: priority ?? 'medium',
      status: 'pending',
    });

    // ── Schedule hook ─────────────────────────────────────────────────────
    await onTaskCreated(req.user._id, task._id);
    emitToUser(req.user._id, 'task:updated', { action: 'created', task });

    res.status(201).json({ success: true, task });
  } catch (err) {
    next(err);
  }
};

const getTasks = async (req, res, next) => {
  try {
    if (!validate(req, res)) return;

    const { status, subject, deadlineFrom, deadlineTo, sort } = req.query;

    // Always scope to the logged-in user — ownership is in the query itself
    const filter = { userId: req.user._id };

    if (status)  filter.status  = status;
    if (subject) filter.subject = { $regex: subject.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'), $options: 'i' };
    if (deadlineFrom || deadlineTo) {
      filter.deadline = {};
      const zone = req.user.preferences?.timezone || 'Asia/Kolkata';
      const dateOnly = /^\d{4}-\d{2}-\d{2}$/;
      if (deadlineFrom) filter.deadline.$gte = dateOnly.test(deadlineFrom)
        ? DateTime.fromISO(deadlineFrom, { zone }).startOf('day').toJSDate()
        : new Date(deadlineFrom);
      if (deadlineTo) filter.deadline.$lte = dateOnly.test(deadlineTo)
        ? DateTime.fromISO(deadlineTo, { zone }).endOf('day').toJSDate()
        : new Date(deadlineTo);
    }

    // Build mongoose sort object
    let mongoSort = { deadline: 1 }; // default: soonest deadline first
    if (sort === 'priority' || sort === '-priority') {
      // Priority is an enum string, not a number, so we sort in JS after fetch
      mongoSort = { deadline: 1 };
    } else if (sort === '-deadline') {
      mongoSort = { deadline: -1 };
    }

    const tasks = await Task.find(filter).sort(mongoSort);

    // Apply priority sort in JS (high → medium → low)
    if (sort === 'priority') {
      tasks.sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);
    } else if (sort === '-priority') {
      tasks.sort((a, b) => PRIORITY_ORDER[b.priority] - PRIORITY_ORDER[a.priority]);
    }

    res.json({ success: true, count: tasks.length, tasks });
  } catch (err) {
    next(err);
  }
};

const getTask = async (req, res, next) => {
  try {
    // userId in the query = ownership check + 404 on mismatch (no info leak)
    const task = await Task.findOne({
      _id: req.params.id,
      userId: req.user._id,
    });

    if (!task) return res.status(404).json({ success: false, message: 'Task not found' });

    res.json({ success: true, task });
  } catch (err) {
    // CastError = malformed ObjectId — treat as 404
    if (err.name === 'CastError') {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }
    next(err);
  }
};

const updateTask = async (req, res, next) => {
  try {
    if (!validate(req, res)) return;

    const existing = await Task.findOne({ _id: req.params.id, userId: req.user._id });
    if (!existing) return res.status(404).json({ success: false, message: 'Task not found' });

    const { title, subject, description, priority, estimatedDuration, remainingDuration, status, deadline } = req.body;

    // Whitelist mutable scalar fields explicitly to prevent mass assignment (e.g. overwriting userId)
    if (title !== undefined) existing.title = title;
    if (subject !== undefined) existing.subject = subject;
    if (description !== undefined) existing.description = description;
    if (priority !== undefined) existing.priority = priority;
    if (deadline) existing.deadline = new Date(deadline);

    const wasCompleted = existing.status === 'completed';
    const reopening = wasCompleted && status !== undefined && status !== 'completed';
    const oldEstimate = existing.estimatedDuration;
    const oldRemaining = existing.remainingDuration ?? oldEstimate;
    const workDone = Math.max(0, oldEstimate - oldRemaining);

    if (estimatedDuration !== undefined) {
      existing.estimatedDuration = estimatedDuration;
      existing.remainingDuration = Math.max(0, estimatedDuration - workDone);
    }

    // ── Explicit remainingDuration override (e.g. after a session) ────────
    if (remainingDuration !== undefined) {
      if (remainingDuration > existing.estimatedDuration) {
        return res.status(422).json({
          success: false,
          message: 'remainingDuration cannot exceed estimatedDuration',
        });
      }
      existing.remainingDuration = remainingDuration;
    }

    if (reopening && remainingDuration === undefined && !existing.remainingDuration) {
      existing.remainingDuration = existing.estimatedDuration;
    }

    if (status && status !== 'completed' && existing.remainingDuration === 0) {
      return res.status(422).json({ success: false, message: 'An open task must have study time remaining.' });
    }

    if (status === 'completed' || (wasCompleted && !reopening) || existing.remainingDuration === 0) {
      existing.remainingDuration = 0;
      existing.status = 'completed';
      existing.completedAt ??= new Date();
    } else {
      existing.status = status ?? existing.status;
      existing.completedAt = null;
    }
    await existing.save(); // runs pre-save validators

    // ── Schedule hook ─────────────────────────────────────────────────────
    await onTaskUpdated(req.user._id, existing._id);

    const updated = existing;
    if (updated?.status === 'completed') {
      emitToUser(req.user._id, 'task:completed', { action: 'completed', task: updated });
    } else {
      emitToUser(req.user._id, 'task:updated', { action: 'updated', task: updated });
    }
    res.json({ success: true, task: updated });
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }
    next(err);
  }
};

const deleteTask = async (req, res, next) => {
  try {
    const task = await Task.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
    if (!task) return res.status(404).json({ success: false, message: 'Task not found' });

    // ── Schedule hook ─────────────────────────────────────────────────────
    await onTaskDeleted(req.user._id, task._id);
    emitToUser(req.user._id, 'task:updated', { action: 'deleted', taskId: String(task._id) });

    res.json({ success: true, message: 'Task deleted' });
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }
    next(err);
  }
};

module.exports = {
  createTask,  createRules,
  getTasks,    listRules,
  getTask,
  updateTask,  updateRules,
  deleteTask,
};
