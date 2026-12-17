const request = require('supertest');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-supertest-integration';
process.env.JWT_EXPIRES_IN = '1h';
process.env.CLIENT_URL = 'http://localhost:5173';

const User = require('../src/models/User');
const Task = require('../src/models/Task');
const Schedule = require('../src/models/Schedule');
const StudySession = require('../src/models/StudySession');
const app = require('../src/app');

function makeQueryChain(resolveFn) {
  const chain = {
    select: () => chain,
    sort: () => chain,
    limit: () => chain,
    populate: () => chain,
    lean: async () => resolveFn(),
    then: (resolve, reject) => Promise.resolve(resolveFn()).then(resolve, reject),
  };
  return chain;
}

function attachInMemoryStore() {
  const users = [];
  const tasks = [];
  const schedules = [];
  const sessions = [];
  let seq = 1;
  const nextId = (prefix) => `${prefix}-${seq++}`;

  const wrapDoc = (collection, obj) => {
    const doc = { ...obj };
    doc.toObject = () => ({ ...doc });
    doc.save = async () => {
      const idx = collection.findIndex((item) => item._id === doc._id);
      if (idx >= 0) collection[idx] = { ...doc };
      return doc;
    };
    return doc;
  };

  jest.spyOn(User, 'findOne').mockImplementation((query = {}) =>
    makeQueryChain(() => {
      const found = users.find((u) => {
        if (query.email && u.email !== query.email) return false;
        if (query._id?.$ne && u._id === query._id.$ne) return false;
        return true;
      });
      if (!found) return null;
      return {
        ...wrapDoc(users, found),
        comparePassword: (cand) => bcrypt.compare(cand, found.password),
      };
    })
  );

  jest.spyOn(User, 'create').mockImplementation(async ({ name, email, password }) => {
    const hashed = await bcrypt.hash(password, 4);
    const created = {
      _id: nextId('507f1f77bcf86cd7994390'),
      name,
      email: email.toLowerCase(),
      password: hashed,
      preferences: {
        maxDailyStudyMinutes: 240,
        preferredSessionMinutes: 60,
        minSessionMinutes: 20,
        breakMinutes: 10,
        timezone: 'Asia/Kolkata',
      },
      availability: [],
    };
    users.push(created);
    return wrapDoc(users, created);
  });

  jest.spyOn(User, 'findById').mockImplementation((id) =>
    makeQueryChain(() => {
      const found = users.find((u) => String(u._id) === String(id));
      return found ? wrapDoc(users, found) : null;
    })
  );

  jest.spyOn(User, 'findByIdAndUpdate').mockImplementation(async (id, update) => {
    const found = users.find((u) => String(u._id) === String(id));
    if (!found) return null;
    Object.assign(found, update.$set);
    return wrapDoc(users, found);
  });

  jest.spyOn(Task, 'create').mockImplementation(async (data) => {
    const created = {
      ...data,
      _id: nextId('task'),
      remainingDuration: data.remainingDuration ?? data.estimatedDuration,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    tasks.push(created);
    return wrapDoc(tasks, created);
  });

  jest.spyOn(Task, 'find').mockImplementation((filter = {}) =>
    makeQueryChain(() =>
      tasks
        .filter((t) => {
          if (filter.userId && String(t.userId) !== String(filter.userId)) return false;
          if (filter.status?.$ne && t.status === filter.status.$ne) return false;
          if (filter.status && typeof filter.status === 'string' && t.status !== filter.status) {
            return false;
          }
          return true;
        })
        .map((t) => ({ ...t }))
    )
  );

  jest.spyOn(Task, 'findOne').mockImplementation((filter = {}) =>
    makeQueryChain(() => {
      const found = tasks.find(
        (t) =>
          (!filter._id || String(t._id) === String(filter._id)) &&
          (!filter.userId || String(t.userId) === String(filter.userId))
      );
      return found ? wrapDoc(tasks, found) : null;
    })
  );

  jest.spyOn(Task, 'findOneAndDelete').mockImplementation(async (filter = {}) => {
    const idx = tasks.findIndex(
      (t) =>
        String(t._id) === String(filter._id) &&
        String(t.userId) === String(filter.userId)
    );
    if (idx < 0) return null;
    const [removed] = tasks.splice(idx, 1);
    return removed;
  });

  jest.spyOn(Schedule, 'findOne').mockImplementation((filter = {}) =>
    makeQueryChain(() => {
      const matched = schedules
        .filter(
          (s) =>
            (!filter.userId || String(s.userId) === String(filter.userId)) &&
            (!filter.status || s.status === filter.status)
        )
        .sort((a, b) => b.version - a.version);
      return matched[0] ? { ...matched[0] } : null;
    })
  );

  jest.spyOn(Schedule, 'updateMany').mockImplementation(async (filter, update) => {
    for (const s of schedules) {
      if (
        String(s.userId) === String(filter.userId) &&
        (!filter.status || s.status === filter.status)
      ) {
        s.status = update.$set.status;
      }
    }
  });

  jest.spyOn(Schedule, 'create').mockImplementation(async (docs) => {
    const arr = Array.isArray(docs) ? docs : [docs];
    const created = arr.map((d) => {
      const item = { ...d, _id: nextId('sched') };
      schedules.push(item);
      return wrapDoc(schedules, item);
    });
    return Array.isArray(docs) ? created : created[0];
  });

  jest.spyOn(StudySession, 'find').mockImplementation((filter = {}) =>
    makeQueryChain(() =>
      sessions
        .filter((s) => {
          if (filter.userId && String(s.userId) !== String(filter.userId)) return false;
          if (filter._id?.$ne && String(s._id) === String(filter._id.$ne)) return false;
          if (filter.$or) {
            return filter.$or.some((clause) => {
              if (clause.scheduleId && String(s.scheduleId) === String(clause.scheduleId)) {
                if (clause.status && s.status !== clause.status) return false;
                return true;
              }
              if (clause.status?.$in && clause.status.$in.includes(s.status)) return true;
              if (clause.status && typeof clause.status === 'string' && s.status === clause.status) {
                if (clause.startTime?.$lte) return new Date(s.startTime) <= clause.startTime.$lte;
                return true;
              }
              return false;
            });
          }
          return true;
        })
        .map((s) => {
          const task = tasks.find((t) => String(t._id) === String(s.taskId));
          return {
            ...s,
            taskId: task
              ? {
                  _id: task._id,
                  title: task.title,
                  subject: task.subject,
                  priority: task.priority,
                  deadline: task.deadline,
                  status: task.status,
                  estimatedDuration: task.estimatedDuration,
                  remainingDuration: task.remainingDuration,
                }
              : s.taskId,
          };
        })
    )
  );

  jest.spyOn(StudySession, 'findOne').mockImplementation((filter = {}) =>
    makeQueryChain(() => {
      const found = sessions.find(
        (s) =>
          String(s._id) === String(filter._id) &&
          String(s.userId) === String(filter.userId)
      );
      return found ? wrapDoc(sessions, found) : null;
    })
  );

  jest.spyOn(StudySession, 'deleteMany').mockImplementation(async (filter = {}) => {
    for (let i = sessions.length - 1; i >= 0; i -= 1) {
      const s = sessions[i];
      if (
        String(s.userId) === String(filter.userId) &&
        (!filter.status || s.status === filter.status) &&
        (!filter.startTime?.$gt || new Date(s.startTime) > filter.startTime.$gt)
      ) {
        sessions.splice(i, 1);
      }
    }
  });

  jest.spyOn(StudySession, 'insertMany').mockImplementation(async (docs) => {
    const created = docs.map((d) => {
      const item = { ...d, _id: nextId('sess') };
      sessions.push(item);
      return wrapDoc(sessions, item);
    });
    return created;
  });

  jest.spyOn(mongoose, 'startSession').mockResolvedValue({
    withTransaction: async (cb) => cb(),
    endSession: async () => {},
  });

  return { users, tasks, schedules, sessions };
}

describe('StudyFlow End-to-End API Integration (Jest + Supertest)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('security headers, CORS allow-list, auth rate-limit headers, and NoSQL sanitisation', async () => {
    attachInMemoryStore();

    // Disallowed origin rejected by CORS
    const badCors = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');
    expect(badCors.status).toBe(403);

    // Allowed origin passes with Helmet headers
    const okHealth = await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:5173');
    expect(okHealth.status).toBe(200);
    expect(okHealth.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(okHealth.headers['x-content-type-options']).toBe('nosniff');

    // Rate limit headers present on /api/auth/login + NoSQL $ne injection fails safely as 422/401
    const loginInjection = await request(app)
      .post('/api/auth/login')
      .send({ email: { $ne: '' }, password: { $gt: '' } });
    expect([401, 422]).toContain(loginInjection.status);
    expect(loginInjection.headers['ratelimit-limit']).toBeDefined();
  });

  test('auth, cross-user task isolation, schedule generation, and partial session completion', async () => {
    const store = attachInMemoryStore();

    // 1. Register User A & User B
    const regA = await request(app).post('/api/auth/register').send({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'Password123!',
    });
    expect(regA.status).toBe(201);
    expect(regA.body.token).toBeDefined();
    const tokenA = regA.body.token;
    const userIdA = regA.body.user.id;

    const regB = await request(app).post('/api/auth/register').send({
      name: 'Bob',
      email: 'bob@example.com',
      password: 'Password123!',
    });
    expect(regB.status).toBe(201);
    const tokenB = regB.body.token;

    // Login & /me check
    const loginA = await request(app).post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'Password123!',
    });
    expect(loginA.status).toBe(200);

    const meA = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(meA.status).toBe(200);
    expect(meA.body.user.email).toBe('alice@example.com');

    // 2. User A configures 7-day availability so sessions always fit within the next few days
    const allDays = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
      dayOfWeek,
      startTime: '09:00',
      endTime: '17:00',
    }));
    const availRes = await request(app)
      .put('/api/users/availability')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ availability: allDays });
    expect(availRes.status).toBe(200);

    // 3. User A creates a task; User B cannot read, update, or delete it
    const futureDeadline = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const createTaskRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Linear Algebra Review',
        subject: 'Math',
        deadline: futureDeadline,
        estimatedDuration: 90,
        priority: 'high',
      });
    expect(createTaskRes.status).toBe(201);
    const taskId = createTaskRes.body.task._id;

    const crossGet = await request(app)
      .get(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(crossGet.status).toBe(404);

    const crossPut = await request(app)
      .put(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ title: 'Hacked' });
    expect(crossPut.status).toBe(404);

    const crossDelete = await request(app)
      .delete(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(crossDelete.status).toBe(404);

    // Mass-assignment check: User A sending userId in body cannot hijack ownership
    const updateSelf = await request(app)
      .put(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Linear Algebra Ch.1-3', userId: regB.body.user.id });
    expect(updateSelf.status).toBe(200);
    expect(String(store.tasks[0].userId)).toBe(String(userIdA));

    // 4. Generate schedule & verify GET /api/schedules/current
    const genRes = await request(app)
      .post('/api/schedules/generate')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(genRes.status).toBe(201);
    expect(genRes.body.sessions.length).toBeGreaterThanOrEqual(2);

    const curRes = await request(app)
      .get('/api/schedules/current')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(curRes.status).toBe(200);
    expect(curRes.body.sessions[0].taskId.title).toBe('Linear Algebra Ch.1-3');
    const firstSession = curRes.body.sessions[0];

    // 5. Cross-user session completion blocked; User A partial completion triggers regeneration
    const crossComplete = await request(app)
      .post(`/api/sessions/${firstSession._id}/complete`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ actualDuration: 30 });
    expect(crossComplete.status).toBe(404);

    const partialComplete = await request(app)
      .post(`/api/sessions/${firstSession._id}/complete`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ actualDuration: 45 });
    expect(partialComplete.status).toBe(200);
    expect(partialComplete.body.session.status).toBe('completed');
    expect(partialComplete.body.task.remainingDuration).toBe(45);
    expect(partialComplete.body.task.status).toBe('in_progress');
    expect(partialComplete.body.regenerated).toBe(true);
  });
});
