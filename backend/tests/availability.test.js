const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { PassThrough } = require('node:stream');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-availability-tests';
process.env.JWT_EXPIRES_IN = '1h';
process.env.CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

const { validateAvailability, parseTimeToMinutes } = require('../src/utils/availabilityValidator');
const User = require('../src/models/User');
const scheduleHooks = require('../src/utils/scheduleHooks');
const { signToken } = require('../src/utils/jwt');
const app = require('../src/app');

test('parseTimeToMinutes validates 24-hour HH:mm strings', () => {
  assert.equal(parseTimeToMinutes('00:00'), 0);
  assert.equal(parseTimeToMinutes('09:30'), 570);
  assert.equal(parseTimeToMinutes('23:59'), 1439);
  assert.equal(parseTimeToMinutes('24:00'), null);
  assert.equal(parseTimeToMinutes('24:00', { allowMidnightEnd: true }), 1440);
  assert.equal(parseTimeToMinutes('25:00', { allowMidnightEnd: true }), null);
  assert.equal(parseTimeToMinutes('12:60'), null);
  assert.equal(parseTimeToMinutes('9:00'), null);
});

test('validateAvailability accepts valid non-overlapping and touching windows and sorts canonically', () => {
  const result = validateAvailability(
    [
      { dayOfWeek: 3, startTime: '14:00', endTime: '16:00' },
      { dayOfWeek: 1, startTime: '11:00', endTime: '12:00' },
      { dayOfWeek: 1, startTime: '09:00', endTime: '11:00' }, // touches 11:00-12:00
    ],
    20
  );

  assert.equal(result.valid, true);
  assert.deepEqual(result.slots, [
    { dayOfWeek: 1, startTime: '09:00', endTime: '11:00' },
    { dayOfWeek: 1, startTime: '11:00', endTime: '12:00' },
    { dayOfWeek: 3, startTime: '14:00', endTime: '16:00' },
  ]);
});

test('validateAvailability rejects invalid dayOfWeek values', () => {
  for (const badDay of [-1, 7, 1.5, '1', null]) {
    const res = validateAvailability([{ dayOfWeek: badDay, startTime: '09:00', endTime: '10:00' }], 20);
    assert.equal(res.valid, false);
    assert.match(res.errors[0].msg, /dayOfWeek must be an integer between 0/i);
  }
});

test('validateAvailability rejects startTime >= endTime', () => {
  const equalRes = validateAvailability([{ dayOfWeek: 2, startTime: '10:00', endTime: '10:00' }], 20);
  assert.equal(equalRes.valid, false);
  assert.match(equalRes.errors[0].msg, /startTime must be earlier than endTime/i);

  const reversedRes = validateAvailability([{ dayOfWeek: 2, startTime: '15:00', endTime: '14:00' }], 20);
  assert.equal(reversedRes.valid, false);
  assert.match(reversedRes.errors[0].msg, /startTime must be earlier than endTime/i);
});

test('validateAvailability rejects windows shorter than minSessionMinutes', () => {
  const res = validateAvailability([{ dayOfWeek: 4, startTime: '09:00', endTime: '09:25' }], 30);
  assert.equal(res.valid, false);
  assert.match(res.errors[0].msg, /at least minSessionMinutes \(30 min\)/i);

  const exactRes = validateAvailability([{ dayOfWeek: 4, startTime: '09:00', endTime: '09:30' }], 30);
  assert.equal(exactRes.valid, true);
});

test('validateAvailability rejects overlapping windows on the same day but allows same times on different days', () => {
  const overlapRes = validateAvailability(
    [
      { dayOfWeek: 1, startTime: '09:00', endTime: '12:00' },
      { dayOfWeek: 1, startTime: '11:30', endTime: '13:00' },
    ],
    20
  );
  assert.equal(overlapRes.valid, false);
  assert.match(overlapRes.errors[0].msg, /Overlapping windows on Monday/i);

  const diffDaysRes = validateAvailability(
    [
      { dayOfWeek: 1, startTime: '09:00', endTime: '12:00' },
      { dayOfWeek: 2, startTime: '11:30', endTime: '13:00' },
    ],
    20
  );
  assert.equal(diffDaysRes.valid, true);
});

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

test('GET and PUT /api/users/availability endpoints validate and persist via User model', async (t) => {
  const mockUser = {
    _id: '507f1f77bcf86cd799439011',
    name: 'Test Student',
    email: 'student@example.com',
    preferences: {
      maxDailyStudyMinutes: 240,
      preferredSessionMinutes: 50,
      minSessionMinutes: 20,
      breakMinutes: 10,
      timezone: 'Asia/Kolkata',
    },
    availability: [{ dayOfWeek: 1, startTime: '09:00', endTime: '11:00' }],
  };

  const origFindById = User.findById;
  const origFindByIdAndUpdate = User.findByIdAndUpdate;
  const origOnAvail = scheduleHooks.onAvailabilityUpdated;

  t.after(() => {
    User.findById = origFindById;
    User.findByIdAndUpdate = origFindByIdAndUpdate;
    scheduleHooks.onAvailabilityUpdated = origOnAvail;
  });

  scheduleHooks.onAvailabilityUpdated = async () => {};

  User.findById = () => ({
    select: async () => ({
      ...mockUser,
      preferences: { ...mockUser.preferences },
      availability: mockUser.availability.map((s) => ({ ...s })),
    }),
  });

  User.findByIdAndUpdate = async (id, update) => {
    assert.equal(id, mockUser._id);
    if (update.$set.availability) mockUser.availability = update.$set.availability;
    if (update.$set.preferences) mockUser.preferences = update.$set.preferences;
    return {
      ...mockUser,
      preferences: { ...mockUser.preferences },
      availability: mockUser.availability.map((s) => ({ ...s })),
    };
  };

  const token = signToken({ id: mockUser._id, name: mockUser.name, email: mockUser.email });

  // Unauthenticated request rejected
  const unauth = await requestApp('GET', '/api/users/availability');
  assert.equal(unauth.status, 401);

  // GET returns availability & preferences
  const getRes = await requestApp('GET', '/api/users/availability', { token });
  assert.equal(getRes.status, 200);
  assert.equal(getRes.data.success, true);
  assert.deepEqual(getRes.data.availability, [{ dayOfWeek: 1, startTime: '09:00', endTime: '11:00' }]);
  assert.equal(getRes.data.preferences.minSessionMinutes, 20);

  // PUT rejects window shorter than new minSessionMinutes
  const shortRes = await requestApp('PUT', '/api/users/availability', {
    token,
    body: {
      availability: [{ dayOfWeek: 1, startTime: '09:00', endTime: '09:40' }],
      preferences: { minSessionMinutes: 45 },
    },
  });
  assert.equal(shortRes.status, 422);
  assert.equal(shortRes.data.success, false);
  assert.match(shortRes.data.message, /45 min/);

  // PUT rejects overlapping windows
  const overlapRes = await requestApp('PUT', '/api/users/availability', {
    token,
    body: {
      availability: [
        { dayOfWeek: 5, startTime: '10:00', endTime: '12:00' },
        { dayOfWeek: 5, startTime: '11:00', endTime: '13:00' },
      ],
    },
  });
  assert.equal(overlapRes.status, 422);
  assert.match(overlapRes.data.message, /Overlapping windows on Friday/i);

  // PUT succeeds with valid windows and updated preferences
  const putRes = await requestApp('PUT', '/api/users/availability', {
    token,
    body: {
      availability: [
        { dayOfWeek: 5, startTime: '14:00', endTime: '16:30' },
        { dayOfWeek: 1, startTime: '08:00', endTime: '10:00' },
      ],
      preferences: {
        maxDailyStudyMinutes: 300,
        preferredSessionMinutes: 60,
        minSessionMinutes: 25,
        breakMinutes: 15,
      },
    },
  });
  assert.equal(putRes.status, 200);
  assert.equal(putRes.data.success, true);
  assert.deepEqual(putRes.data.availability, [
    { dayOfWeek: 1, startTime: '08:00', endTime: '10:00' },
    { dayOfWeek: 5, startTime: '14:00', endTime: '16:30' },
  ]);
  assert.equal(putRes.data.preferences.maxDailyStudyMinutes, 300);
  assert.equal(putRes.data.preferences.preferredSessionMinutes, 60);
  assert.equal(putRes.data.preferences.minSessionMinutes, 25);
  assert.equal(putRes.data.preferences.breakMinutes, 15);
  assert.equal(putRes.data.preferences.timezone, 'Asia/Kolkata');

  // PUT rejects missing/non-array availability and invalid preferences
  const nonArrayRes = await requestApp('PUT', '/api/users/availability', {
    token,
    body: { availability: 'monday' },
  });
  assert.equal(nonArrayRes.status, 422);
  assert.match(nonArrayRes.data.message, /array/i);

  const badPrefRes = await requestApp('PUT', '/api/users/availability', {
    token,
    body: {
      availability: [],
      preferences: { maxDailyStudyMinutes: 15 },
    },
  });
  assert.equal(badPrefRes.status, 422);
  assert.match(badPrefRes.data.message, /maxDailyStudyMinutes/i);
});
