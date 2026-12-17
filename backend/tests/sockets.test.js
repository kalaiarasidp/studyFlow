const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-sockets';
process.env.JWT_EXPIRES_IN = '1h';
process.env.CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

const User = require('../src/models/User');
const { signToken } = require('../src/utils/jwt');
const {
  initSocket,
  emitToUser,
  authenticateSocket,
  extractHandshakeToken,
} = require('../src/sockets');

function makeChain(value) {
  const chain = {
    select: () => chain,
    lean: async () => value,
  };
  return chain;
}

describe('Socket.IO auth, user rooms, and emitToUser', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('extractHandshakeToken reads auth.token or Authorization Bearer header', () => {
    expect(extractHandshakeToken({ auth: { token: 'abc.def.ghi' } })).toBe('abc.def.ghi');
    expect(extractHandshakeToken({ auth: { token: 'Bearer xyz' } })).toBe('xyz');
    expect(extractHandshakeToken({ headers: { authorization: 'Bearer hdr-token' } })).toBe('hdr-token');
    expect(extractHandshakeToken({ headers: {} })).toBeNull();
  });

  test('emitToUser safely no-ops before initSocket is called', () => {
    expect(() => emitToUser('user-1', 'task:updated', { ok: true })).not.toThrow();
  });

  test('authenticateSocket rejects missing, invalid, or deleted-user tokens and accepts valid ones', async () => {
    const userId = '507f1f77bcf86cd799439011';
    const validToken = signToken({ id: userId, name: 'Student', email: 'student@example.com' });

    // Missing token
    const nextMissing = jest.fn();
    await authenticateSocket({ handshake: { auth: {}, headers: {} } }, nextMissing);
    expect(nextMissing.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(nextMissing.mock.calls[0][0].message).toMatch(/No token provided/);

    // Invalid token
    const nextBad = jest.fn();
    await authenticateSocket({ handshake: { auth: { token: 'bad.jwt.token' } } }, nextBad);
    expect(nextBad.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(nextBad.mock.calls[0][0].message).toMatch(/Invalid token/);

    // Valid token but user deleted
    jest.spyOn(User, 'findById').mockImplementation(() => makeChain(null));
    const nextDeleted = jest.fn();
    await authenticateSocket({ handshake: { auth: { token: validToken } } }, nextDeleted);
    expect(nextDeleted.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(nextDeleted.mock.calls[0][0].message).toMatch(/User no longer exists/);

    // Valid token + existing user
    jest.spyOn(User, 'findById').mockImplementation(() => makeChain({ _id: userId }));
    const socket = { handshake: { auth: { token: validToken } } };
    const nextOk = jest.fn();
    await authenticateSocket(socket, nextOk);
    expect(nextOk).toHaveBeenCalledWith();
    expect(socket.userId).toBe(userId);
  });

  test('initSocket joins user:<userId>, emits only to that room, and handles disconnect cleanly', async () => {
    const server = http.createServer();
    const io = initSocket(server);

    const joined = [];
    const left = [];
    const handlers = {};
    const mockSocket = {
      userId: 'user-42',
      join: jest.fn((room) => joined.push(room)),
      leave: jest.fn((room) => left.push(room)),
      on: jest.fn((event, fn) => {
        handlers[event] = fn;
      }),
    };

    const connHandlers = io.of('/').listeners('connection');
    expect(connHandlers.length).toBeGreaterThan(0);
    connHandlers[0](mockSocket);
    expect(joined).toEqual(['user:user-42']);

    const emitSpy = jest.fn();
    const toSpy = jest.spyOn(io, 'to').mockReturnValue({ emit: emitSpy });

    emitToUser('user-42', 'schedule:regenerated', { version: 3 });
    expect(toSpy).toHaveBeenCalledWith('user:user-42');
    expect(emitSpy).toHaveBeenCalledWith('schedule:regenerated', { version: 3 });

    // Disconnect leaves room cleanly
    handlers.disconnect('client namespace disconnect');
    expect(left).toEqual(['user:user-42']);

    await new Promise((resolve) => io.close(resolve));
  });
});
