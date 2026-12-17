const { DateTime } = require('luxon');
const { buildSlots, getDayKey, isIntervalInsideAvailability } = require('../src/services/scheduler/slotBuilder');
const { allocateSessionMinutes, splitTask } = require('../src/services/scheduler/taskSplitter');
const { checkFeasibility } = require('../src/services/scheduler/feasibilityChecker');
const { validateSchedule } = require('../src/services/scheduler/conflictDetector');
const { generateSchedule } = require('../src/services/scheduler/edfScheduler');

const ist = (isoLocal) => DateTime.fromISO(isoLocal, { zone: 'Asia/Kolkata' }).toJSDate();
const ny = (isoLocal) => DateTime.fromISO(isoLocal, { zone: 'America/New_York' }).toJSDate();

describe('StudyFlow Pure Scheduling Engine', () => {
  test('1. Worked example (3 tasks, weekly availability, breaks, daily limit, tiny-leftover avoidance)', () => {
    const now = ist('2026-12-07T08:30:00'); // Monday
    const availability = [
      { dayOfWeek: 1, startTime: '09:00', endTime: '11:00' },
      { dayOfWeek: 1, startTime: '18:00', endTime: '20:00' },
      { dayOfWeek: 2, startTime: '09:00', endTime: '11:30' },
      { dayOfWeek: 3, startTime: '19:00', endTime: '21:00' },
    ];
    const preferences = {
      maxDailyStudyMinutes: 150,
      preferredSessionMinutes: 60,
      minSessionMinutes: 20,
      breakMinutes: 10,
      timezone: 'Asia/Kolkata',
    };
    const tasks = [
      {
        _id: 'task-a',
        title: 'Calc Problem Set',
        remainingDuration: 90,
        deadline: ist('2026-12-07T20:00:00'),
        priority: 'medium',
        status: 'pending',
      },
      {
        _id: 'task-b',
        title: 'OS Lab Report',
        remainingDuration: 100,
        deadline: ist('2026-12-08T18:00:00'),
        priority: 'high',
        status: 'pending',
      },
      {
        _id: 'task-c',
        title: 'History Reading',
        remainingDuration: 70,
        deadline: ist('2026-12-08T18:00:00'),
        priority: 'low',
        status: 'pending',
      },
    ];

    const result = generateSchedule({ tasks, availability, preferences, now });

    expect(result.infeasibleTasks).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(typeof result.generationTimeMs).toBe('number');
    expect(result.generationTimeMs).toBeGreaterThanOrEqual(0);

    expect(result.sessions).toHaveLength(6);
    expect(
      result.sessions.map((s) => ({
        taskId: s.taskId,
        start: DateTime.fromJSDate(s.startTime, { zone: 'Asia/Kolkata' }).toFormat('yyyy-MM-dd HH:mm'),
        end: DateTime.fromJSDate(s.endTime, { zone: 'Asia/Kolkata' }).toFormat('yyyy-MM-dd HH:mm'),
        plannedDuration: s.plannedDuration,
      }))
    ).toEqual([
      { taskId: 'task-a', start: '2026-12-07 09:00', end: '2026-12-07 10:00', plannedDuration: 60 },
      { taskId: 'task-a', start: '2026-12-07 10:10', end: '2026-12-07 10:40', plannedDuration: 30 },
      { taskId: 'task-b', start: '2026-12-07 18:00', end: '2026-12-07 19:00', plannedDuration: 60 },
      { taskId: 'task-b', start: '2026-12-08 09:00', end: '2026-12-08 09:40', plannedDuration: 40 },
      { taskId: 'task-c', start: '2026-12-08 09:50', end: '2026-12-08 10:40', plannedDuration: 50 },
      { taskId: 'task-c', start: '2026-12-08 10:50', end: '2026-12-08 11:10', plannedDuration: 20 },
    ]);

    expect(validateSchedule(result.sessions, { availability, preferences, tasks })).toEqual([]);
  });

  test('2. Task splitting avoids tiny orphan fragments and handles indivisible tiny tasks', () => {
    expect(splitTask(130, { preferredSessionMinutes: 60, minSessionMinutes: 20 })).toEqual([60, 50, 20]);
    expect(splitTask(65, { preferredSessionMinutes: 50, minSessionMinutes: 20 })).toEqual([45, 20]);
    expect(splitTask(75, { preferredSessionMinutes: 50, minSessionMinutes: 20 })).toEqual([50, 25]);
    expect(splitTask(10, { preferredSessionMinutes: 50, minSessionMinutes: 20 })).toEqual([10]);

    // Tight slot that would strand a 10m tail (< minSession=20) should be skipped
    expect(
      allocateSessionMinutes({
        taskRemaining: 30,
        slotRemaining: 25,
        dailyLeft: 100,
        preferredSessionMinutes: 50,
        minSessionMinutes: 20,
      })
    ).toBe(0);
  });

  test('3. Infeasible task detection reports exact shortfallMinutes and warnings', () => {
    const now = ist('2026-12-07T08:00:00');
    const availability = [{ dayOfWeek: 1, startTime: '09:00', endTime: '11:00' }]; // 120m total
    const preferences = {
      maxDailyStudyMinutes: 240,
      preferredSessionMinutes: 60,
      minSessionMinutes: 20,
      breakMinutes: 0,
      timezone: 'Asia/Kolkata',
    };
    const tasks = [
      {
        _id: 'big-task',
        title: 'Thesis Draft',
        remainingDuration: 180,
        deadline: ist('2026-12-07T15:00:00'),
      },
      {
        _id: 'expired-task',
        title: 'Old Quiz',
        remainingDuration: 45,
        deadline: ist('2026-12-07T07:00:00'),
      },
    ];

    const result = generateSchedule({ tasks, availability, preferences, now });

    expect(result.sessions).toHaveLength(2);
    expect(result.sessions.reduce((sum, s) => sum + s.plannedDuration, 0)).toBe(120);
    expect(result.infeasibleTasks).toEqual([
      { taskId: 'big-task', shortfallMinutes: 60 },
      { taskId: 'expired-task', shortfallMinutes: 45 },
    ]);
    expect(result.warnings.some((w) => w.includes('Thesis Draft') && w.includes('60 min short'))).toBe(true);
    expect(result.warnings.some((w) => w.includes('Old Quiz') && w.includes('past its deadline'))).toBe(true);
  });

  test('4. Earlier deadline overrides priority and input order; equal deadlines break ties by priority', () => {
    const now = ist('2026-12-07T08:00:00');
    const availability = [{ dayOfWeek: 1, startTime: '09:00', endTime: '13:00' }];
    const preferences = {
      maxDailyStudyMinutes: 240,
      preferredSessionMinutes: 60,
      minSessionMinutes: 20,
      breakMinutes: 0,
      timezone: 'Asia/Kolkata',
    };
    const tasks = [
      {
        _id: 'later-high',
        title: 'Later High',
        remainingDuration: 60,
        deadline: ist('2026-12-08T12:00:00'),
        priority: 'high',
      },
      {
        _id: 'same-low',
        title: 'Early Low',
        remainingDuration: 60,
        deadline: ist('2026-12-07T18:00:00'),
        priority: 'low',
      },
      {
        _id: 'same-high',
        title: 'Early High',
        remainingDuration: 60,
        deadline: ist('2026-12-07T18:00:00'),
        priority: 'high',
      },
    ];

    const result = generateSchedule({ tasks, availability, preferences, now });
    expect(result.sessions.map((s) => s.taskId)).toEqual(['same-high', 'same-low', 'later-high']);
  });

  test('5. Daily limit enforcement caps daily study and spills overflow into next day', () => {
    const now = ist('2026-12-07T08:00:00');
    const availability = [
      { dayOfWeek: 1, startTime: '09:00', endTime: '15:00' }, // 360 min available
      { dayOfWeek: 2, startTime: '09:00', endTime: '15:00' },
    ];
    const preferences = {
      maxDailyStudyMinutes: 120,
      preferredSessionMinutes: 60,
      minSessionMinutes: 20,
      breakMinutes: 0,
      timezone: 'Asia/Kolkata',
    };
    const tasks = [
      {
        _id: 'multi-day',
        title: 'Exam Prep',
        remainingDuration: 200,
        deadline: ist('2026-12-09T12:00:00'),
      },
    ];

    const result = generateSchedule({ tasks, availability, preferences, now });

    const monTotal = result.sessions
      .filter((s) => s.dayKey === '2026-12-07')
      .reduce((acc, s) => acc + s.plannedDuration, 0);
    const tueTotal = result.sessions
      .filter((s) => s.dayKey === '2026-12-08')
      .reduce((acc, s) => acc + s.plannedDuration, 0);

    expect(monTotal).toBe(120);
    expect(tueTotal).toBe(80);
    expect(validateSchedule(result.sessions, { availability, preferences, tasks })).toEqual([]);
  });

  test('6. Break insertion separates consecutive sessions in the same window without requiring trailing break', () => {
    const now = ist('2026-12-07T08:00:00');
    // 09:00-11:00 = 120 min: 50 + 10(break) + 50 + 10(break) -> wait: 50 + 10 + 50 = 110, 10m left (<20)
    // Use 09:00-11:20 = 140 min: 50 + 10 + 50 + 10 + 20 = 140 (exact fit with no trailing break!)
    const availability = [{ dayOfWeek: 1, startTime: '09:00', endTime: '11:20' }];
    const preferences = {
      maxDailyStudyMinutes: 240,
      preferredSessionMinutes: 50,
      minSessionMinutes: 20,
      breakMinutes: 10,
      timezone: 'Asia/Kolkata',
    };
    const tasks = [
      {
        _id: 'task-1',
        title: 'Deep Work',
        remainingDuration: 120,
        deadline: ist('2026-12-07T20:00:00'),
      },
    ];

    const result = generateSchedule({ tasks, availability, preferences, now });
    expect(result.sessions).toHaveLength(3);
    expect(result.sessions.map((s) => s.plannedDuration)).toEqual([50, 50, 20]);

    const gap1 = (result.sessions[1].startTime - result.sessions[0].endTime) / 60_000;
    const gap2 = (result.sessions[2].startTime - result.sessions[1].endTime) / 60_000;
    expect(gap1).toBe(10);
    expect(gap2).toBe(10);
    expect(result.sessions[2].endTime.getTime()).toBe(ist('2026-12-07T11:20:00').getTime());
  });

  test('7. No sessions outside availability and conflictDetector catches all 5 violation types', () => {
    const availability = [{ dayOfWeek: 1, startTime: '09:00', endTime: '12:00' }];
    const preferences = { maxDailyStudyMinutes: 100, timezone: 'Asia/Kolkata' };
    const tasks = [
      {
        _id: 't1',
        remainingDuration: 60,
        deadline: ist('2026-12-07T11:00:00'),
      },
    ];

    const badSessions = [
      // Valid start, but overlaps next and exceeds deadline 11:00 and pushes daily total > 100
      {
        _id: 's1',
        taskId: 't1',
        startTime: ist('2026-12-07T10:15:00'),
        endTime: ist('2026-12-07T11:15:00'),
        plannedDuration: 60,
        status: 'scheduled',
      },
      // Overlaps s1, outside availability (12:30 > 12:00), after deadline, over-allocates t1 (60+60 > 60)
      {
        _id: 's2',
        taskId: 't1',
        startTime: ist('2026-12-07T11:00:00'),
        endTime: ist('2026-12-07T12:30:00'),
        plannedDuration: 90,
        status: 'scheduled',
      },
    ];

    const violations = validateSchedule(badSessions, { availability, preferences, tasks });
    const types = new Set(violations.map((v) => v.type));

    expect(types.has('OVERLAP')).toBe(true);
    expect(types.has('OUTSIDE_AVAILABILITY')).toBe(true);
    expect(types.has('DAILY_LIMIT_EXCEEDED')).toBe(true);
    expect(types.has('AFTER_DEADLINE')).toBe(true);
    expect(types.has('OVER_ALLOCATION')).toBe(true);

    // Also verify helper directly
    expect(
      isIntervalInsideAvailability(ist('2026-12-07T09:00:00'), ist('2026-12-07T12:00:00'), availability, 'Asia/Kolkata')
    ).toBe(true);
    expect(
      isIntervalInsideAvailability(ist('2026-12-07T11:30:00'), ist('2026-12-07T12:01:00'), availability, 'Asia/Kolkata')
    ).toBe(false);
  });

  test('8. No sessions after deadline even when availability window extends past deadline', () => {
    const now = ist('2026-12-07T14:00:00');
    const availability = [{ dayOfWeek: 1, startTime: '14:00', endTime: '18:00' }];
    const preferences = {
      maxDailyStudyMinutes: 240,
      preferredSessionMinutes: 60,
      minSessionMinutes: 20,
      breakMinutes: 10,
      timezone: 'Asia/Kolkata',
    };
    const tasks = [
      {
        _id: 'urgent',
        title: 'Mid-window deadline',
        remainingDuration: 90,
        deadline: ist('2026-12-07T15:15:00'), // only 75m available before deadline
      },
      {
        _id: 'later',
        title: 'Later task',
        remainingDuration: 60,
        deadline: ist('2026-12-07T20:00:00'),
      },
    ];

    const result = generateSchedule({ tasks, availability, preferences, now });

    for (const s of result.sessions) {
      const task = tasks.find((t) => t._id === s.taskId);
      expect(s.endTime.getTime()).toBeLessThanOrEqual(task.deadline.getTime());
    }
    // 14:00-15:00 (60m) + 10m break leaves 15:10-15:15 (5m < minSession=20),
    // so urgent gets 60m (shortfall 30m) and later starts at 15:10.
    expect(result.infeasibleTasks).toEqual([{ taskId: 'urgent', shortfallMinutes: 30 }]);
    expect(result.sessions).toHaveLength(2);
    expect(result.sessions[0].taskId).toBe('urgent');
    expect(result.sessions[1].taskId).toBe('later');
    expect(result.sessions[1].startTime.getTime()).toBe(ist('2026-12-07T15:10:00').getTime());
  });

  test('9. Zero availability produces 0 sessions, infeasible tasks, and clear warning', () => {
    const now = ist('2026-12-07T08:00:00');
    const tasks = [
      {
        _id: 't1',
        title: 'Read Chapter 5',
        remainingDuration: 50,
        deadline: ist('2026-12-09T12:00:00'),
      },
    ];

    const result = generateSchedule({
      tasks,
      availability: [],
      preferences: { timezone: 'Asia/Kolkata' },
      now,
    });

    expect(result.sessions).toEqual([]);
    expect(result.infeasibleTasks).toEqual([{ taskId: 't1', shortfallMinutes: 50 }]);
    expect(result.warnings.some((w) => /no weekly availability/i.test(w))).toBe(true);
  });

  test('10. Timezone & DST correctness across non-UTC local day boundaries and spring-forward', () => {
    // (a) Asia/Kolkata late-night window crossing UTC midnight (22:00 IST = 16:30 UTC; 01:00 IST next day = 19:30 UTC same UTC day)
    const nowIst = ist('2026-12-07T20:00:00'); // Monday evening IST
    const istAvailability = [
      { dayOfWeek: 1, startTime: '22:00', endTime: '24:00' }, // Mon IST (2026-12-07)
      { dayOfWeek: 2, startTime: '00:00', endTime: '02:00' }, // Tue IST (2026-12-08) -> still 2026-12-07 in UTC!
    ];
    const slotsIst = buildSlots({
      availability: istAvailability,
      timezone: 'Asia/Kolkata',
      startDate: nowIst,
      endDate: ist('2026-12-08T05:00:00'),
    });

    expect(slotsIst).toHaveLength(2);
    expect(slotsIst[0].dayKey).toBe('2026-12-07');
    expect(slotsIst[1].dayKey).toBe('2026-12-08');
    expect(getDayKey(slotsIst[1].startTime, 'Asia/Kolkata')).toBe('2026-12-08');

    // (b) America/New_York DST spring-forward on Sunday 2026-03-08 (02:00 -> 03:00 skipped)
    const dstStart = ny('2026-03-08T00:00:00'); // EST (UTC-5)
    const dstEnd = ny('2026-03-09T12:00:00');   // EDT (UTC-4)
    const nySlots = buildSlots({
      availability: [
        { dayOfWeek: 0, startTime: '01:00', endTime: '04:00' }, // spans 02:00->03:00 jump = 120 real minutes!
        { dayOfWeek: 1, startTime: '09:00', endTime: '11:00' }, // Monday 09:00 EDT = 13:00 UTC
      ],
      timezone: 'America/New_York',
      startDate: dstStart,
      endDate: dstEnd,
    });

    expect(nySlots).toHaveLength(2);
    expect(nySlots[0].durationMinutes).toBe(120);
    expect(nySlots[1].durationMinutes).toBe(120);
    expect(nySlots[1].startTime.toISOString()).toBe('2026-03-09T13:00:00.000Z');
  });

  test('11. Regeneration keeps completed/in-progress sessions, enforces remaining daily cap, and discards future scheduled ones', () => {
    const now = ist('2026-12-07T10:00:00');
    const availability = [{ dayOfWeek: 1, startTime: '09:00', endTime: '13:00' }];
    const preferences = {
      maxDailyStudyMinutes: 120,
      preferredSessionMinutes: 60,
      minSessionMinutes: 20,
      breakMinutes: 10,
      timezone: 'Asia/Kolkata',
    };
    const tasks = [
      {
        _id: 't1',
        title: 'Algorithms',
        remainingDuration: 60,
        deadline: ist('2026-12-07T18:00:00'),
      },
    ];
    const existingSessions = [
      // Completed 09:00-10:00 (60m): reduces today's dailyLeft from 120 to 60 and blocks 09:00-10:10
      {
        _id: 'done-1',
        taskId: 't1',
        startTime: ist('2026-12-07T09:00:00'),
        endTime: ist('2026-12-07T10:00:00'),
        plannedDuration: 60,
        actualDuration: 60,
        status: 'completed',
      },
      // Old future scheduled session (should be discarded and recomputed)
      {
        _id: 'stale-future',
        taskId: 't1',
        startTime: ist('2026-12-07T11:30:00'),
        endTime: ist('2026-12-07T12:30:00'),
        plannedDuration: 60,
        status: 'scheduled',
      },
    ];

    const result = generateSchedule({ tasks, availability, preferences, now, existingSessions });
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0].startTime.getTime()).toBe(ist('2026-12-07T10:10:00').getTime());
    expect(result.sessions[0].endTime.getTime()).toBe(ist('2026-12-07T11:10:00').getTime());
    expect(result.sessions[0].plannedDuration).toBe(60);

    // Direct feasibilityChecker check
    const feas = checkFeasibility({
      tasks,
      remainingByTask: new Map([['t1', 0]]),
      availability,
      now,
    });
    expect(feas.isFeasible).toBe(true);
  });
});
