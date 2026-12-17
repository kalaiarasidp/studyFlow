const mongoose = require('mongoose');

const infeasibleTaskSchema = new mongoose.Schema(
  {
    taskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Task',
      required: true,
    },
    shortfallMinutes: {
      type: Number,
      required: true,
      min: 0, // how many minutes couldn't be scheduled before the deadline
    },
  },
  { _id: false }
);

const scheduleSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    // Incremented each time a new schedule is generated for this user.
    // Lets the frontend detect stale data: if the version it holds is lower
    // than the server's, it knows to re-fetch.
    version: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
    generatedAt: {
      type: Date,
      default: Date.now,
    },
    // How long the scheduling algorithm took — useful for performance monitoring
    generationTimeMs: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: { values: ['active', 'superseded'], message: 'Invalid schedule status' },
      default: 'active',
    },
    infeasibleTasks: {
      type: [infeasibleTaskSchema],
      default: [],
    },
    // Human-readable warnings, e.g. "Task X has only 30 min before deadline"
    warnings: {
      type: [String],
      default: [],
    },
  },
  { timestamps: true }
);

// Only one active schedule per user at a time
scheduleSchema.index({ userId: 1, status: 1 });

module.exports = mongoose.model('Schedule', scheduleSchema);
