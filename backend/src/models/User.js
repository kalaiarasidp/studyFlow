const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const availabilitySlotSchema = new mongoose.Schema(
  {
    dayOfWeek: {
      type: Number,
      required: true,
      min: 0,
      max: 6, // 0 = Sunday … 6 = Saturday
    },
    startTime: {
      type: String,
      required: true,
      match: [/^\d{2}:\d{2}$/, 'startTime must be HH:mm'],
    },
    endTime: {
      type: String,
      required: true,
      match: [/^\d{2}:\d{2}$/, 'endTime must be HH:mm'],
    },
  },
  { _id: false } // no separate _id for sub-documents
);

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [8, 'Password must be at least 8 characters'],
      select: false, // never returned in queries unless explicitly asked
    },
    preferences: {
      maxDailyStudyMinutes: { type: Number, default: 240, min: 30 },
      preferredSessionMinutes: { type: Number, default: 50, min: 10 },
      minSessionMinutes: { type: Number, default: 20, min: 5 },
      breakMinutes: { type: Number, default: 10, min: 0 },
      timezone: { type: String, default: 'Asia/Kolkata' },
    },
    availability: {
      type: [availabilitySlotSchema],
      default: [],
      validate: {
        validator(slots) {
          return slots.every((s) => s.startTime < s.endTime);
        },
        message: 'Each availability slot must have startTime before endTime',
      },
    },
  },
  { timestamps: true }
);

// Hash password before saving (only when it has been modified)
userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 12);
});

// Instance method used during login
userSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('User', userSchema);
