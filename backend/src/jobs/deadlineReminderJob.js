const cron = require('node-cron');
const Task = require('../models/Task');
const notificationService = require('../services/notificationService');

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const MS_PER_HOUR = 60 * 60 * 1000;

/**
 * Find incomplete tasks due within the next 24 hours and send a deduplicated
 * `task_due_soon` notification for each.
 */
async function checkUpcomingDeadlines(now = new Date()) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const cutoff = new Date(nowDate.getTime() + TWENTY_FOUR_HOURS_MS);

  const dueSoonTasks = await Task.find({
    status: { $ne: 'completed' },
    remainingDuration: { $gt: 0 },
    deadline: { $gt: nowDate, $lte: cutoff },
  })
    .select('_id userId title deadline')
    .lean();

  let sentCount = 0;

  for (const task of dueSoonTasks) {
    const deadlineMs = new Date(task.deadline).getTime();
    const hoursLeft = Math.max(1, Math.ceil((deadlineMs - nowDate.getTime()) / MS_PER_HOUR));
    const dedupeKey = `task_due_soon:${task._id}:${deadlineMs}`;

    const created = await notificationService.createNotification(
      task.userId,
      'task_due_soon',
      `Deadline approaching: "${task.title}" is due in about ${hoursLeft} hour${hoursLeft === 1 ? '' : 's'}.`,
      { taskId: task._id, dedupeKey }
    );

    if (created) sentCount += 1;
  }

  return { checked: dueSoonTasks.length, sent: sentCount };
}

/**
 * Start the hourly cron job checking deadlines within 24 hours.
 */
function startDeadlineReminderJob() {
  const job = cron.schedule('0 * * * *', () => {
    checkUpcomingDeadlines().catch((err) => {
      console.error('Deadline reminder job failed:', err.message);
    });
  });
  return job;
}

module.exports = {
  checkUpcomingDeadlines,
  startDeadlineReminderJob,
};
