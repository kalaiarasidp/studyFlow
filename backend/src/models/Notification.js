const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      required: [true, 'Notification type is required'],
      enum: {
        values: [
          'session_reminder',   // upcoming session in X minutes
          'session_missed',     // session passed without completion
          'task_due_soon',      // deadline approaching
          'task_infeasible',    // task cannot fit before deadline
          'schedule_generated', // new schedule is ready
          'task_completed',     // all sessions for a task done
        ],
        message: 'Invalid notification type',
      },
    },
    message: {
      type: String,
      required: [true, 'Message is required'],
      maxlength: [500, 'Message cannot exceed 500 characters'],
    },
    isRead: {
      type: Boolean,
      default: false,
    },
    taskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Task',
      default: null,
    },
    dedupeKey: {
      type: String,
      default: undefined,
    },
  },
  { timestamps: true } // createdAt doubles as the notification timestamp
);

// Most common query: unread notifications for a user, newest first
notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });
notificationSchema.index(
  { userId: 1, dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } }
);

module.exports = mongoose.model('Notification', notificationSchema);
