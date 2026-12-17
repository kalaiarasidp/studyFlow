import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../hooks/useAuth';
import { useClock } from '../hooks/useClock';
import { useTasks } from '../hooks/useTasks';
import { useSchedule } from '../hooks/useSchedule';
import { useAnalytics } from '../hooks/useAnalytics';
import { useNotifications } from '../hooks/useNotifications';
import { useSocketEvent } from '../hooks/useSocket';
import { useTheme } from '../hooks/useTheme';
import { PRIORITY_COLOR, deadlineLabel } from '../components/tasks/taskUtils';
import {
  formatDateTimeInZone,
  formatDayKeyHeader,
  formatDurationMinutes,
  formatTimeInZone,
  getZonedParts,
  resolveTimeZone,
} from '../utils/calendarUtils';

const NOTIF_DOT = {
  task_infeasible: 'bg-amber-500',
  session_missed: 'bg-rose-500',
  task_due_soon: 'bg-yellow-500',
  schedule_generated: 'bg-teal-500',
  task_completed: 'bg-emerald-500',
  session_reminder: 'bg-sky-500',
};

const SESSION_BADGE = {
  completed: 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
  missed: 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30',
  scheduled: 'bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-500/30',
};

const SESSION_BAR = {
  completed: 'bg-emerald-500',
  missed: 'bg-rose-500',
  scheduled: 'bg-teal-500',
};

export default function Dashboard() {
  const { user } = useAuth();
  const { isDark } = useTheme();
  const timeZone = resolveTimeZone(user?.preferences?.timezone);

  const { tasks, loading: tasksLoading, error: taskError, refetch: refetchTasks } = useTasks({ sort: 'deadline' });
  const {
    schedule,
    sessions,
    infeasibleTasks,
    loading: schedLoading,
    error: scheduleError,
    refetch: refetchSchedule,
  } = useSchedule();
  const {
    data: analytics,
    loading: analyticsLoading,
    error: analyticsError,
    refetch: refetchAnalytics,
  } = useAnalytics('30d');
  const {
    notifications,
    unreadCount,
    markRead,
    markAllRead,
  } = useNotifications();

  useSocketEvent(['connect', 'task:updated', 'task:completed'], () => {
    refetchTasks({ silent: true });
    refetchAnalytics({ silent: true });
  });

  useSocketEvent(['connect', 'schedule:updated', 'session:updated'], () => {
    refetchSchedule({ silent: true });
    refetchAnalytics({ silent: true });
  });

  const now = useClock();
  const todayKey = getZonedParts(now, timeZone).dayKey;

  const { activeTasks, todaySessions } = useMemo(() => {
    const active = tasks.filter((t) => t.status !== 'completed');
    const today = sessions.filter(
      (s) => getZonedParts(s.startTime, timeZone).dayKey === todayKey
    );
    return { activeTasks: active, todaySessions: today };
  }, [tasks, sessions, todayKey, timeZone]);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.isRead),
    [notifications]
  );

  const weeklyChartData = useMemo(
    () =>
      (analytics?.studyTime?.perDayLast7Days ?? []).map((d) => ({
        ...d,
        label: formatDayKeyHeader(d.date).shortDay,
      })),
    [analytics]
  );

  const loading = tasksLoading || schedLoading || analyticsLoading;
  const taskStats = analytics?.tasks ?? {};
  const studyTime = analytics?.studyTime ?? {};
  const perf = analytics?.schedulerPerformance ?? {};
  const hasWeeklyStudy = weeklyChartData.some((d) => d.minutes > 0);
  const next = sessions.find((s) => s.status === 'scheduled' && new Date(s.endTime) > now);
  const needsHours = !user?.availability?.length;
  const doneToday = todaySessions.filter((s) => s.status === 'completed').length;
  const problem = taskError || scheduleError || analyticsError;
  const nextStep = needsHours ? '/availability' : activeTasks.length ? '/calendar' : '/tasks';

  return (
    <div className="space-y-6">
      {user?.email === 'demo@studyflow.app' && (
        <p className="text-sm text-teal-700 dark:text-teal-300">Demo account · Includes sample study history</p>
      )}
      {problem && (
        <div role="alert" className="sf-card flex items-center justify-between gap-3 p-4 text-sm">
          {problem}
          <button className="btn-secondary" onClick={() => { refetchTasks(); refetchSchedule(); refetchAnalytics(); }}>Retry</button>
        </div>
      )}
      <section className="study-cover rounded-3xl p-6 text-white sm:p-8 grid gap-7 xl:grid-cols-[1.5fr_1fr] items-center">
        <div className="min-w-0">
          <p className="text-xs uppercase font-bold tracking-widest text-teal-200">
            {formatDayKeyHeader(todayKey).fullLabel} · {timeZone}
          </p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight break-words">
            {user?.name?.split(' ')[0]}&rsquo;s study plan
          </h2>
          <p className="mt-2 text-sm text-teal-50/90">
            {loading ? 'Loading your plan…' : needsHours ? 'Start by choosing when you can study each week.'
              : !activeTasks.length ? 'Add a task with a deadline to schedule your next session.'
              : todaySessions.length ? `${doneToday} of ${todaySessions.length} sessions completed today`
              : 'No sessions planned for today.'}
          </p>
          <div className="flex flex-wrap gap-3 mt-6">
            <Link to={nextStep} className="rounded-xl bg-teal-100 px-4 py-2.5 text-sm font-bold text-teal-950 hover:bg-white">
              {needsHours ? 'Set study hours' : activeTasks.length ? 'Open calendar' : 'Add a task'} →
            </Link>
            <Link to={nextStep === '/tasks' ? '/availability' : '/tasks'} className="rounded-xl border border-white/30 px-4 py-2.5 text-sm font-semibold hover:bg-white/10">
              {nextStep === '/tasks' ? 'Edit study hours' : 'Manage tasks'}
            </Link>
          </div>
        </div>
        <div className="rounded-2xl border border-white/20 bg-white/10 p-5 min-w-0">
          <p className="text-xs font-bold uppercase tracking-widest text-teal-200">
            {next && new Date(next.startTime) <= now ? 'In session' : 'Up next'}
          </p>
          <p className="mt-2 font-bold break-words text-lg">{schedLoading ? '…' : next?.taskId?.title ?? 'No upcoming sessions'}</p>
          <p className="mt-1 text-sm text-teal-50/90">
            {next ? formatDateTimeInZone(next.startTime, timeZone) + ' · ' + formatDurationMinutes(next.plannedDuration)
              : 'Your next study block will appear here.'}
          </p>
          {schedule && <Link to="/analytics" className="mt-4 block border-t border-white/20 pt-3 text-xs text-teal-100 hover:underline">
            Plan v{schedule.version} · Generated in {schedule.generationTimeMs} ms · Analytics →
          </Link>}
        </div>
      </section>

      {/* Infeasible warning strip */}
      {infeasibleTasks.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/35 rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-sm text-amber-900 dark:text-amber-200">
            <span className="w-6 h-6 rounded-full bg-amber-200/80 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-xs font-bold flex items-center justify-center shrink-0">
              !
            </span>
            <span>
              <strong className="font-semibold">{infeasibleTasks.length}</strong> task
              {infeasibleTasks.length === 1 ? '' : 's'} cannot fit before{' '}
              {infeasibleTasks.length === 1 ? 'its' : 'their'} deadline with your current availability.
            </span>
          </div>
          <Link to="/calendar" className="text-xs font-semibold text-amber-800 dark:text-amber-300 hover:underline underline-offset-4">
            Resolve on Calendar →
          </Link>
        </div>
      )}

      {/* 4 Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Completion Rate"
          value={loading ? '—' : `${taskStats.completionRate ?? 0}%`}
          sub={`${taskStats.completed ?? 0} of ${taskStats.total ?? 0} tasks done`}
          accent="teal"
        />
        <StatCard
          label="Study Hours (30d)"
          value={loading ? '—' : `${studyTime.totalActualHours ?? 0}h`}
          sub={`${studyTime.totalActualMinutes ?? 0} min logged`}
          accent="emerald"
        />
        <StatCard
          label="Schedule Adherence"
          value={loading ? '—' : `${perf.scheduleAdherence ?? 0}%`}
          sub={`${perf.adherentSessions ?? 0} of ${perf.completedSessions ?? 0} within ±20%`}
          accent="sky"
        />
        <StatCard
          label="Deadline Success"
          value={loading ? '—' : `${perf.deadlineSuccessRate ?? 0}%`}
          sub={`${perf.completedOnTime ?? 0} of ${perf.resolvedTasks ?? 0} on time`}
          accent="amber"
        />
      </div>

      {/* Today's Sessions + 7-Day Activity Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 sf-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
                Today&apos;s Study Sessions
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Click Calendar to complete, miss, or reschedule blocks
              </p>
            </div>
            <Link to="/calendar" className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline">
              Open Calendar →
            </Link>
          </div>

          {schedLoading ? (
            <div className="space-y-2.5">
              {[...Array(3)].map((_, i) => (
                <div key={i} className="h-16 bg-slate-100 dark:bg-white/[0.04] rounded-xl animate-pulse" />
              ))}
            </div>
          ) : todaySessions.length === 0 ? (
            <div className="py-10 text-center sf-subcard space-y-2">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                No study sessions scheduled for today.
              </p>
              <Link
                to="/calendar"
                className="inline-block text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline"
              >
                Generate or adjust your schedule →
              </Link>
            </div>
          ) : (
            <div className="space-y-2.5">
              {todaySessions.map((session) => {
                const task =
                  typeof session.taskId === 'object' && session.taskId !== null
                    ? session.taskId
                    : null;
                const duration = session.actualDuration ?? session.plannedDuration ?? 0;
                const st = session.status ?? 'scheduled';

                return (
                  <div
                    key={session._id}
                    className="sf-subcard px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-100/70 dark:hover:bg-white/[0.05] transition"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <span className={`w-1 h-9 rounded-full shrink-0 ${SESSION_BAR[st] ?? SESSION_BAR.scheduled}`} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {task?.title ?? 'Study Session'}
                          </p>
                          {task?.subject && (
                            <span className="text-[11px] px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 font-medium shrink-0">
                              {task.subject}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 sf-mono">
                          {formatTimeInZone(session.startTime, timeZone)} –{' '}
                          {formatTimeInZone(session.endTime, timeZone)} ·{' '}
                          {formatDurationMinutes(duration)}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border capitalize shrink-0 ${
                        SESSION_BADGE[st] ?? SESSION_BADGE.scheduled
                      }`}
                    >
                      {st}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Last 7 Days Study Hours Mini Chart */}
        <section className="sf-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">Last 7 Days</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Actual logged hours</p>
            </div>
            <Link to="/analytics" className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline">
              Analytics →
            </Link>
          </div>

          {analyticsLoading ? (
            <div className="h-52 bg-slate-100 dark:bg-white/[0.04] rounded-xl animate-pulse" />
          ) : !hasWeeklyStudy ? (
            <div className="h-52 sf-subcard flex flex-col items-center justify-center text-center px-5">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">No study hours this week yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Complete a session on Calendar to populate your 7-day bar chart.
              </p>
            </div>
          ) : (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weeklyChartData} margin={{ top: 8, right: 6, left: -22, bottom: 0 }}>
                  <defs>
                    <linearGradient id="dashBarGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#14b8a6" />
                      <stop offset="100%" stopColor="#0891b2" stopOpacity={0.85} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={isDark ? 'rgba(255,255,255,0.06)' : '#e2e8f0'}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: isDark ? '#94a3b8' : '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: isDark ? '#94a3b8' : '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    unit="h"
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.04)' }}
                    contentStyle={{
                      backgroundColor: isDark ? '#0b1020' : '#ffffff',
                      borderColor: isDark ? 'rgba(255,255,255,0.1)' : '#e2e8f0',
                      borderRadius: '0.75rem',
                      fontSize: '12px',
                      color: isDark ? '#f8fafc' : '#0f172a',
                      boxShadow: '0 10px 25px rgba(15,23,42,0.12)',
                    }}
                    formatter={(val) => [`${val} hrs`, 'Studied']}
                  />
                  <Bar dataKey="hours" fill="url(#dashBarGrad)" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Upcoming Deadlines + Unread Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="sf-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
              Upcoming Deadlines
            </h3>
            <Link to="/tasks" className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline">
              All Tasks →
            </Link>
          </div>

          {tasksLoading ? (
            <div className="space-y-2.5">
              {[...Array(3)].map((_, i) => (
                <div key={i} className="h-14 bg-slate-100 dark:bg-white/[0.04] rounded-xl animate-pulse" />
              ))}
            </div>
          ) : activeTasks.length === 0 ? (
            <div className="py-10 text-center sf-subcard space-y-2">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">No pending deadlines</p>
              <Link
                to="/tasks"
                className="inline-block text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline"
              >
                + Add your first task →
              </Link>
            </div>
          ) : (
            <div className="space-y-2.5">
              {activeTasks.slice(0, 5).map((task) => {
                const countdown = deadlineLabel(task.deadline);
                const overdue = new Date(task.deadline) < now;
                return (
                  <div
                    key={task._id}
                    className="sf-subcard px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-100/70 dark:hover:bg-white/[0.05] transition"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{task.title}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Due {formatDateTimeInZone(task.deadline, timeZone)} ·{' '}
                        <span className="sf-mono text-slate-700 dark:text-slate-300 font-medium">
                          {formatDurationMinutes(task.remainingDuration ?? task.estimatedDuration)} left
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border capitalize ${
                          PRIORITY_COLOR[task.priority] ?? PRIORITY_COLOR.medium
                        }`}
                      >
                        {task.priority}
                      </span>
                      {overdue ? (
                        <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">Overdue</span>
                      ) : (
                        countdown && (
                          <span className="text-xs font-semibold text-teal-600 dark:text-teal-400 sf-mono">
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
        </section>

        {/* Unread Notifications */}
        <section className="sf-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
                Unread Notifications
              </h3>
              {unreadCount > 0 && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 sf-mono">
                  {unreadCount}
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline transition cursor-pointer"
              >
                Mark all read
              </button>
            )}
          </div>

          {unreadNotifications.length === 0 ? (
            <div className="py-10 text-center sf-subcard">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">You&apos;re all caught up</p>
              <p className="text-xs text-slate-500 mt-1">
                Deadline alerts, missed sessions, and schedule updates appear here live.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {unreadNotifications.slice(0, 5).map((n) => (
                <div
                  key={n._id}
                  className="sf-subcard px-4 py-3 flex items-start justify-between gap-3 hover:bg-slate-100/70 dark:hover:bg-white/[0.05] transition"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                        NOTIF_DOT[n.type] ?? 'bg-slate-400'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="text-xs text-slate-800 dark:text-slate-100 font-medium leading-relaxed">
                        {n.message}
                      </p>
                      <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                        {formatDateTimeInZone(n.createdAt, timeZone)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => markRead(n._id)}
                    className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline shrink-0 cursor-pointer"
                  >
                    Mark read
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function StatCard({ label, value, sub, accent = 'teal' }) {
  const styles = {
    teal: { bar: 'from-teal-500 to-cyan-500', text: 'text-teal-700 dark:text-teal-300' },
    emerald: { bar: 'from-emerald-500 to-green-500', text: 'text-emerald-700 dark:text-emerald-300' },
    sky: { bar: 'from-sky-500 to-blue-500', text: 'text-sky-700 dark:text-sky-300' },
    amber: { bar: 'from-amber-500 to-orange-500', text: 'text-amber-700 dark:text-amber-300' },
  }[accent];

  return (
    <div className="sf-card-hover p-5 relative overflow-hidden">
      <div className={`absolute top-0 left-0 right-0 h-[3px] bg-gradient-to-r ${styles.bar}`} />
      <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">{label}</p>
      <p className={`text-3xl font-bold mt-2 sf-mono tracking-tight ${styles.text}`}>{value}</p>
      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">{sub}</p>
    </div>
  );
}
