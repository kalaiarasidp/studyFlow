import { useCallback, useMemo, useState } from 'react';
import { useClock } from '../hooks/useClock';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useSchedule } from '../hooks/useSchedule';
import { useTasks } from '../hooks/useTasks';
import { useSocketEvent } from '../hooks/useSocket';
import { PRIORITY_COLOR, deadlineLabel } from '../components/tasks/taskUtils';
import SessionDetailsModal from '../components/calendar/SessionDetailsModal';
import {
  formatDateTimeInZone,
  formatDayKeyHeader,
  formatDurationMinutes,
  formatHourLabel,
  formatTimeInZone,
  getWeekDays,
  getZonedParts,
  mapSessionsByDay,
  resolveTimeZone,
  shiftDayKey,
} from '../utils/calendarUtils';

const HOUR_HEIGHT_PX = 64;
const PX_PER_MINUTE = HOUR_HEIGHT_PX / 60;

const SESSION_STYLES = {
  scheduled: {
    card: 'bg-teal-50 dark:bg-teal-500/20 border-teal-200 dark:border-teal-400/45 border-l-[3px] border-l-teal-600 dark:border-l-teal-400 hover:bg-teal-100/80 dark:hover:bg-teal-500/30 text-teal-950 dark:text-teal-50 shadow-xs',
    badge: 'bg-teal-600/15 dark:bg-teal-500/30 text-teal-800 dark:text-teal-200',
    label: 'Scheduled',
  },
  completed: {
    card: 'bg-emerald-50 dark:bg-emerald-500/20 border-emerald-200 dark:border-emerald-400/45 border-l-[3px] border-l-emerald-600 dark:border-l-emerald-400 hover:bg-emerald-100/80 dark:hover:bg-emerald-500/30 text-emerald-950 dark:text-emerald-50 shadow-xs',
    badge: 'bg-emerald-600/15 dark:bg-emerald-500/30 text-emerald-800 dark:text-emerald-200',
    label: 'Completed',
  },
  missed: {
    card: 'bg-rose-50 dark:bg-rose-500/20 border-rose-200 dark:border-rose-400/45 border-l-[3px] border-l-rose-600 dark:border-l-rose-400 hover:bg-rose-100/80 dark:hover:bg-rose-500/30 text-rose-950 dark:text-rose-50 shadow-xs',
    badge: 'bg-rose-600/15 dark:bg-rose-500/30 text-rose-800 dark:text-rose-200',
    label: 'Missed',
  },
  cancelled: {
    card: 'bg-slate-100 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.1] hover:bg-slate-200/70 dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300',
    badge: 'bg-slate-200 dark:bg-white/[0.08] text-slate-700 dark:text-slate-300',
    label: 'Cancelled',
  },
};

export default function Calendar() {
  const { user } = useAuth();
  const timeZone = resolveTimeZone(user?.preferences?.timezone);

  const {
    schedule,
    sessions,
    warnings,
    infeasibleTasks,
    loading,
    generating,
    error,
    actionError,
    refetch: refetchSchedule,
    generate,
    regenerate,
    completeSession,
    missSession,
    rescheduleSession,
  } = useSchedule();

  const { tasks, refetch: refetchTasks } = useTasks({ sort: 'deadline' });

  useSocketEvent(['connect', 'schedule:updated', 'session:updated'], () => {
    refetchSchedule({ silent: true });
  });

  useSocketEvent(['connect', 'task:updated', 'task:completed'], () => {
    refetchTasks({ silent: true });
  });

  const now = useClock();
  const todayParts = useMemo(() => getZonedParts(now, timeZone), [now, timeZone]);
  const [viewMode, setViewMode] = useState('week');
  const [chosenDay, setAnchorDayKey] = useState(null);
  const anchorDayKey = chosenDay ?? todayParts.dayKey;
  const [selectedSession, setSelectedSession] = useState(null);
  const closeSession = useCallback(() => setSelectedSession(null), []);

  const visibleDays = useMemo(() => {
    if (viewMode === 'day') {
      const meta = formatDayKeyHeader(anchorDayKey);
      return [{ ...meta, isToday: anchorDayKey === todayParts.dayKey }];
    }
    return getWeekDays(anchorDayKey, todayParts.dayKey);
  }, [viewMode, anchorDayKey, todayParts.dayKey]);

  const sessionsByDay = useMemo(
    () => mapSessionsByDay(sessions, timeZone),
    [sessions, timeZone]
  );

  const { startHour, endHour, hours } = useMemo(() => {
    let minHour = 6;
    let maxHour = 23;

    for (const day of visibleDays) {
      const slices = sessionsByDay[day.dayKey] ?? [];
      for (const slice of slices) {
        minHour = Math.min(minHour, Math.floor(slice.startMinutes / 60));
        maxHour = Math.max(maxHour, Math.ceil(slice.endMinutes / 60));
      }
    }

    minHour = Math.max(0, minHour);
    maxHour = Math.min(24, Math.max(minHour + 1, maxHour));

    const list = [];
    for (let h = minHour; h < maxHour; h += 1) {
      list.push(h);
    }
    return { startHour: minHour, endHour: maxHour, hours: list };
  }, [visibleDays, sessionsByDay]);

  const upcomingTasks = useMemo(() => {
    const map = new Map();
    for (const t of tasks) {
      map.set(t._id, t);
    }
    return {
      list: tasks.filter((t) => t.status !== 'completed'),
      byId: map,
    };
  }, [tasks]);

  const deadlinesByDay = useMemo(() => {
    const grouped = {};
    for (const task of upcomingTasks.list) {
      if (!task.deadline) continue;
      const key = getZonedParts(task.deadline, timeZone).dayKey;
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(task);
    }
    return grouped;
  }, [upcomingTasks.list, timeZone]);

  const resolvedInfeasible = useMemo(
    () =>
      infeasibleTasks.map((item) => {
        const populated =
          typeof item.taskId === 'object' && item.taskId !== null ? item.taskId : null;
        const fallback = populated ? null : upcomingTasks.byId.get(String(item.taskId));
        const task = populated ?? fallback;
        return {
          taskId: String(populated?._id ?? item.taskId),
          title: task?.title ?? 'Untitled task',
          deadline: task?.deadline ?? null,
          shortfallMinutes: item.shortfallMinutes,
        };
      }),
    [infeasibleTasks, upcomingTasks.byId]
  );

  const navigatePeriod = (direction) => {
    const step = viewMode === 'week' ? 7 : 1;
    setAnchorDayKey(shiftDayKey(anchorDayKey, direction * step));
  };

  const handleGenerateClick = async () => {
    try {
      if (schedule) {
        await regenerate();
      } else {
        await generate();
      }
    } catch {
      // surfaced via actionError
    }
  };

  const periodLabel =
    viewMode === 'day'
      ? visibleDays[0].fullLabel
      : `${visibleDays[0].monthShort} ${visibleDays[0].dayNum} – ${visibleDays[6].monthShort} ${visibleDays[6].dayNum}`;

  const gridHeightPx = hours.length * HOUR_HEIGHT_PX;
  const nowMinutes = todayParts.minutesOfDay;
  const showNowLine = nowMinutes >= startHour * 60 && nowMinutes <= endHour * 60;
  const nowTopPx = (nowMinutes - startHour * 60) * PX_PER_MINUTE;

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">Study Calendar</h2>
            {schedule && (
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-white/[0.08] sf-mono">
                v{schedule.version}
              </span>
            )}
            <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-500/15 border border-teal-200 dark:border-teal-500/30 px-2.5 py-0.5 rounded-full">
              {timeZone}
            </span>
          </div>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-0.5">
            {schedule
              ? `${sessions.length} study session${sessions.length === 1 ? '' : 's'} · generated in ${schedule.generationTimeMs ?? 0} ms`
              : 'No schedule generated yet. Click Generate Schedule to build your study plan.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center bg-white dark:bg-[#111827] border border-slate-200 dark:border-white/[0.08] rounded-xl p-1 shadow-xs">
            <button
              type="button"
              onClick={() => navigatePeriod(-1)}
              className="px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] rounded-lg transition cursor-pointer"
            >
              ← Prev
            </button>
            <button
              type="button"
              onClick={() => setAnchorDayKey(null)}
              className="px-2.5 py-1.5 text-xs font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-white/[0.06] rounded-lg transition cursor-pointer"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => navigatePeriod(1)}
              className="px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] rounded-lg transition cursor-pointer"
            >
              Next →
            </button>
          </div>

          <span className="text-sm font-bold text-slate-800 dark:text-slate-200 px-2">{periodLabel}</span>

          <div className="flex items-center bg-white dark:bg-[#111827] border border-slate-200 dark:border-white/[0.08] rounded-xl p-1 shadow-xs">
            <button
              type="button"
              onClick={() => setViewMode('day')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer ${
                viewMode === 'day'
                  ? 'bg-gradient-to-r from-teal-600 to-cyan-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Daily
            </button>
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer ${
                viewMode === 'week'
                  ? 'bg-gradient-to-r from-teal-600 to-cyan-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Weekly
            </button>
          </div>

          <button
            type="button"
            onClick={handleGenerateClick}
            disabled={generating || loading}
            className="btn-primary px-4 py-2.5 shrink-0"
          >
            {generating && (
              <span className="inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            )}
            {generating
              ? schedule
                ? 'Regenerating…'
                : 'Generating…'
              : schedule
                ? 'Regenerate Schedule'
                : 'Generate Schedule'}
          </button>
        </div>
      </div>

      {(error || actionError) && (
        <div className="bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm rounded-xl px-4 py-3">
          {actionError || error}
        </div>
      )}

      {(resolvedInfeasible.length > 0 || warnings.length > 0) && (
        <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/35 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-200 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 text-xs font-bold">
                !
              </span>
              <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                {resolvedInfeasible.length > 0
                  ? `${resolvedInfeasible.length} task${resolvedInfeasible.length === 1 ? '' : 's'} cannot fit before ${resolvedInfeasible.length === 1 ? 'its' : 'their'} deadline`
                  : 'Schedule Warnings'}
              </h3>
            </div>
            <Link
              to="/availability"
              className="text-xs font-semibold text-amber-800 dark:text-amber-300 hover:underline underline-offset-4"
            >
              Adjust availability or daily limits →
            </Link>
          </div>

          {resolvedInfeasible.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {resolvedInfeasible.map((item) => (
                <div
                  key={item.taskId}
                  className="bg-white dark:bg-[#0b111e] border border-amber-200 dark:border-amber-500/30 rounded-xl px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{item.title}</p>
                    {item.deadline && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Due {formatDateTimeInZone(item.deadline, timeZone)}
                      </p>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 px-2.5 py-1 rounded-lg shrink-0 sf-mono">
                    Need {formatDurationMinutes(item.shortfallMinutes)} more before the deadline
                  </span>
                </div>
              ))}
            </div>
          )}

          {warnings.length > 0 && (
            <ul className="text-xs text-amber-900/80 dark:text-amber-200/90 space-y-1 list-disc list-inside">
              {warnings.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Main Content */}
      <div className="grid grid-cols-1 xl:grid-cols-4 gap-6 items-start">
        <section className="xl:col-span-3 sf-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              {['scheduled', 'completed', 'missed'].map((status) => (
                <span key={status} className="flex items-center gap-2 text-slate-700 dark:text-slate-300 font-semibold">
                  <span className={`w-3 h-3 rounded border ${SESSION_STYLES[status].card}`} />
                  {SESSION_STYLES[status].label}
                </span>
              ))}
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Click any block to complete, miss, or reschedule
            </span>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              <div className="h-10 bg-slate-100 dark:bg-white/[0.05] rounded-xl animate-pulse" />
              <div className="h-96 bg-slate-100 dark:bg-white/[0.03] rounded-xl animate-pulse" />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <div className={viewMode === 'week' ? 'min-w-[820px]' : 'w-full'}>
                {/* Day Headers */}
                <div className="flex border-b border-slate-200 dark:border-white/[0.07] bg-slate-50/90 dark:bg-[#0d1322]/90 sticky top-0 z-10">
                  <div className="w-16 shrink-0 border-r border-slate-200 dark:border-white/[0.06] py-3 px-2 text-[11px] font-bold uppercase tracking-wider text-slate-400 text-right">
                    Time
                  </div>
                  <div
                    className={`flex-1 grid ${
                      viewMode === 'week' ? 'grid-cols-7' : 'grid-cols-1'
                    }`}
                  >
                    {visibleDays.map((day) => {
                      const slices = sessionsByDay[day.dayKey] ?? [];
                      const totalMin = slices.reduce(
                        (sum, sl) => sum + (sl.endMinutes - sl.startMinutes),
                        0
                      );
                      const dueCount = (deadlinesByDay[day.dayKey] ?? []).length;

                      return (
                        <div
                          key={day.dayKey}
                          className={`px-3 py-2.5 border-r last:border-r-0 border-slate-200 dark:border-white/[0.06] ${
                            day.isToday ? 'bg-teal-50/80 dark:bg-teal-500/[0.08]' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span
                              className={`text-xs font-bold ${
                                day.isToday ? 'text-teal-700 dark:text-teal-300' : 'text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              {day.shortDay} {day.dayNum}
                            </span>
                            {dueCount > 0 && (
                              <span
                                title={`${dueCount} task deadline(s) on this day`}
                                className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30"
                              >
                                {dueCount} due
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 sf-mono">
                            {totalMin > 0 ? formatDurationMinutes(totalMin) : 'Free'}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Time Grid Body */}
                <div className="flex relative" style={{ height: `${gridHeightPx}px` }}>
                  <div className="w-16 shrink-0 border-r border-slate-200 dark:border-white/[0.06] relative select-none">
                    {hours.map((h, idx) => (
                      <div
                        key={h}
                        className="absolute right-2.5 text-[11px] text-slate-400 dark:text-slate-500 -translate-y-2 sf-mono"
                        style={{ top: `${idx === 0 ? 8 : idx * HOUR_HEIGHT_PX}px` }}
                      >
                        {formatHourLabel(h)}
                      </div>
                    ))}
                  </div>

                  <div
                    className={`flex-1 grid relative ${
                      viewMode === 'week' ? 'grid-cols-7' : 'grid-cols-1'
                    }`}
                  >
                    <div className="absolute inset-0 pointer-events-none">
                      {hours.map((h, idx) => (
                        <div
                          key={h}
                          className="border-t border-slate-100 dark:border-white/[0.05] w-full absolute left-0"
                          style={{ top: `${idx * HOUR_HEIGHT_PX}px` }}
                        />
                      ))}
                    </div>

                    {visibleDays.map((day) => {
                      const slices = sessionsByDay[day.dayKey] ?? [];

                      return (
                        <div
                          key={day.dayKey}
                          className={`relative border-r last:border-r-0 border-slate-100 dark:border-white/[0.05] ${
                            day.isToday ? 'bg-teal-50/40 dark:bg-teal-500/[0.03]' : ''
                          }`}
                        >
                          {day.isToday && showNowLine && (
                            <div
                              className="absolute left-0 right-0 z-20 pointer-events-none flex items-center"
                              style={{ top: `${nowTopPx}px` }}
                            >
                              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 -ml-1.5 shadow-sm" />
                              <div className="h-[2px] flex-1 bg-rose-500/80" />
                            </div>
                          )}

                          {slices.map((slice, idx) => {
                            const { session, startMinutes, endMinutes } = slice;
                            const topPx = (startMinutes - startHour * 60) * PX_PER_MINUTE;
                            const heightPx = Math.max(24, (endMinutes - startMinutes) * PX_PER_MINUTE);
                            const status = session.status ?? 'scheduled';
                            const theme = SESSION_STYLES[status] ?? SESSION_STYLES.scheduled;
                            const task =
                              typeof session.taskId === 'object' && session.taskId !== null
                                ? session.taskId
                                : null;
                            const title = task?.title ?? 'Study Session';
                            const subject = task?.subject;
                            const duration =
                              session.actualDuration ??
                              session.plannedDuration ??
                              endMinutes - startMinutes;
                            const isCompact = heightPx < 48;

                            return (
                              <button
                                key={`${session._id ?? session.taskId}-${idx}`}
                                type="button"
                                onClick={() => setSelectedSession(session)}
                                style={{ top: `${topPx}px`, height: `${heightPx}px` }}
                                className={`absolute left-1 right-1 z-10 rounded-xl border px-2.5 py-1.5 text-left transition overflow-hidden flex flex-col justify-between cursor-pointer ${theme.card}`}
                              >
                                {isCompact ? (
                                  <div className="flex items-center justify-between gap-1 text-[11px] leading-tight">
                                    <span className="font-semibold truncate">{title}</span>
                                    <span className="opacity-85 shrink-0 sf-mono">
                                      {formatDurationMinutes(duration)}
                                    </span>
                                  </div>
                                ) : (
                                  <>
                                    <div className="min-w-0">
                                      <div className="flex items-center justify-between gap-1">
                                        <p className="text-xs font-bold truncate">{title}</p>
                                        <span
                                          className={`text-[10px] px-1.5 py-0.2 rounded shrink-0 sf-mono font-semibold ${theme.badge}`}
                                        >
                                          {formatDurationMinutes(duration)}
                                        </span>
                                      </div>
                                      {subject && (
                                        <p className="text-[11px] opacity-80 truncate">{subject}</p>
                                      )}
                                    </div>
                                    <div className="flex items-center justify-between gap-1 text-[10px] opacity-85 sf-mono">
                                      <span className="truncate">
                                        {formatTimeInZone(session.startTime, timeZone)} –{' '}
                                        {formatTimeInZone(session.endTime, timeZone)}
                                      </span>
                                      {viewMode === 'day' && (
                                        <span className="uppercase tracking-wider font-bold">
                                          {theme.label}
                                        </span>
                                      )}
                                    </div>
                                  </>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Upcoming Deadlines Sidebar */}
        <aside className="sf-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
              Upcoming Deadlines
            </h3>
            <Link to="/tasks" className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline">
              Manage →
            </Link>
          </div>

          {upcomingTasks.list.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              No pending tasks. Add tasks to build your study schedule.
            </p>
          ) : (
            <div className="space-y-2.5">
              {upcomingTasks.list.map((task) => {
                const countdown = deadlineLabel(task.deadline);
                const overdue = new Date(task.deadline) < now;
                const rem = task.remainingDuration ?? task.estimatedDuration;

                return (
                  <div key={task._id} className="sf-subcard p-3.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">
                        {task.title}
                      </p>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border capitalize shrink-0 ${
                          PRIORITY_COLOR[task.priority] ?? PRIORITY_COLOR.medium
                        }`}
                      >
                        {task.priority}
                      </span>
                    </div>

                    {task.subject && (
                      <p className="text-xs text-teal-700 dark:text-teal-300/80 font-medium truncate">
                        {task.subject}
                      </p>
                    )}

                    <div className="flex items-center justify-between text-xs pt-0.5">
                      <span className="text-slate-500 dark:text-slate-400">
                        {formatDateTimeInZone(task.deadline, timeZone)}
                      </span>
                      <span className="text-slate-800 dark:text-slate-200 font-semibold sf-mono">
                        {formatDurationMinutes(rem)} left
                      </span>
                    </div>

                    <div>
                      {overdue ? (
                        <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">Overdue</span>
                      ) : (
                        countdown && (
                          <span className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 sf-mono">
                            {countdown}
                          </span>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>

      {/* Session Details Modal */}
      {selectedSession && <SessionDetailsModal
        now={now}
        session={selectedSession}
        timeZone={timeZone}
        onClose={closeSession}
        onComplete={async (id, actualDuration) => {
          await completeSession(id, actualDuration);
          await refetchTasks();
        }}
        onMiss={async (id) => {
          await missSession(id);
          await refetchTasks();
        }}
        onReschedule={async (id, payload) => {
          await rescheduleSession(id, payload);
        }}
      />}
    </div>
  );
}
