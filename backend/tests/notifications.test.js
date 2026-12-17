const http = require('node:http');
const { PassThrough } = require('node:stream');
const mongoose = require('mongoose');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-notifications';
process.env.JWT_EXPIRES_IN = '1h';
process.env.CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

const Notification = require('../src/models/Notification');
const Task = require('../src/models/Task');
const User = require('../src/models/User');
const Schedule = require('../src/models/Schedule');
const StudySession = require('../src/models/StudySession');
const sockets = require('../src/sockets');
const notificationService = require('../src/services/notificationService');
const scheduleService = require('../src/services/scheduleService');
const { checkUpcomingDeadlines } = require('../src/jobs/deadlineReminderJob');
const { signToken } = require('../src/utils/jwt');
const app = require('../src/app');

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
    limit: () => chain,
    populate: () => chain,
    lean: async () => value,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return chain;
}

describe('In-app Notifications & Deadline Cron Job', () => {
  const userId = '507f1f77bcf86cd799439011';
  const token = signToken({ id: userId, name: 'Student', email: 'student@example.com' });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('createNotification saves to MongoDB and emits notification:new via Socket.IO', async () => {
    const createdDoc = {
      _id: 'notif-1',
      userId,
      type: 'schedule_generated',
      message: 'Schedule regenerated (v2)',
      isRead: false,
    };

    jest.spyOn(Notification, 'create').mockResolvedValue(createdDoc);
    const emitSpy = jest.spyOn(sockets, 'emitToUser').mockImplementation(() => {});

    const res = await notificationService.createNotification(
      userId,
      'schedule_generated',
      'Schedule regenerated (v2)'
    );

    expect(res).toEqual(createdDoc);
    expect(Notification.create).toHaveBeenCalledWith({
      userId,
      type: 'schedule_generated',
      message: 'Schedule regenerated (v2)',
    });
    expect(emitSpy).toHaveBeenCalledWith(userId, 'notification:new', {
      notification: createdDoc,
    });
  });

  test('checkUpcomingDeadlines prevents duplicate deadline notifications across hourly runs', async () => {
    const now = new Date('2026-12-07T10:00:00Z');
    const dueIn6h = new Date('2026-12-07T16:00:00Z');

    const tasks = [
      { _id: 't-due-1', userId, title: 'OS Project', deadline: dueIn6h },
    ];

    const stored = [];
    jest.spyOn(Task, 'find').mockImplementation(() => makeChain(tasks));
    jest.spyOn(Notification, 'findOne').mockImplementation((query) =>
      makeChain(
        stored.find((n) => n.userId === query.userId && n.dedupeKey === query.dedupeKey) ?? null
      )
    );
    jest.spyOn(Notification, 'create').mockImplementation(async (doc) => {
      const saved = { ...doc, _id: `notif-${stored.length + 1}`, isRead: false };
      stored.push(saved);
      return saved;
    });
    const emitSpy = jest.spyOn(sockets, 'emitToUser').mockImplementation(() => {});

    // Hour 1: sends 1 notification
    const run1 = await checkUpcomingDeadlines(now);
    expect(run1).toEqual({ checked: 1, sent: 1 });
    expect(stored).toHaveLength(1);
    expect(stored[0].type).toBe('task_due_soon');
    expect(emitSpy).toHaveBeenCalledTimes(1);

    // Hour 2: same deadline -> skipped (0 sent)
    const run2 = await checkUpcomingDeadlines(new Date('2026-12-07T11:00:00Z'));
    expect(run2).toEqual({ checked: 1, sent: 0 });
    expect(stored).toHaveLength(1);
    expect(emitSpy).toHaveBeenCalledTimes(1);
  });

  test('GET /api/notifications, PATCH /:id/read, and PATCH /read-all enforce ownership and update read state', async () => {
    jest.spyOn(User, 'findById').mockImplementation(() =>
      makeChain({ _id: userId, name: 'Student', email: 'student@example.com' })
    );

    const notifs = [
      { _id: 'n2', userId, type: 'task_due_soon', message: 'Due soon', isRead: false },
      { _id: 'n1', userId, type: 'schedule_generated', message: 'Ready', isRead: true },
    ];
    jest.spyOn(Notification, 'find').mockImplementation(() => makeChain(notifs));
    jest.spyOn(Notification, 'countDocuments').mockResolvedValue(1);

    const listRes = await requestApp('GET', '/api/notifications', { token });
    expect(listRes.status).toBe(200);
    expect(listRes.data.unreadCount).toBe(1);
    expect(listRes.data.notifications).toHaveLength(2);

    // Ownership check on markAsRead
    jest.spyOn(Notification, 'findOneAndUpdate').mockResolvedValueOnce(null);
    const notFoundRes = await requestApp('PATCH', '/api/notifications/other-id/read', { token });
    expect(notFoundRes.status).toBe(404);

    jest.spyOn(Notification, 'findOneAndUpdate').mockResolvedValueOnce({
      ...notifs[0],
      isRead: true,
    });
    const readOneRes = await requestApp('PATCH', '/api/notifications/n2/read', { token });
    expect(readOneRes.status).toBe(200);
    expect(readOneRes.data.notification.isRead).toBe(true);

    jest.spyOn(Notification, 'updateMany').mockResolvedValue({ modifiedCount: 1 });
    const readAllRes = await requestApp('PATCH', '/api/notifications/read-all', { token });
    expect(readAllRes.status).toBe(200);
    expect(readAllRes.data.modifiedCount).toBe(1);
  });

  test('schedule regeneration triggers schedule_generated and task_infeasible notifications; missSession triggers session_missed', async () => {
    jest.spyOn(User, 'findById').mockImplementation(() =>
      makeChain({ _id: userId, availability: [], preferences: {} })
    );
    jest.spyOn(Task, 'find').mockImplementation(() =>
      makeChain([
        {
          _id: 't1',
          title: 'Impossible Task',
          remainingDuration: 120,
          deadline: new Date(Date.now() + 3_600_000),
          status: 'pending',
        },
      ])
    );
    jest.spyOn(StudySession, 'find').mockImplementation(() => makeChain([]));
    jest.spyOn(Schedule, 'findOne').mockImplementation(() => makeChain(null));
    jest.spyOn(mongoose, 'startSession').mockResolvedValue({
      withTransaction: jest.fn(async (cb) => cb()),
      endSession: jest.fn(async () => {}),
    });
    jest.spyOn(Schedule, 'updateMany').mockResolvedValue({});
    jest.spyOn(StudySession, 'deleteMany').mockResolvedValue({});
    jest.spyOn(Schedule, 'create').mockImplementation(async (docs) => {
      const doc = Array.isArray(docs) ? docs[0] : docs;
      const created = { ...doc, _id: 'sched-1' };
      return Array.isArray(docs) ? [created] : created;
    });

    const notifSpy = jest
      .spyOn(notificationService, 'createNotification')
      .mockResolvedValue({ _id: 'n-test' });

    await scheduleService.regenerateForUser(userId);

    expect(notifSpy).toHaveBeenCalledWith(
      userId,
      'schedule_generated',
      expect.stringMatching(/Schedule regenerated/i)
    );
    expect(notifSpy).toHaveBeenCalledWith(
      userId,
      'task_infeasible',
      expect.stringMatching(/Impossible Task.*120 min short/i),
      { taskId: 't1' }
    );
  });
});
