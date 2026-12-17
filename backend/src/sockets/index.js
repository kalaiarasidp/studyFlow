const { Server } = require('socket.io');
const { verifyToken } = require('../utils/jwt');
const User = require('../models/User');
const { corsOriginValidator } = require('../config/cors');

let io = null;

/**
 * Extract JWT from Socket.IO handshake auth payload or Authorization header.
 */
function extractHandshakeToken(handshake) {
  const authToken = handshake?.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.startsWith('Bearer ') ? authToken.slice(7).trim() : authToken.trim();
  }

  const header = handshake?.headers?.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }

  return null;
}

/**
 * Socket.IO authentication middleware used on every incoming handshake.
 */
async function authenticateSocket(socket, next) {
  try {
    const token = extractHandshakeToken(socket.handshake);
    if (!token) {
      return next(new Error('Authentication error: No token provided'));
    }

    const decoded = verifyToken(token);
    const user = await User.findById(decoded.id).select('_id').lean();
    if (!user) {
      return next(new Error('Authentication error: User no longer exists'));
    }

    socket.userId = String(user._id);
    return next();
  } catch (err) {
    const reason =
      err?.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token';
    return next(new Error(`Authentication error: ${reason}`));
  }
}

/**
 * Initialise Socket.IO on an existing HTTP server.
 */
function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: corsOriginValidator,
      credentials: true,
    },
  });

  io.use(authenticateSocket);

  io.on('connection', (socket) => {
    const room = `user:${socket.userId}`;
    socket.join(room);

    socket.on('disconnect', () => {
      socket.leave(room);
    });
  });

  return io;
}

/**
 * Emit a real-time event exclusively to the room `user:<userId>`.
 * Safe no-op when Socket.IO has not been initialised (e.g. HTTP-only tests).
 */
function emitToUser(userId, event, payload) {
  if (!io || !userId) return;
  io.to(`user:${String(userId)}`).emit(event, payload);
}

function getIO() {
  return io;
}

module.exports = {
  initSocket,
  emitToUser,
  getIO,
  authenticateSocket,
  extractHandshakeToken,
};
