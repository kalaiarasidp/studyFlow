const mongoose = require('mongoose');

const studySessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    taskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Task',
      required: true,
    },
    scheduleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Schedule',
      required: true,
    },
    startTime: {
      type: Date,
      required: [true, 'Start time is required'],
    },
    endTime: {
      type: Date,
      required: [true, 'End time is required'],
    },
    plannedDuration: {
      type: Number, // minutes — set at schedule generation time, never changes
      required: true,
      min: 1,
    },
    // actualDuration is null until the session is completed or missed
    actualDuration: {
      type: Number, // minutes
      default: null,
      min: 0,
    },
    status: {
      type: String,
      enum: {
        values: ['scheduled', 'completed', 'missed', 'cancelled'],
        message: 'Invalid session status',
      },
      default: 'scheduled',
    },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Validation: endTime must be after startTime
studySessionSchema.pre('save', async function () {
  if (this.endTime <= this.startTime) {
    throw new Error('endTime must be after startTime');
  }
});

// Virtual: duration in minutes derived from the stored Date fields
// Useful as a cross-check against plannedDuration
studySessionSchema.virtual('durationMinutes').get(function () {
  return Math.round((this.endTime - this.startTime) / 60000);
});

// Primary query pattern: "give me all sessions for this user in a date range"
studySessionSchema.index({ userId: 1, startTime: 1 });
// Secondary: "give me all sessions for a specific task"
studySessionSchema.index({ taskId: 1, status: 1 });
// Secondary: "give me all sessions belonging to a schedule" (used when regenerating)
studySessionSchema.index({ scheduleId: 1 });

module.exports = mongoose.model('StudySession', studySessionSchema);
