const http = require('node:http');
const { PassThrough } = require('node:stream');
const { DateTime } = require('luxon');
const mongoose = require('mongoose');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-schedule-service';
process.env.JWT_EXPIRES_IN = '1h';
process.env.CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

const User = require('../src/models/User');
const Task = require('../src/models/Task');
const Schedule = require('../src/models/Schedule');
const StudySession = require('../src/models/StudySession');
const { signToken } = require('../src/utils/jwt');
const app = require('../src/app');
const scheduleService = require('../src/services/scheduleService');
const scheduleHooks = require('../src/utils/scheduleHooks');
const { createTask, updateTask, deleteTask } = require('../src/controllers/taskController');

const ist = (isoLocal) => DateTime.fromISO(isoLocal, { zone: 'Asia/Kolkata' }).toJSDate();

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

describe('scheduleService, /api/schedules routes, and Tasks hooks', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('generateForUser increments version, marks prior schedule superseded, and persists sessions via transaction', async () => {
    const userId = '507f1f77bcf86cd799439011';
    const userDoc = {
      _id: userId,
      availability: [{ dayOfWeek: 1, startTime: '09:00', endTime: '12:00' }],
      preferences: {
        maxDailyStudyMinutes: 240,
        preferredSessionMinutes: 60,
        minSessionMinutes: 20,
        breakMinutes: 10,
        timezone: 'Asia/Kolkata',
      },
    };
    const taskDocs = [
      {
        _id: 'task-1',
        title: 'Linear Algebra',
        remainingDuration: 90,
        estimatedDuration: 90,
        deadline: ist('2026-12-07T18:00:00'),
        priority: 'high',
        status: 'pending',
      },
    ];

    const schedulesStore = [
      { _id: 'sched-v1', userId, version: 1, status: 'active', infeasibleTasks: [], warnings: [] },
    ];
    let sessionsStore = [
      {
        _id: 'old-future',
        userId,
        taskId: 'task-1',
        scheduleId: 'sched-v1',
        startTime: ist('2026-12-07T10:00:00'),
        endTime: ist('2026-12-07T11:00:00'),
        plannedDuration: 60,
        status: 'scheduled',
      },
    ];

    jest.spyOn(User, 'findById').mockImplementation(() => makeChain(userDoc));
    jest.spyOn(Task, 'find').mockImplementation(() => makeChain(taskDocs));
    jest.spyOn(StudySession, 'find').mockImplementation(() => makeChain([]));
    jest.spyOn(Schedule, 'findOne').mockImplementation((query) => {
      const matched = schedulesStore
        .filter((s) => !query.status || s.status === query.status)
        .sort((a, b) => b.version - a.version);
      return makeChain(matched[0] ?? null);
    });
    jest.spyOn(Schedule, 'updateMany').mockImplementation(async (filter, update) => {
      for (const s of schedulesStore) {
        if (s.userId === filter.userId && s.status === filter.status) {
          s.status = update.$set.status;
        }
      }
    });
    jest.spyOn(Schedule, 'create').mockImplementation(async (docs) => {
      const arr = Array.isArray(docs) ? docs : [docs];
      const created = arr.map((d, i) => ({
        ...d,
        _id: `sched-v${d.version}-${i}`,
      }));
      schedulesStore.push(...created);
      return Array.isArray(docs) ? created : created[0];
    });
    jest.spyOn(StudySession, 'deleteMany').mockImplementation(async (filter) => {
      sessionsStore = sessionsStore.filter(
        (s) => !(s.status === filter.status && s.startTime > filter.startTime.$gt)
      );
    });
    jest.spyOn(StudySession, 'insertMany').mockImplementation(async (docs) => {
      const created = docs.map((d, idx) => ({ ...d, _id: `new-sess-${idx}` }));
      sessionsStore.push(...created);
      return created;
    });

    const mockMongoSession = {
      withTransaction: jest.fn(async (cb) => cb()),
      endSession: jest.fn(async () => {}),
    };
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(mockMongoSession);

    const res = await scheduleService.generateForUser(userId, { now: ist('2026-12-07T08:30:00') });

    expect(mockMongoSession.withTransaction).toHaveBeenCalledTimes(1);
    expect(mockMongoSession.endSession).toHaveBeenCalledTimes(1);
    expect(res.schedule.version).toBe(2);
    expect(res.schedule.status).toBe('active');
    expect(schedulesStore[0].status).toBe('superseded');
    expect(res.sessions).toHaveLength(2);
    expect(sessionsStore.find((s) => s._id === 'old-future')).toBeUndefined();
  });

  test('regenerateForUser keeps completed/missed/past sessions and rolls back cleanly on DB failure in safe-ordering mode', async () => {
    const userId = '507f1f77bcf86cd799439011';
    const now = ist('2026-12-07T10:00:00');
    const userDoc = {
      _id: userId,
      availability: [{ dayOfWeek: 1, startTime: '09:00', endTime: '13:00' }],
      preferences: {
        maxDailyStudyMinutes: 120,
        preferredSessionMinutes: 60,
        minSessionMinutes: 20,
        breakMinutes: 10,
        timezone: 'Asia/Kolkata',
      },
    };
    const taskDocs = [
      {
        _id: 'task-1',
        title: 'Physics',
        remainingDuration: 60,
        estimatedDuration: 120,
        deadline: ist('2026-12-07T18:00:00'),
        priority: 'medium',
        status: 'in_progress',
      },
    ];

    const schedulesStore = [{ _id: 'sched-v1', userId, version: 1, status: 'active' }];
    let sessionsStore = [
      {
        _id: 'completed-1',
        userId,
        taskId: 'task-1',
        scheduleId: 'sched-v1',
        startTime: ist('2026-12-07T09:00:00'),
        endTime: ist('2026-12-07T10:00:00'),
        plannedDuration: 60,
        actualDuration: 60,
        status: 'completed',
      },
      {
        _id: 'missed-1',
        userId,
        taskId: 'task-1',
        scheduleId: 'sched-v1',
        startTime: ist('2026-12-06T09:00:00'),
        endTime: ist('2026-12-06T10:00:00'),
        plannedDuration: 60,
        status: 'missed',
      },
      {
        _id: 'future-old',
        userId,
        taskId: 'task-1',
        scheduleId: 'sched-v1',
        startTime: ist('2026-12-07T11:30:00'),
        endTime: ist('2026-12-07T12:30:00'),
        plannedDuration: 60,
        status: 'scheduled',
      },
    ];

    jest.spyOn(User, 'findById').mockImplementation(() => makeChain(userDoc));
    jest.spyOn(Task, 'find').mockImplementation(() => makeChain(taskDocs));
    jest.spyOn(Schedule, 'findOne').mockImplementation(() => {
      const sorted = [...schedulesStore].sort((a, b) => b.version - a.version);
      return makeChain(sorted[0] ?? null);
    });
    jest.spyOn(StudySession, 'find').mockImplementation(() =>
      makeChain(
        sessionsStore.filter(
          (s) => s.status === 'completed' || s.status === 'missed' || (s.status === 'scheduled' && s.startTime <= now)
        )
      )
    );

    // Simulate standalone MongoDB (transaction unsupported -> safe-ordering path)
    jest.spyOn(mongoose, 'startSession').mockResolvedValue({
      withTransaction: jest.fn(async () => {
        const e = new Error('Transaction numbers are only allowed on a replica set member');
        e.code = 20;
        throw e;
      }),
      endSession: jest.fn(async () => {}),
    });

    // Simulate failure during insertMany -> staged schedule must be rolled back, sched-v1 remains active
    jest.spyOn(Schedule, 'create').mockImplementation(async (doc) => {
      const created = {
        ...doc,
        _id: `sched-v${doc.version}`,
        save: async () => created,
      };
      schedulesStore.push(created);
      return created;
    });
    jest.spyOn(StudySession, 'insertMany').mockRejectedValueOnce(new Error('Simulated DB write error'));
    jest.spyOn(StudySession, 'deleteMany').mockImplementation(async (filter) => {
      if (filter.scheduleId && typeof filter.scheduleId === 'string') {
        sessionsStore = sessionsStore.filter((s) => s.scheduleId !== filter.scheduleId);
      } else if (filter.scheduleId?.$ne) {
        sessionsStore = sessionsStore.filter(
          (s) => !(s.scheduleId !== filter.scheduleId.$ne && s.status === 'scheduled' && s.startTime > filter.startTime.$gt)
        );
      }
    });
    jest.spyOn(Schedule, 'deleteOne').mockImplementation(async (filter) => {
      const idx = schedulesStore.findIndex((s) => s._id === filter._id);
      if (idx >= 0) schedulesStore.splice(idx, 1);
    });

    await expect(scheduleService.regenerateForUser(userId, { now })).rejects.toThrow(
      'Simulated DB write error'
    );

    // Previous active schedule and its future session were never touched!
    expect(schedulesStore).toEqual([{ _id: 'sched-v1', userId, version: 1, status: 'active' }]);
    expect(sessionsStore.find((s) => s._id === 'future-old')).toBeDefined();

    // Now succeed on retry
    jest.spyOn(Schedule, 'updateMany').mockImplementation(async (filter, update) => {
      for (const s of schedulesStore) {
        if (s.userId === filter.userId && s.status === filter.status && s._id !== filter._id.$ne) {
          s.status = update.$set.status;
        }
      }
    });
    jest.spyOn(StudySession, 'insertMany').mockImplementation(async (docs) => {
      const created = docs.map((d, i) => ({ ...d, _id: `regen-${i}` }));
      sessionsStore.push(...created);
      return created;
    });

    const ok = await scheduleService.regenerateForUser(userId, { now });
    expect(ok.schedule.version).toBe(2);
    expect(ok.schedule.status).toBe('active');
    expect(schedulesStore[0].status).toBe('superseded');
    expect(sessionsStore.find((s) => s._id === 'completed-1')).toBeDefined();
    expect(sessionsStore.find((s) => s._id === 'missed-1')).toBeDefined();
    expect(sessionsStore.find((s) => s._id === 'future-old')).toBeUndefined();
    expect(ok.sessions).toHaveLength(1);
    expect(ok.sessions[0].startTime.getTime()).toBe(ist('2026-12-07T10:10:00').getTime());
  });

  test('concurrent regenerateForUser calls for the same user are serialized without version collisions', async () => {
    const userId = '507f1f77bcf86cd799439011';
    let currentVersion = 0;
    const versionsObserved = [];

    jest.spyOn(User, 'findById').mockImplementation(() =>
      makeChain({ _id: userId, availability: [], preferences: {} })
    );
    jest.spyOn(Task, 'find').mockImplementation(() => makeChain([]));
    jest.spyOn(StudySession, 'find').mockImplementation(() => makeChain([]));
    jest.spyOn(Schedule, 'findOne').mockImplementation(() =>
      makeChain(currentVersion > 0 ? { version: currentVersion } : null)
    );
    jest.spyOn(mongoose, 'startSession').mockResolvedValue({
      withTransaction: jest.fn(async (cb) => cb()),
      endSession: jest.fn(async () => {}),
    });
    jest.spyOn(Schedule, 'updateMany').mockResolvedValue({});
    jest.spyOn(StudySession, 'deleteMany').mockResolvedValue({});
    jest.spyOn(Schedule, 'create').mockImplementation(async (docs) => {
      const doc = Array.isArray(docs) ? docs[0] : docs;
      await new Promise((r) => setTimeout(r, 15));
      currentVersion = doc.version;
      versionsObserved.push(doc.version);
      const created = { ...doc, _id: `sched-${doc.version}` };
      return Array.isArray(docs) ? [created] : created;
    });

    const [r1, r2, r3] = await Promise.all([
      scheduleService.regenerateForUser(userId),
      scheduleService.regenerateForUser(userId),
      scheduleService.regenerateForUser(userId),
    ]);

    expect(versionsObserved).toEqual([1, 2, 3]);
    expect([r1.schedule.version, r2.schedule.version, r3.schedule.version]).toEqual([1, 2, 3]);
  });

  test('HTTP endpoints POST /generate, POST /regenerate, GET /current, GET /history work end-to-end', async () => {
    const userId = '507f1f77bcf86cd799439011';
    const mockUser = {
      _id: userId,
      name: 'Student',
      email: 'student@example.com',
      availability: [{ dayOfWeek: 1, startTime: '09:00', endTime: '12:00' }],
      preferences: {
        maxDailyStudyMinutes: 240,
        preferredSessionMinutes: 50,
        minSessionMinutes: 20,
        breakMinutes: 10,
        timezone: 'Asia/Kolkata',
      },
    };
    const token = signToken({ id: userId, name: mockUser.name, email: mockUser.email });

    jest.spyOn(User, 'findById').mockImplementation(() => makeChain(mockUser));
    jest.spyOn(Task, 'find').mockImplementation(() => makeChain([]));
    jest.spyOn(StudySession, 'find').mockImplementation(() => makeChain([]));
    jest.spyOn(Schedule, 'findOne').mockImplementation(() => makeChain(null));
    jest.spyOn(Schedule, 'find').mockImplementation(() =>
      makeChain([
        { _id: 's2', version: 2, status: 'active' },
        { _id: 's1', version: 1, status: 'superseded' },
      ])
    );
    jest.spyOn(mongoose, 'startSession').mockResolvedValue({
      withTransaction: jest.fn(async (cb) => cb()),
      endSession: jest.fn(async () => {}),
    });
    jest.spyOn(Schedule, 'updateMany').mockResolvedValue({});
    jest.spyOn(StudySession, 'deleteMany').mockResolvedValue({});
    jest.spyOn(Schedule, 'create').mockImplementation(async (docs) => {
      const doc = Array.isArray(docs) ? docs[0] : docs;
      const created = { ...doc, _id: 'sched-new' };
      return Array.isArray(docs) ? [created] : created;
    });

    const genRes = await requestApp('POST', '/api/schedules/generate', { token });
    expect(genRes.status).toBe(201);
    expect(genRes.data.success).toBe(true);
    expect(genRes.data.schedule.version).toBe(1);

    const regenRes = await requestApp('POST', '/api/schedules/regenerate', { token });
    expect(regenRes.status).toBe(200);
    expect(regenRes.data.success).toBe(true);

    // Mock active schedule for GET /current
    jest.spyOn(Schedule, 'findOne').mockImplementation(() =>
      makeChain({
        _id: 'sched-2',
        version: 2,
        status: 'active',
        warnings: ['Sample warning'],
        infeasibleTasks: [],
      })
    );
    jest.spyOn(StudySession, 'find').mockImplementation(() =>
      makeChain([
        {
          _id: 'sess-1',
          taskId: { _id: 't1', title: 'Read Paper', priority: 'high' },
          plannedDuration: 50,
          status: 'scheduled',
        },
      ])
    );

    const curRes = await requestApp('GET', '/api/schedules/current', { token });
    expect(curRes.status).toBe(200);
    expect(curRes.data.schedule.version).toBe(2);
    expect(curRes.data.sessions[0].taskId.title).toBe('Read Paper');
    expect(curRes.data.warnings).toEqual(['Sample warning']);

    const histRes = await requestApp('GET', '/api/schedules/history', { token });
    expect(histRes.status).toBe(200);
    expect(histRes.data.count).toBe(2);
    expect(histRes.data.schedules.map((s) => s.version)).toEqual([2, 1]);
  });

  test('Tasks API mutations trigger regenerateForUser via scheduleHooks', async () => {
    const userId = '507f1f77bcf86cd799439011';

    // 1. Direct scheduleHooks -> scheduleService verification
    jest.spyOn(User, 'findById').mockImplementation(() =>
      makeChain({ _id: userId, availability: [], preferences: {} })
    );
    jest.spyOn(Task, 'find').mockImplementation(() => makeChain([]));
    jest.spyOn(StudySession, 'find').mockImplementation(() => makeChain([]));
    jest.spyOn(Schedule, 'findOne').mockImplementation(() => makeChain(null));
    jest.spyOn(mongoose, 'startSession').mockResolvedValue({
      withTransaction: jest.fn(async (cb) => cb()),
      endSession: jest.fn(async () => {}),
    });
    jest.spyOn(Schedule, 'updateMany').mockResolvedValue({});
    jest.spyOn(StudySession, 'deleteMany').mockResolvedValue({});
    const createSchedSpy = jest
      .spyOn(Schedule, 'create')
      .mockImplementation(async (docs) => {
        const doc = Array.isArray(docs) ? docs[0] : docs;
        const created = { ...doc, _id: 'sched-hook' };
        return Array.isArray(docs) ? [created] : created;
      });

    await scheduleHooks.onTaskCreated(userId);
    await scheduleHooks.onTaskUpdated(userId);
    await scheduleHooks.onTaskDeleted(userId);
    expect(createSchedSpy).toHaveBeenCalledTimes(3);

    // 2. Task controller integration (createTask, updateTask, deleteTask)
    const futureDeadline = new Date(Date.now() + 86_400_000).toISOString();
    const taskRecord = {
      _id: 'task-99',
      userId,
      title: 'Essay',
      deadline: new Date(futureDeadline),
      estimatedDuration: 60,
      remainingDuration: 60,
      priority: 'medium',
      status: 'pending',
      save: jest.fn(async function save() { return this; }),
    };

    jest.spyOn(Task, 'create').mockResolvedValue(taskRecord);
    jest.spyOn(Task, 'findOne').mockImplementation(() => makeChain(taskRecord));
    jest.spyOn(Task, 'findById').mockImplementation(() => makeChain(taskRecord));
    jest.spyOn(Task, 'findOneAndDelete').mockResolvedValue(taskRecord);

    const makeRes = () => {
      const res = { statusCode: 200, body: null };
      res.status = (code) => { res.statusCode = code; return res; };
      res.json = (data) => { res.body = data; return res; };
      return res;
    };

    await createTask(
      {
        user: { _id: userId },
        body: { title: 'Essay', deadline: futureDeadline, estimatedDuration: 60 },
      },
      makeRes(),
      (err) => { if (err) throw err; }
    );
    await updateTask(
      {
        user: { _id: userId },
        params: { id: 'task-99' },
        body: { deadline: new Date(Date.now() + 172_800_000).toISOString() },
      },
      makeRes(),
      (err) => { if (err) throw err; }
    );
    await deleteTask(
      { user: { _id: userId }, params: { id: 'task-99' } },
      makeRes(),
      (err) => { if (err) throw err; }
    );

    expect(createSchedSpy).toHaveBeenCalledTimes(6);
  });
});
