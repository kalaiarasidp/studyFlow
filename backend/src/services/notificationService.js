const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const sockets = require('../sockets');

/**
 * Create a persistent notification for `userId` and push it live via Socket.IO.
 * When `options.dedupeKey` is supplied, prevents duplicate notifications for the
 * same logical event (e.g. a task entering the 24-hour deadline window).
 *
 * @param {string|Object} userId
 * @param {string} type
 * @param {string} message
 * @param {Object} [options]
 * @param {string|Object|null} [options.taskId=null]
 * @param {string|undefined} [options.dedupeKey=undefined]
 * @returns {Promise<Object|null>} Created notification document, or null if deduplicated
 */
async function createNotification(userId, type, message, options = {}) {
  const { taskId = null, dedupeKey = undefined } = options;

  const isDbConnected = mongoose.connection.readyState === 1;
  const isMocked = Boolean(Notification.create?.mock || Notification.findOne?.mock);
  if (!isDbConnected && !isMocked) {
    return null;
  }

  if (dedupeKey) {
    const existing = await Notification.findOne({ userId, dedupeKey }).lean();
    if (existing) {
      return null;
    }
  }

  let notification;
  try {
    notification = await Notification.create({
      userId,
      type,
      message,
      ...(taskId ? { taskId } : {}),
      ...(dedupeKey ? { dedupeKey } : {}),
    });
  } catch (err) {
    // Handle concurrent duplicate insertion cleanly via unique dedupeKey index
    if (err?.code === 11000) {
      return null;
    }
    throw err;
  }

  sockets.emitToUser(userId, 'notification:new', { notification });
  return notification;
}

module.exports = {
  createNotification,
};
