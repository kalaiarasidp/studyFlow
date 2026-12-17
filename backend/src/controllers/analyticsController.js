const mongoose = require('mongoose');
const { query, validationResult } = require('express-validator');
const { DateTime } = require('luxon');
const Task = require('../models/Task');
const StudySession = require('../models/StudySession');
const Schedule = require('../models/Schedule');

const overviewRules = [
  query('range')
    .optional()
    .isIn(['7d', '30d', 'all'])
    .withMessage('range must be one of 7d, 30d, or all'),
];

const round1 = (num) => Math.round((Number(num) || 0) * 10) / 10;
const pct = (numerator, denominator) =>
  denominator > 0 ? round1((numerator / denominator) * 100) : 0;

/**
 * Build the ordered 7-day array [today-6 .. today] in `timezone`,
 * merging aggregated counts and zero-filling days with no completed study.
 */
function buildLast7DaysSeries(rawDays, timezone, now) {
  const byDate = new Map(rawDays.map((d) => [d._id, d]));
  const today = DateTime.fromJSDate(now, { zone: timezone }).startOf('day');
  const series = [];

  for (let offset = 6; offset >= 0; offset -= 1) {
    const dayKey = today.minus({ days: offset }).toISODate();
    const row = byDate.get(dayKey);
    const minutes = row?.minutes ?? 0;
    series.push({
      date: dayKey,
      minutes,
      hours: round1(minutes / 60),
      sessions: row?.sessions ?? 0,
    });
  }

  return series;
}

/**
 * Build chronological daily completion-rate trend points.
 */
function buildCompletionRateTrend(rawTrend, range, timezone, now) {
  const byDate = new Map(rawTrend.map((d) => [d._id, d]));

  if (range === 'all') {
    return rawTrend.map((row) => {
      const completed = row.completed ?? 0;
      const missed = row.missed ?? 0;
      const total = completed + missed;
      return {
        date: row._id,
        completed,
        missed,
        total,
        completionRate: total > 0 ? pct(completed, total) : null,
      };
    });
  }

  const days = range === '7d' ? 7 : 30;
  const today = DateTime.fromJSDate(now, { zone: timezone }).startOf('day');
  const series = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const dayKey = today.minus({ days: offset }).toISODate();
    const row = byDate.get(dayKey);
    const completed = row?.completed ?? 0;
    const missed = row?.missed ?? 0;
    const total = completed + missed;
    series.push({
      date: dayKey,
      completed,
      missed,
      total,
      completionRate: total > 0 ? pct(completed, total) : null,
    });
  }

  return series;
}

/**
 * GET /api/analytics/overview?range=7d|30d|all
 */
const getOverview = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const list = errors.array();
      return res.status(422).json({
        success: false,
        message: list[0]?.msg ?? 'Invalid query parameters',
        errors: list,
      });
    }

    const range = req.query.range || '30d';
    const now = new Date();
    const rawUserId = req.user._id;
    const userId =
      typeof rawUserId === 'string' && mongoose.Types.ObjectId.isValid(rawUserId)
        ? new mongoose.Types.ObjectId(rawUserId)
        : rawUserId;
    const timezone = req.user.preferences?.timezone || 'Asia/Kolkata';

    // Start of (today - 6 days) and end of today in user's local timezone for the 7-day & trend charts
    const today = DateTime.fromJSDate(now, { zone: timezone }).startOf('day');
    const sevenDaysStart = today.minus({ days: 6 }).toJSDate();
    const endOfToday = today.endOf('day').toJSDate();
    const rangeStart = range === 'all' ? null : today.minus({ days: range === '7d' ? 6 : 29 }).toJSDate();

    const taskSummaryMatch = rangeStart
      ? {
          userId,
          $or: [
            { createdAt: { $gte: rangeStart } },
            { deadline: { $gte: rangeStart } },
            { completedAt: { $gte: rangeStart } },
          ],
        }
      : { userId };

    const resolvedDeadlineMatch = {
      userId,
      $or: [{ status: 'completed' }, { deadline: { $lte: now } }],
      ...(rangeStart
        ? {
            $and: [
              {
                $or: [
                  { deadline: { $gte: rangeStart } },
                  { completedAt: { $gte: rangeStart } },
                ],
              },
            ],
          }
        : {}),
    };

    const sessionRangeMatch = {
      userId,
      ...(rangeStart ? { startTime: { $gte: rangeStart } } : {}),
    };

    const scheduleRangeMatch = {
      userId,
      ...(rangeStart ? { generatedAt: { $gte: rangeStart } } : {}),
    };

    const [taskAggResult, sessionAggResult, scheduleAggResult] = await Promise.all([
      // A & C(deadlineSuccessRate): Task aggregation pipeline
      Task.aggregate([
        {
          $facet: {
            summary: [
              { $match: taskSummaryMatch },
              {
                $group: {
                  _id: null,
                  total: { $sum: 1 },
                  completed: {
                    $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
                  },
                  pending: {
                    $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] },
                  },
                  inProgress: {
                    $sum: { $cond: [{ $eq: ['$status', 'in_progress'] }, 1, 0] },
                  },
                  overdue: {
                    $sum: {
                      $cond: [
                        {
                          $and: [
                            { $ne: ['$status', 'completed'] },
                            { $lt: ['$deadline', now] },
                          ],
                        },
                        1,
                        0,
                      ],
                    },
                  },
                },
              },
            ],
            deadlines: [
              { $match: resolvedDeadlineMatch },
              {
                $group: {
                  _id: null,
                  resolvedTasks: { $sum: 1 },
                  completedOnTime: {
                    $sum: {
                      $cond: [
                        {
                          $and: [
                            { $eq: ['$status', 'completed'] },
                            {
                              $lte: [
                                { $ifNull: ['$completedAt', '$updatedAt'] },
                                '$deadline',
                              ],
                            },
                          ],
                        },
                        1,
                        0,
                      ],
                    },
                  },
                },
              },
            ],
          },
        },
      ]),

      // B & C(sessions/adherence): StudySession aggregation pipeline
      StudySession.aggregate([
        {
          $facet: {
            totals: [
              { $match: sessionRangeMatch },
              {
                $project: {
                  status: 1,
                  plannedDuration: 1,
                  effectiveActual: { $ifNull: ['$actualDuration', '$plannedDuration'] },
                },
              },
              {
                $group: {
                  _id: null,
                  completedSessions: {
                    $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
                  },
                  missedSessions: {
                    $sum: { $cond: [{ $eq: ['$status', 'missed'] }, 1, 0] },
                  },
                  totalActualMinutes: {
                    $sum: {
                      $cond: [{ $eq: ['$status', 'completed'] }, '$effectiveActual', 0],
                    },
                  },
                  adherentSessions: {
                    $sum: {
                      $cond: [
                        {
                          $and: [
                            { $eq: ['$status', 'completed'] },
                            { $gt: ['$plannedDuration', 0] },
                            {
                              $gte: [
                                '$effectiveActual',
                                { $multiply: ['$plannedDuration', 0.8] },
                              ],
                            },
                            {
                              $lte: [
                                '$effectiveActual',
                                { $multiply: ['$plannedDuration', 1.2] },
                              ],
                            },
                          ],
                        },
                        1,
                        0,
                      ],
                    },
                  },
                },
              },
            ],
            dailyLast7Days: [
              {
                $match: {
                  userId,
                  status: 'completed',
                  startTime: { $gte: sevenDaysStart, $lte: endOfToday },
                },
              },
              {
                $group: {
                  _id: {
                    $dateToString: {
                      format: '%Y-%m-%d',
                      date: '$startTime',
                      timezone,
                    },
                  },
                  minutes: {
                    $sum: { $ifNull: ['$actualDuration', '$plannedDuration'] },
                  },
                  sessions: { $sum: 1 },
                },
              },
              { $sort: { _id: 1 } },
            ],
            bySubject: [
              {
                $match: {
                  ...sessionRangeMatch,
                  status: 'completed',
                },
              },
              {
                $lookup: {
                  from: 'tasks',
                  localField: 'taskId',
                  foreignField: '_id',
                  as: 'task',
                },
              },
              {
                $unwind: {
                  path: '$task',
                  preserveNullAndEmptyArrays: true,
                },
              },
              {
                $group: {
                  _id: {
                    $cond: [
                      { $eq: [{ $ifNull: ['$task.subject', ''] }, ''] },
                      'Uncategorized',
                      '$task.subject',
                    ],
                  },
                  minutes: {
                    $sum: { $ifNull: ['$actualDuration', '$plannedDuration'] },
                  },
                  sessions: { $sum: 1 },
                },
              },
              { $sort: { minutes: -1, _id: 1 } },
            ],
            completionTrend: [
              {
                $match: {
                  ...sessionRangeMatch,
                  status: { $in: ['completed', 'missed'] },
                  startTime: {
                    ...(rangeStart ? { $gte: rangeStart } : {}),
                    $lte: endOfToday,
                  },
                },
              },
              {
                $group: {
                  _id: {
                    $dateToString: {
                      format: '%Y-%m-%d',
                      date: '$startTime',
                      timezone,
                    },
                  },
                  completed: {
                    $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
                  },
                  missed: {
                    $sum: { $cond: [{ $eq: ['$status', 'missed'] }, 1, 0] },
                  },
                },
              },
              { $sort: { _id: 1 } },
            ],
          },
        },
      ]),

      // C(generationTimeMs & versions): Schedule aggregation pipeline
      Schedule.aggregate([
        { $match: scheduleRangeMatch },
        { $sort: { version: -1 } },
        {
          $group: {
            _id: null,
            scheduleVersions: { $sum: 1 },
            avgGenerationTimeMs: { $avg: '$generationTimeMs' },
            latestGenerationTimeMs: { $first: '$generationTimeMs' },
            latestVersion: { $first: '$version' },
          },
        },
      ]),
    ]);

    const taskSummary = taskAggResult?.[0]?.summary?.[0] ?? {};
    const deadlineSummary = taskAggResult?.[0]?.deadlines?.[0] ?? {};
    const sessionTotals = sessionAggResult?.[0]?.totals?.[0] ?? {};
    const rawDaily = sessionAggResult?.[0]?.dailyLast7Days ?? [];
    const rawBySubject = sessionAggResult?.[0]?.bySubject ?? [];
    const rawTrend = sessionAggResult?.[0]?.completionTrend ?? [];
    const scheduleSummary = scheduleAggResult?.[0] ?? {};

    const totalTasks = taskSummary.total ?? 0;
    const completedTasks = taskSummary.completed ?? 0;
    const resolvedTasks = deadlineSummary.resolvedTasks ?? 0;
    const completedOnTime = deadlineSummary.completedOnTime ?? 0;

    const completedSessions = sessionTotals.completedSessions ?? 0;
    const missedSessions = sessionTotals.missedSessions ?? 0;
    const adherentSessions = sessionTotals.adherentSessions ?? 0;
    const totalActualMinutes = sessionTotals.totalActualMinutes ?? 0;

    res.json({
      success: true,
      range,
      timezone,
      tasks: {
        total: totalTasks,
        completed: completedTasks,
        pending: taskSummary.pending ?? 0,
        inProgress: taskSummary.inProgress ?? 0,
        overdue: taskSummary.overdue ?? 0,
        completionRate: pct(completedTasks, totalTasks),
      },
      studyTime: {
        totalActualMinutes,
        totalActualHours: round1(totalActualMinutes / 60),
        perDayLast7Days: buildLast7DaysSeries(rawDaily, timezone, now),
        bySubject: rawBySubject.map((row) => ({
          subject: row._id,
          minutes: row.minutes,
          hours: round1(row.minutes / 60),
          sessions: row.sessions,
        })),
      },
      schedulerPerformance: {
        deadlineSuccessRate: pct(completedOnTime, resolvedTasks),
        completedOnTime,
        resolvedTasks,
        sessionCompletionRate: pct(completedSessions, completedSessions + missedSessions),
        completedSessions,
        missedSessions,
        scheduleAdherence: pct(adherentSessions, completedSessions),
        adherentSessions,
        avgGenerationTimeMs: round1(scheduleSummary.avgGenerationTimeMs ?? 0),
        latestGenerationTimeMs: round1(scheduleSummary.latestGenerationTimeMs ?? 0),
        scheduleVersions: scheduleSummary.scheduleVersions ?? 0,
        latestVersion: scheduleSummary.latestVersion ?? null,
      },
      completionRateTrend: buildCompletionRateTrend(rawTrend, range, timezone, now),
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getOverview,
  overviewRules,
  buildLast7DaysSeries,
  buildCompletionRateTrend,
};
