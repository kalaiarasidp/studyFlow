require('dotenv').config();
const mongoose = require('mongoose');
const { DateTime } = require('luxon');
const User = require('../models/User');
const Task = require('../models/Task');
const Schedule = require('../models/Schedule');
const StudySession = require('../models/StudySession');
const Notification = require('../models/Notification');
const { generateForUser } = require('../services/scheduleService');

const DEMO_USER = {
  name: 'Demo Student',
  email: 'demo@studyflow.app',
  password: 'Password123!',
  preferences: {
    maxDailyStudyMinutes: 240,
    preferredSessionMinutes: 60,
    minSessionMinutes: 20,
    breakMinutes: 10,
    timezone: 'Asia/Kolkata',
  },
  availability: [
    { dayOfWeek: 0, startTime: '16:00', endTime: '19:00' }, // Sunday
    { dayOfWeek: 1, startTime: '09:00', endTime: '12:00' }, // Monday
    { dayOfWeek: 1, startTime: '18:00', endTime: '20:00' },
    { dayOfWeek: 2, startTime: '09:00', endTime: '12:00' }, // Tuesday
    { dayOfWeek: 2, startTime: '18:00', endTime: '20:00' },
    { dayOfWeek: 3, startTime: '09:00', endTime: '12:00' }, // Wednesday
    { dayOfWeek: 3, startTime: '18:00', endTime: '20:00' },
    { dayOfWeek: 4, startTime: '09:00', endTime: '12:00' }, // Thursday
    { dayOfWeek: 4, startTime: '18:00', endTime: '20:00' },
    { dayOfWeek: 5, startTime: '09:00', endTime: '12:00' }, // Friday
    { dayOfWeek: 5, startTime: '18:00', endTime: '20:00' },
    { dayOfWeek: 6, startTime: '10:00', endTime: '13:00' }, // Saturday
  ],
};

// Completed work is historical input, never part of the scheduler's workload.
async function addSampleHistory(userId, scheduleId, now) {
  const history = [
    ['Limits and continuity', 'Mathematics', 45],
    ['Thread synchronization', 'Computer Science', 55],
    ['Primary source review', 'History', 35],
    ['Matrix transformations', 'Mathematics', 60],
    ['Memory allocation', 'Computer Science', 40],
    ['Essay outline', 'History', 50],
  ];
  const sessions = [];
  for (const [index, [title, subject, actualDuration]] of history.entries()) {
    const day = now.minus({ days: history.length - index }).startOf('day');
    const hour = day.weekday === 7 ? 16 : 10;
    const start = day.set({ hour });
    const task = await Task.create({
      userId, title, subject, estimatedDuration: 50, remainingDuration: 0,
      status: 'completed',
      completedAt: start.plus({ minutes: actualDuration }).toJSDate(),
      deadline: day.set({ hour: 20 }).toJSDate(),
      createdAt: day.minus({ days: 1 }).toJSDate(),
    });
    sessions.push({
      userId, scheduleId, taskId: task._id,
      startTime: start.toJSDate(), endTime: start.plus({ minutes: 50 }).toJSDate(),
      plannedDuration: 50, actualDuration, status: 'completed',
    });
    if (index === 3) {
      const previous = start.minus({ days: 1 });
      const missed = previous.set({ hour: previous.weekday === 7 ? 17 : 11 });
      sessions.push({
        userId, scheduleId, taskId: task._id,
        startTime: missed.toJSDate(), endTime: missed.plus({ minutes: 50 }).toJSDate(),
        plannedDuration: 50, actualDuration: 0, status: 'missed',
      });
    }
  }
  await StudySession.insertMany(sessions);
}

async function seedDemoData() {
  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI is not defined in .env');
  }

  await mongoose.connect(process.env.MONGO_URI);

  // Idempotent cleanup of previous demo user data
  const existing = await User.findOne({ email: DEMO_USER.email }).select('_id');
  if (existing) {
    await Promise.all([
      Task.deleteMany({ userId: existing._id }),
      Schedule.deleteMany({ userId: existing._id }),
      StudySession.deleteMany({ userId: existing._id }),
      Notification.deleteMany({ userId: existing._id }),
      User.deleteOne({ _id: existing._id }),
    ]);
  }

  const user = await User.create(DEMO_USER);
  const zone = DEMO_USER.preferences.timezone;
  const now = DateTime.now().setZone(zone);

  const demoTasks = [
    {
      userId: user._id,
      title: 'Calculus Problem Set',
      subject: 'Mathematics',
      description: 'Integration by parts and convergence series exercises.',
      deadline: now.plus({ days: 1 }).set({ hour: 21, minute: 0, second: 0 }).toJSDate(),
      estimatedDuration: 90,
      remainingDuration: 90,
      priority: 'high',
      status: 'pending',
    },
    {
      userId: user._id,
      title: 'OS Scheduling Lab',
      subject: 'Computer Science',
      description: 'Implement and benchmark EDF vs Round-Robin CPU scheduler.',
      deadline: now.plus({ days: 3 }).set({ hour: 18, minute: 0, second: 0 }).toJSDate(),
      estimatedDuration: 180,
      remainingDuration: 180,
      priority: 'medium',
      status: 'pending',
    },
    {
      userId: user._id,
      title: 'Modern History Essay',
      subject: 'History',
      description: 'Outline and draft 1,500-word analysis with primary sources.',
      deadline: now.plus({ days: 5 }).set({ hour: 20, minute: 0, second: 0 }).toJSDate(),
      estimatedDuration: 120,
      remainingDuration: 120,
      priority: 'low',
      status: 'pending',
    },
  ];

  await Task.insertMany(demoTasks);

  const generated = await generateForUser(user._id);
  await addSampleHistory(user._id, generated.schedule._id, now);

  console.log('Seeded StudyFlow demo account successfully:');
  console.log(`  Email:    ${DEMO_USER.email}`);
  console.log(`  Password: ${DEMO_USER.password}`);
  console.log('  Sample history: 6 completed tasks, 6 completed sessions and 1 missed session');
  console.log(`  Pending tasks: ${demoTasks.length}`);
  console.log(`  Planned sessions: ${generated.sessions.length} (Schedule v${generated.schedule.version})`);
  console.log(`  Infeasible tasks: ${generated.infeasibleTasks.length}`);

  await mongoose.disconnect();
}

seedDemoData()
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error('Demo seed failed:', err);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
