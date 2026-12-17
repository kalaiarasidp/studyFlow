const mongoose = require('mongoose');

const taskSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
      maxlength: [200, 'Title cannot exceed 200 characters'],
    },
    subject: {
      type: String,
      trim: true,
      maxlength: [100, 'Subject cannot exceed 100 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [1000, 'Description cannot exceed 1000 characters'],
    },
    deadline: {
      type: Date,
      required: [true, 'Deadline is required'],
    },
    estimatedDuration: {
      type: Number, // minutes
      required: [true, 'Estimated duration is required'],
      min: [1, 'Estimated duration must be at least 1 minute'],
    },
    remainingDuration: {
      type: Number, // minutes — decremented as sessions are completed
      min: [0, 'Remaining duration cannot be negative'],
    },
    priority: {
      type: String,
      enum: { values: ['low', 'medium', 'high'], message: 'Priority must be low, medium, or high' },
      default: 'medium',
    },
    status: {
      type: String,
      // "overdue" is intentionally excluded — it is a virtual (computed) value
      enum: { values: ['pending', 'in_progress', 'completed'], message: 'Invalid status' },
      default: 'pending',
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Set remainingDuration = estimatedDuration on first save if not provided
taskSchema.pre('save', async function () {
  if (this.isNew && this.remainingDuration == null) {
    this.remainingDuration = this.estimatedDuration;
  }
});

// Validation: remainingDuration must never exceed estimatedDuration
taskSchema.pre('save', async function () {
  if (this.remainingDuration > this.estimatedDuration) {
    throw new Error('remainingDuration cannot exceed estimatedDuration');
  }
});

// Virtual: isOverdue — true when deadline has passed and task is not completed
taskSchema.virtual('isOverdue').get(function () {
  return this.status !== 'completed' && this.deadline < new Date();
});

// Compound index: most queries filter by userId then sort/filter by deadline
taskSchema.index({ userId: 1, deadline: 1 });
taskSchema.index({ userId: 1, status: 1 });

module.exports = mongoose.model('Task', taskSchema);
