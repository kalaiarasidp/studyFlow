const http = require('node:http');
const { PassThrough } = require('node:stream');
const { DateTime } = require('luxon');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-analytics';
process.env.JWT_EXPIRES_IN = '1h';
process.env.CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

const User = require('../src/models/User');
const Task = require('../src/models/Task');
const StudySession = require('../src/models/StudySession');
const Schedule = require('../src/models/Schedule');
const { buildLast7DaysSeries } = require('../src/controllers/analyticsController');
const { signToken } = require('../src/utils/jwt');
const app = require('../src/app');

async function requestApp(method, path, { token } = {}) {
  const socket = new PassThrough();
  const req = new http.IncomingMessage(socket);
  req.method = method;
  req.url = path;
  req.headers = {
    host: 'localhost',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };

  const res = new http.ServerResponse(req);
  const chunks = [];
  res.write = (chunk) => {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    return true;
  };

  await new Promise((resolve, reject) => {
    const origEnd = res.end.bind(res);
    res.end = (chunk, ...rest) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      origEnd(chunk, ...rest);
      resolve();
    };
    app.handle(req, res, reject);
    req.push(null);
  });

  const raw = Buffer.concat(chunks).toString('utf8');
  return { status: res.statusCode, data: JSON.parse(raw) };
}

function makeChain(value) {
  const chain = {
    select: () => chain,
    lean: async () => value,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return chain;
}

describe('GET /api/analytics/overview', () => {
  const userId = '507f1f77bcf86cd799439011';
  const token = signToken({ id: userId, name: 'Student', email: 'student@example.com' });

  beforeEach(() => {
    jest.spyOn(User, 'findById').mockImplementation(() =>
      makeChain({
        _id: userId,
        name: 'Student',
        email: 'student@example.com',
        preferences: { timezone: 'Asia/Kolkata' },
      })
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('enforces authentication and validates range query parameter', async () => {
    const unauth = await requestApp('GET', '/api/analytics/overview');
    expect(unauth.status).toBe(401);

    const invalidRange = await requestApp('GET', '/api/analytics/overview?range=90d', { token });
    expect(invalidRange.status).toBe(422);
    expect(invalidRange.data.message).toMatch(/range must be one of 7d, 30d, or all/i);
  });

  test('handles empty data and division by zero gracefully', async () => {
    jest.spyOn(Task, 'aggregate').mockResolvedValue([{ summary: [], deadlines: [] }]);
    jest
      .spyOn(StudySession, 'aggregate')
      .mockResolvedValue([{ totals: [], dailyLast7Days: [], bySubject: [] }]);
    jest.spyOn(Schedule, 'aggregate').mockResolvedValue([]);

    const res = await requestApp('GET', '/api/analytics/overview?range=all', { token });

    expect(res.status).toBe(200);
    expect(res.data.success).toBe(true);
    expect(res.data.range).toBe('all');
    expect(res.data.tasks).toEqual({
      total: 0,
      completed: 0,
      pending: 0,
      inProgress: 0,
      overdue: 0,
      completionRate: 0,
    });
    expect(res.data.studyTime.totalActualMinutes).toBe(0);
    expect(res.data.studyTime.totalActualHours).toBe(0);
    expect(res.data.studyTime.perDayLast7Days).toHaveLength(7);
    expect(res.data.studyTime.perDayLast7Days.every((d) => d.minutes === 0 && d.hours === 0)).toBe(
      true
    );
    expect(res.data.studyTime.bySubject).toEqual([]);
    expect(res.data.schedulerPerformance).toEqual({
      deadlineSuccessRate: 0,
      completedOnTime: 0,
      resolvedTasks: 0,
      sessionCompletionRate: 0,
      completedSessions: 0,
      missedSessions: 0,
      scheduleAdherence: 0,
      adherentSessions: 0,
      avgGenerationTimeMs: 0,
      latestGenerationTimeMs: 0,
      scheduleVersions: 0,
      latestVersion: null,
    });
  });

  test('computes task, study-time, and scheduler performance metrics and passes expected MongoDB pipelines', async () => {
    const todayKey = DateTime.now().setZone('Asia/Kolkata').toISODate();

    const taskAggSpy = jest.spyOn(Task, 'aggregate').mockResolvedValue([
      {
        summary: [{ total: 10, completed: 6, pending: 4, inProgress: 2, overdue: 1 }],
        deadlines: [{ resolvedTasks: 8, completedOnTime: 6 }],
      },
    ]);
    const sessionAggSpy = jest.spyOn(StudySession, 'aggregate').mockResolvedValue([
      {
        totals: [
          {
            completedSessions: 8,
            missedSessions: 2,
            totalActualMinutes: 450,
            adherentSessions: 6,
          },
        ],
        dailyLast7Days: [{ _id: todayKey, minutes: 90, sessions: 2 }],
        completionTrend: [{ _id: todayKey, completed: 4, missed: 1 }],
        bySubject: [
          { _id: 'Algorithms', minutes: 300, sessions: 5 },
          { _id: 'Uncategorized', minutes: 150, sessions: 3 },
        ],
      },
    ]);
    const schedAggSpy = jest.spyOn(Schedule, 'aggregate').mockResolvedValue([
      {
        scheduleVersions: 5,
        avgGenerationTimeMs: 3.44,
        latestGenerationTimeMs: 2.12,
        latestVersion: 5,
      },
    ]);

    const res = await requestApp('GET', '/api/analytics/overview?range=7d', { token });

    expect(res.status).toBe(200);
    expect(res.data.range).toBe('7d');
    expect(res.data.tasks).toEqual({
      total: 10,
      completed: 6,
      pending: 4,
      inProgress: 2,
      overdue: 1,
      completionRate: 60,
    });
    expect(res.data.studyTime.totalActualMinutes).toBe(450);
    expect(res.data.studyTime.totalActualHours).toBe(7.5);
    expect(res.data.studyTime.perDayLast7Days).toHaveLength(7);
    expect(res.data.studyTime.perDayLast7Days[6]).toEqual({
      date: todayKey,
      minutes: 90,
      hours: 1.5,
      sessions: 2,
    });
    expect(res.data.studyTime.bySubject).toEqual([
      { subject: 'Algorithms', minutes: 300, hours: 5, sessions: 5 },
      { subject: 'Uncategorized', minutes: 150, hours: 2.5, sessions: 3 },
    ]);
    expect(res.data.schedulerPerformance).toEqual({
      deadlineSuccessRate: 75, // 6 / 8
      completedOnTime: 6,
      resolvedTasks: 8,
      sessionCompletionRate: 80, // 8 / (8 + 2)
      completedSessions: 8,
      missedSessions: 2,
      scheduleAdherence: 75, // 6 / 8
      adherentSessions: 6,
      avgGenerationTimeMs: 3.4,
      latestGenerationTimeMs: 2.1,
      scheduleVersions: 5,
      latestVersion: 5,
    });
    expect(res.data.completionRateTrend).toHaveLength(7);
    expect(res.data.completionRateTrend[6]).toEqual({
      date: todayKey,
      completed: 4,
      missed: 1,
      total: 5,
      completionRate: 80,
    });

    // Verify pipeline stages use $facet, $lookup, $dateToString, and $match scoped by userId
    const taskPipeline = taskAggSpy.mock.calls[0][0];
    expect(taskPipeline[0].$facet).toBeDefined();
    expect(String(taskPipeline[0].$facet.summary[0].$match.userId)).toBe(userId);

    const sessionPipeline = sessionAggSpy.mock.calls[0][0];
    expect(sessionPipeline[0].$facet.dailyLast7Days[1].$group._id.$dateToString.timezone).toBe(
      'Asia/Kolkata'
    );
    expect(sessionPipeline[0].$facet.bySubject[1].$lookup.from).toBe('tasks');

    const schedPipeline = schedAggSpy.mock.calls[0][0];
    expect(String(schedPipeline[0].$match.userId)).toBe(userId);
    expect(schedPipeline[0].$match.generatedAt.$gte).toBeInstanceOf(Date);
  });

  test('buildLast7DaysSeries zero-fills missing days in chronological order', () => {
    const now = new Date('2026-12-07T10:00:00Z');
    const series = buildLast7DaysSeries(
      [
        { _id: '2026-12-02', minutes: 60, sessions: 1 },
        { _id: '2026-12-07', minutes: 120, sessions: 2 },
      ],
      'Asia/Kolkata',
      now
    );

    expect(series.map((d) => d.date)).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
    ]);
    expect(series[1]).toEqual({ date: '2026-12-02', minutes: 60, hours: 1, sessions: 1 });
    expect(series[2]).toEqual({ date: '2026-12-03', minutes: 0, hours: 0, sessions: 0 });
    expect(series[6]).toEqual({ date: '2026-12-07', minutes: 120, hours: 2, sessions: 2 });
  });
});
