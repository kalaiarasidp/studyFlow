/**
 * Schedule regeneration hooks
 *
 * Called after task mutations (create / update / delete) in taskController.js
 * so the user's active schedule stays synchronized with task changes.
 */

const { regenerateForUser } = require('../services/scheduleService');

const onTaskCreated = async (userId) => {
  await regenerateForUser(userId);
};

const onTaskUpdated = async (userId) => {
  await regenerateForUser(userId);
};

const onTaskDeleted = async (userId) => {
  await regenerateForUser(userId);
};

const onAvailabilityUpdated = async (userId) => {
  await regenerateForUser(userId);
};

module.exports = { onTaskCreated, onTaskUpdated, onTaskDeleted, onAvailabilityUpdated };
