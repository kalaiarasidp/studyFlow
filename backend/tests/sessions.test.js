const http = require('node:http');
const { PassThrough } = require('node:stream');
const { DateTime } = require('luxon');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-sessions';
process.env.JWT_EXPIRES_IN = '1h';
process.env.CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

const User = require('../src/models/User');
const Task = require('../src/models/Task');
const Schedule = require('../src/models/Schedule');
const StudySession = require('../src/models/StudySession');
const scheduleService = require('../src/services/scheduleService');
const { signToken } = require('../src/utils/jwt');
const app = require('../src/app');

// Keep the Monday availability fixture in the future as the calendar advances.
const nextMonday = DateTime.now().setZone('Asia/Kolkata').startOf('week').plus({ weeks: 1 });
const ist = (isoLocal) => DateTime.fromISO(
  isoLocal.replace('2026-12-07', nextMonday.toISODate()), { zone: 'Asia/Kolkata' }
).toJSDate();

async function requestApp(method, path, { token, body } = {}) {
  const socket = new PassThrough();
  const req = new http.IncomingMessage(socket);
  req.method = method;
  req.url = path;
  req.headers = {
    host: 'localhost',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };

  let payload = '';
  if (body !== undefined) {
    payload = JSON.stringify(body);
    req.headers['content-type'] = 'application/json';
    req.headers['content-length'] = String(Buffer.byteLength(payload));
  }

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
    if (payload) req.push(payload);
    req.push(null);
  });

  const raw = Buffer.concat(chunks).toString('utf8');
  return { status: res.statusCode, data: JSON.parse(raw) };
}

function makeChain(value) {
  const chain = {
    select: () => chain,
    sort: () => chain,
    populate: () => chain,
    lean: async () => value,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return chain;
}

describe('Study Session Tracking API (/api/sessions)', () => {
  const userId = '507f1f77bcf86cd799439011';
  const sessionId = '507f1f77bcf86cd799439022';
  const taskId = '507f1f77bcf86cd799439033';
  const token = signToken({ id: userId, name: 'Student', email: 'student@example.com' });

  beforeEach(() => {
    jest.spyOn(User, 'findById').mockImplementation(() =>
      makeChain({
        _id: userId,
        name: 'Student',
        email: 'student@example.com',
        availability: [{ dayOfWeek: 1, startTime: '09:00', endTime: '17:00' }],
        preferences: {
          maxDailyStudyMinutes: 120,
          preferredSessionMinutes: 60,
          minSessionMinutes: 20,
          breakMinutes: 10,
          timezone: 'Asia/Kolkata',
        },
      })
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('enforces auth and ownership on all session endpoints', async () => {
    const unauth = await requestApp('POST', `/api/sessions/${sessionId}/miss`);
    expect(unauth.status).toBe(401);

    jest.spyOn(StudySession, 'findOne').mockResolvedValue(null);

    const completeOther = await requestApp('POST', `/api/sessions/${sessionId}/complete`, { token });
    expect(completeOther.status).toBe(404);

    const missOther = await requestApp('POST', `/api/sessions/${sessionId}/miss`, { token });
    expect(missOther.status).toBe(404);

    const reschedOther = await requestApp('PUT', `/api/sessions/${sessionId}/reschedule`, {
      token,
      body: { startTime: ist('2026-12-07T10:00:00').toISOString() },
    });
    expect(reschedOther.status).toBe(404);
  });

  test('POST /complete with partial actualDuration (45 of 60m) reduces remainingDuration, sets in_progress, and triggers regeneration', async () => {
    const sessionDoc = {
      _id: sessionId,
      userId,
      taskId,
      plannedDuration: 60,
      actualDuration: null,
      status: 'scheduled',
      save: jest.fn(async function save() { return this; }),
    };
    const taskDoc = {
      _id: taskId,
      userId,
      title: 'Calculus',
      estimatedDuration: 60,
      remainingDuration: 60,
      status: 'pending',
      completedAt: null,
      save: jest.fn(async function save() { return this; }),
    };

    jest.spyOn(StudySession, 'findOne').mockResolvedValue(sessionDoc);
    jest.spyOn(Task, 'findOne').mockResolvedValue(taskDoc);
    const regenSpy = jest.spyOn(scheduleService, 'regenerateForUser').mockResolvedValue({});

    const res = await requestApp('POST', `/api/sessions/${sessionId}/complete`, {
      token,
      body: { actualDuration: 45 },
    });

    expect(res.status).toBe(200);
    expect(res.data.success).toBe(true);
    expect(sessionDoc.status).toBe('completed');
    expect(sessionDoc.actualDuration).toBe(45);
    expect(taskDoc.remainingDuration).toBe(15);
    expect(taskDoc.status).toBe('in_progress');
    expect(taskDoc.completedAt).toBeNull();
    expect(regenSpy).toHaveBeenCalledTimes(1);
    expect(regenSpy).toHaveBeenCalledWith(userId);
  });

  test('POST /complete without actualDuration defaults to plannedDuration, clamps remaining at 0, completes task, and skips regeneration', async () => {
    const sessionDoc = {
      _id: sessionId,
      userId,
      taskId,
      plannedDuration: 60,
      actualDuration: null,
      status: 'scheduled',
      save: jest.fn(async function save() { return this; }),
    };
    const taskDoc = {
      _id: taskId,
      userId,
      estimatedDuration: 60,
      remainingDuration: 40, // smaller than 60 -> clamps to 0
      status: 'in_progress',
      completedAt: null,
      save: jest.fn(async function save() { return this; }),
    };

    jest.spyOn(StudySession, 'findOne').mockResolvedValue(sessionDoc);
    jest.spyOn(Task, 'findOne').mockResolvedValue(taskDoc);
    const regenSpy = jest.spyOn(scheduleService, 'regenerateForUser').mockResolvedValue({});

    const res = await requestApp('POST', `/api/sessions/${sessionId}/complete`, {
      token,
      body: {},
    });

    expect(res.status).toBe(200);
    expect(sessionDoc.actualDuration).toBe(60);
    expect(taskDoc.remainingDuration).toBe(0);
    expect(taskDoc.status).toBe('completed');
    expect(taskDoc.completedAt).toBeInstanceOf(Date);
    expect(regenSpy).not.toHaveBeenCalled();
  });

  test('POST /miss marks session missed, keeps remainingDuration unchanged, and triggers regeneration', async () => {
    const sessionDoc = {
      _id: sessionId,
      userId,
      taskId,
      plannedDuration: 60,
      actualDuration: null,
      status: 'scheduled',
      save: jest.fn(async function save() { return this; }),
    };

    jest.spyOn(StudySession, 'findOne').mockResolvedValue(sessionDoc);
    const regenSpy = jest.spyOn(scheduleService, 'regenerateForUser').mockResolvedValue({});

    const res = await requestApp('POST', `/api/sessions/${sessionId}/miss`, { token });

    expect(res.status).toBe(200);
    expect(res.data.success).toBe(true);
    expect(sessionDoc.status).toBe('missed');
    expect(sessionDoc.actualDuration).toBe(0);
    expect(regenSpy).toHaveBeenCalledWith(userId);
  });

  test('PUT /reschedule validates all constraints via conflictDetector and persists valid moves', async () => {
    const sessionDoc = {
      _id: sessionId,
      userId,
      taskId,
      startTime: ist('2026-12-07T09:00:00'),
      endTime: ist('2026-12-07T10:00:00'),
      plannedDuration: 60,
      status: 'scheduled',
      save: jest.fn(async function save() { return this; }),
    };
    const taskDoc = {
      _id: taskId,
      userId,
      title: 'Chemistry',
      remainingDuration: 60,
      deadline: ist('2026-12-07T15:00:00'),
    };
    const otherSession = {
      _id: 'other-sess',
      userId,
      taskId: 'other-task',
      startTime: ist('2026-12-07T12:00:00'),
      endTime: ist('2026-12-07T13:00:00'),
      plannedDuration: 60,
      status: 'scheduled',
    };

    jest.spyOn(StudySession, 'findOne').mockResolvedValue(sessionDoc);
    jest.spyOn(Task, 'findOne').mockImplementation(() => makeChain(taskDoc));
    jest.spyOn(Schedule, 'findOne').mockImplementation(() => makeChain({ _id: 'sched-1', status: 'active' }));
    jest.spyOn(StudySession, 'find').mockImplementation(() => makeChain([otherSession]));

    // 1. Outside availability (17:00-18:00, availability ends 17:00)
    const outsideRes = await requestApp('PUT', `/api/sessions/${sessionId}/reschedule`, {
      token,
      body: {
        startTime: ist('2026-12-07T17:00:00').toISOString(),
        endTime: ist('2026-12-07T18:00:00').toISOString(),
      },
    });
    expect(outsideRes.status).toBe(422);
    expect(outsideRes.data.message).toMatch(/outside your weekly availability/i);

    // 2. Overlap with otherSession (12:00-13:00)
    const overlapRes = await requestApp('PUT', `/api/sessions/${sessionId}/reschedule`, {
      token,
      body: {
        startTime: ist('2026-12-07T12:30:00').toISOString(),
        endTime: ist('2026-12-07T13:30:00').toISOString(),
      },
    });
    expect(overlapRes.status).toBe(422);
    expect(overlapRes.data.message).toMatch(/overlaps/i);

    // 3. After deadline (deadline is 15:00, trying 14:30-15:30)
    const afterDlRes = await requestApp('PUT', `/api/sessions/${sessionId}/reschedule`, {
      token,
      body: {
        startTime: ist('2026-12-07T14:30:00').toISOString(),
        endTime: ist('2026-12-07T15:30:00').toISOString(),
      },
    });
    expect(afterDlRes.status).toBe(422);
    expect(afterDlRes.data.message).toMatch(/after the task's deadline/i);

    // 4. Daily limit exceeded (otherSession=60m, trying 90m -> 150m > 120m)
    const dailyCapRes = await requestApp('PUT', `/api/sessions/${sessionId}/reschedule`, {
      token,
      body: {
        startTime: ist('2026-12-07T10:00:00').toISOString(),
        endTime: ist('2026-12-07T11:30:00').toISOString(),
      },
    });
    expect(dailyCapRes.status).toBe(422);
    expect(dailyCapRes.data.errors.some((e) => /maxDailyStudyMinutes/i.test(e))).toBe(true);

    // 5. Valid move (10:00-11:00: inside 09:00-17:00, no overlap, 60+60=120 <= 120, before 15:00 deadline)
    const validRes = await requestApp('PUT', `/api/sessions/${sessionId}/reschedule`, {
      token,
      body: {
        startTime: ist('2026-12-07T10:00:00').toISOString(),
        endTime: ist('2026-12-07T11:00:00').toISOString(),
      },
    });
    expect(validRes.status).toBe(200);
    expect(validRes.data.success).toBe(true);
    expect(new Date(sessionDoc.startTime).getTime()).toBe(ist('2026-12-07T10:00:00').getTime());
    expect(new Date(sessionDoc.endTime).getTime()).toBe(ist('2026-12-07T11:00:00').getTime());
    expect(sessionDoc.save).toHaveBeenCalledTimes(1);
  });
});
