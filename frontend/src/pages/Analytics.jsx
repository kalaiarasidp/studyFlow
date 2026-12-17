import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAnalytics } from '../hooks/useAnalytics';
import { useSocketEvent } from '../hooks/useSocket';
import { useTheme } from '../hooks/useTheme';
import { useAuth } from '../hooks/useAuth';
import { formatDayKeyHeader, formatDurationMinutes } from '../utils/calendarUtils';

const RANGES = [
  { key: '7d', label: 'Last 7 Days' },
  { key: '30d', label: 'Last 30 Days' },
  { key: 'all', label: 'All Time' },
];

const SUBJECT_COLORS = [
  '#0d9488',
  '#2563eb',
  '#059669',
  '#d97706',
  '#db2777',
  '#7c3aed',
  '#0284c7',
];

export default function Analytics() {
  const { user } = useAuth();
  const { isDark } = useTheme();
  const [range, setRange] = useState('30d');
  const { data, loading, error, refetch } = useAnalytics(range);

  useSocketEvent(
    ['connect', 'task:updated', 'task:completed', 'schedule:updated', 'session:updated'],
    () => {
      refetch({ silent: true });
    }
  );

  const weeklyHoursData = useMemo(
    () =>
      (data?.studyTime?.perDayLast7Days ?? []).map((d) => {
        const header = formatDayKeyHeader(d.date);
        return {
          ...d,
          label: `${header.shortDay} ${header.dayNum}`,
        };
      }),
    [data]
  );

  const subjectData = useMemo(() => data?.studyTime?.bySubject ?? [], [data]);

  const trendData = useMemo(
    () =>
      (data?.completionRateTrend ?? []).map((pt) => {
        const header = formatDayKeyHeader(pt.date);
        return {
          ...pt,
          label: `${header.monthShort} ${header.dayNum}`,
        };
      }),
    [data]
  );

  const tasks = data?.tasks ?? {};
  const studyTime = data?.studyTime ?? {};
  const perf = data?.schedulerPerformance ?? {};

  const isBrandNewUser =
    !loading &&
    !error &&
    data &&
    tasks.total === 0 &&
    studyTime.totalActualMinutes === 0 &&
    perf.scheduleVersions === 0 &&
    perf.missedSessions === 0;

  const hasWeeklyStudy = weeklyHoursData.some((d) => d.minutes > 0);
  const hasSubjects = subjectData.length > 0;
  const hasTrendPoints = trendData.some((pt) => pt.total > 0);

  const gridStroke = isDark ? 'rgba(255,255,255,0.06)' : '#e2e8f0';
  const tickColor = isDark ? '#94a3b8' : '#64748b';
  const tooltipStyle = {
    backgroundColor: isDark ? '#0b1020' : '#ffffff',
    borderColor: isDark ? 'rgba(255,255,255,0.1)' : '#e2e8f0',
    borderRadius: '0.75rem',
    fontSize: '12px',
    color: isDark ? '#f8fafc' : '#0f172a',
    boxShadow: '0 10px 25px rgba(15,23,42,0.12)',
  };

  return (
    <div className="space-y-6">
      {user?.email === 'demo@studyflow.app' && (
        <p className="text-sm text-teal-700 dark:text-teal-300">Demo account · Includes sample study history</p>
      )}
      {/* Header + Range Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">Study Analytics</h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-0.5">
            Track your study volume, subject balance, completion trends, and scheduler reliability.
          </p>
        </div>

        <div className="flex items-center bg-white dark:bg-[#111827] border border-slate-200 dark:border-white/[0.08] rounded-xl p-1 self-start sm:self-auto shadow-xs">
          {RANGES.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setRange(opt.key)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                range === opt.key
                  ? 'bg-gradient-to-r from-teal-600 to-cyan-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm rounded-xl px-4 py-3">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-28 sf-card animate-pulse" />
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="h-80 sf-card animate-pulse" />
            <div className="h-80 sf-card animate-pulse" />
          </div>
        </div>
      ) : isBrandNewUser ? (
        <div className="sf-card p-12 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200 dark:border-teal-500/30 flex items-center justify-center text-teal-700 dark:text-teal-300 text-lg font-bold">
            SF
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">No analytics data yet</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Add your study tasks, configure your weekly availability, and complete a few study
              sessions to unlock live charts and scheduler telemetry.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link to="/tasks" className="btn-primary px-5 py-2.5">
              Add Tasks
            </Link>
            <Link to="/availability" className="btn-secondary px-5 py-2.5">
              Set Availability
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <MetricCard
              label="Total Study Time"
              value={`${studyTime.totalActualHours ?? 0} hrs`}
              sub={`${studyTime.totalActualMinutes ?? 0} min across completed sessions`}
              accent="text-teal-700 dark:text-teal-300"
            />
            <MetricCard
              label="Task Completion Rate"
              value={`${tasks.completionRate ?? 0}%`}
              sub={`${tasks.completed ?? 0} done · ${tasks.pending ?? 0} pending · ${tasks.overdue ?? 0} overdue`}
              accent="text-emerald-700 dark:text-emerald-300"
            />
            <MetricCard
              label="Session Completion"
              value={`${perf.sessionCompletionRate ?? 0}%`}
              sub={`${perf.completedSessions ?? 0} completed vs ${perf.missedSessions ?? 0} missed`}
              accent="text-sky-700 dark:text-sky-300"
            />
            <MetricCard
              label="Schedule Versions"
              value={String(perf.scheduleVersions ?? 0)}
              sub={
                perf.latestVersion
                  ? `Latest v${perf.latestVersion} (${perf.latestGenerationTimeMs} ms)`
                  : 'No schedules generated'
              }
              accent="text-cyan-700 dark:text-cyan-300"
            />
          </div>

          {/* Weekly Hours Bar Chart + Subject Pie Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="sf-card p-6 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
                  Weekly Study Hours (Last 7 Days)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Actual hours logged per local day in {data?.timezone ?? 'UTC'}.
                </p>
              </div>

              {!hasWeeklyStudy ? (
                <ChartEmpty message="No completed sessions recorded in the last 7 days." />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={weeklyHoursData}
                      margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="weeklyBarGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#14b8a6" />
                          <stop offset="100%" stopColor="#0891b2" stopOpacity={0.85} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                      <XAxis dataKey="label" tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} unit="h" />
                      <Tooltip
                        cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.04)' }}
                        contentStyle={tooltipStyle}
                        formatter={(value, _name, item) => [
                          `${value} hrs (${item.payload.minutes} min, ${item.payload.sessions} session${
                            item.payload.sessions === 1 ? '' : 's'
                          })`,
                          'Study Time',
                        ]}
                      />
                      <Bar dataKey="hours" fill="url(#weeklyBarGrad)" radius={[7, 7, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            <section className="sf-card p-6 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
                  Study Time by Subject
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Distribution of completed minutes across subjects.
                </p>
              </div>

              {!hasSubjects ? (
                <ChartEmpty message="Complete at least one session in this range to view subject totals." />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                  <div className="h-64 w-full relative">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={subjectData}
                          dataKey="minutes"
                          nameKey="subject"
                          cx="50%"
                          cy="50%"
                          innerRadius={56}
                          outerRadius={88}
                          paddingAngle={3}
                          stroke="none"
                        >
                          {subjectData.map((entry, idx) => (
                            <Cell
                              key={entry.subject}
                              fill={SUBJECT_COLORS[idx % SUBJECT_COLORS.length]}
                            />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={tooltipStyle}
                          formatter={(value, name, item) => [
                            `${formatDurationMinutes(value)} (${item.payload.hours} hrs)`,
                            name,
                          ]}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-lg font-bold text-slate-900 dark:text-white sf-mono">
                        {studyTime.totalActualHours ?? 0}h
                      </span>
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Total
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {subjectData.map((item, idx) => (
                      <div
                        key={item.subject}
                        className="flex items-center justify-between gap-2 text-xs sf-subcard px-3 py-2.5"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{
                              backgroundColor: SUBJECT_COLORS[idx % SUBJECT_COLORS.length],
                            }}
                          />
                          <span className="text-slate-800 dark:text-slate-200 font-semibold truncate">
                            {item.subject}
                          </span>
                        </div>
                        <span className="text-slate-600 dark:text-slate-300 sf-mono shrink-0">
                          {item.hours}h ({item.sessions})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Completion-Rate Trend + Scheduler Performance Section */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <section className="lg:col-span-2 sf-card p-6 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
                  Completion-Rate Trend
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Daily session completion rate: completed ÷ (completed + missed).
                </p>
              </div>

              {!hasTrendPoints ? (
                <ChartEmpty message="No completed or missed sessions in this date range yet." />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={trendData}
                      margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="completionGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                      <XAxis dataKey="label" tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={20} />
                      <YAxis domain={[0, 100]} tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} unit="%" />
                      <Tooltip
                        contentStyle={tooltipStyle}
                        formatter={(value, _name, item) => [
                          value === null
                            ? 'No sessions'
                            : `${value}% (${item.payload.completed} completed, ${item.payload.missed} missed)`,
                          'Completion Rate',
                        ]}
                      />
                      <Area
                        type="monotone"
                        dataKey="completionRate"
                        stroke="#10b981"
                        strokeWidth={2.5}
                        fill="url(#completionGrad)"
                        connectNulls
                        dot={{ r: 3.5, fill: '#10b981', strokeWidth: 0 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            <section className="sf-card p-6 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
                  Scheduler Performance
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Reliability, pacing accuracy, and EDF latency.
                </p>
              </div>

              <div className="space-y-3">
                <PerfRow
                  label="Deadline Success Rate"
                  value={`${perf.deadlineSuccessRate ?? 0}%`}
                  pct={perf.deadlineSuccessRate ?? 0}
                  detail={`${perf.completedOnTime ?? 0} of ${perf.resolvedTasks ?? 0} resolved tasks met deadline`}
                  barColor="bg-amber-500"
                  textColor="text-amber-700 dark:text-amber-300"
                />
                <PerfRow
                  label="Schedule Adherence (±20%)"
                  value={`${perf.scheduleAdherence ?? 0}%`}
                  pct={perf.scheduleAdherence ?? 0}
                  detail={`${perf.adherentSessions ?? 0} of ${perf.completedSessions ?? 0} completed within ±20% of plan`}
                  barColor="bg-sky-500"
                  textColor="text-sky-700 dark:text-sky-300"
                />
                <PerfRow
                  label="Missed Sessions"
                  value={String(perf.missedSessions ?? 0)}
                  pct={perf.sessionCompletionRate ?? 0}
                  detail={`Session completion rate: ${perf.sessionCompletionRate ?? 0}%`}
                  barColor="bg-emerald-500"
                  textColor="text-rose-700 dark:text-rose-300"
                />
                <PerfRow
                  label="Generation Time"
                  value={`${perf.avgGenerationTimeMs ?? 0} ms`}
                  detail={`Latest: ${perf.latestGenerationTimeMs ?? 0} ms across ${perf.scheduleVersions ?? 0} version(s)`}
                  textColor="text-teal-700 dark:text-teal-300"
                />
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function MetricCard({ label, value, sub, accent = 'text-slate-900 dark:text-white' }) {
  return (
    <div className="sf-card-hover p-5">
      <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">{label}</p>
      <p className={`text-3xl font-bold mt-2 sf-mono tracking-tight ${accent}`}>{value}</p>
      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">{sub}</p>
    </div>
  );
}

function PerfRow({ label, value, detail, pct, barColor, textColor }) {
  return (
    <div className="sf-subcard px-4 py-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">{label}</span>
        <span className={`text-base font-bold sf-mono ${textColor}`}>{value}</span>
      </div>
      {pct !== undefined && (
        <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
          <div
            className={`h-full rounded-full ${barColor} transition-all duration-300`}
            style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
          />
        </div>
      )}
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{detail}</p>
    </div>
  );
}

function ChartEmpty({ message }) {
  return (
    <div className="h-64 flex items-center justify-center text-center px-6 sf-subcard border-dashed">
      <p className="text-xs text-slate-500 dark:text-slate-400">{message}</p>
    </div>
  );
}
