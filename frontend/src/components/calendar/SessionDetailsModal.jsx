import { useEffect, useState } from 'react';
import { PRIORITY_COLOR, STATUS_COLOR, STATUS_LABEL, deadlineLabel } from '../tasks/taskUtils';
import {
  formatDateTimeInZone,
  formatDurationMinutes,
  formatTimeInZone,
  getZonedParts,
  zonedDateTimeToISO,
} from '../../utils/calendarUtils';

const SESSION_BADGE = {
  scheduled: 'bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-500/30',
  completed: 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
  missed: 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30',
  cancelled: 'bg-slate-100 dark:bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-500/30',
};

const SESSION_LABEL = {
  scheduled: 'Scheduled',
  completed: 'Completed',
  missed: 'Missed',
  cancelled: 'Cancelled',
};

export default function SessionDetailsModal({
  session,
  now,
  timeZone,
  onClose,
  onComplete,
  onMiss,
  onReschedule,
}) {
  const [actualDuration, setActualDuration] = useState(() => String(session.plannedDuration ?? session.durationMinutes ?? 0));
  const [showReschedule, setShowReschedule] = useState(false);
  const [reschedDate, setReschedDate] = useState(() => getZonedParts(session.startTime, timeZone).dayKey);
  const [reschedStart, setReschedStart] = useState(() => getZonedParts(session.startTime, timeZone).hhmm);
  const [submitting, setSubmitting] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionErrors, setActionErrors] = useState([]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const task = typeof session.taskId === 'object' && session.taskId !== null ? session.taskId : null;
  const title = task?.title ?? 'Study Session';
  const subject = task?.subject;
  const priority = task?.priority ?? 'medium';
  const status = session.status ?? 'scheduled';
  const duration = session.actualDuration ?? session.plannedDuration ?? session.durationMinutes ?? 0;
  const countdown = task?.deadline ? deadlineLabel(task.deadline) : null;
  const isOverdue = task?.deadline && task?.status !== 'completed' && new Date(task.deadline) < now;
  const isScheduled = status === 'scheduled';
  const busy = Boolean(submitting);

  const clearErrors = () => {
    setActionError('');
    setActionErrors([]);
  };

  const handleApiFailure = (err, fallback) => {
    const msg = err.response?.data?.message ?? fallback;
    const list = err.response?.data?.errors;
    setActionError(msg);
    if (Array.isArray(list)) {
      setActionErrors(
        list
          .map((item) => (typeof item === 'string' ? item : item?.msg))
          .filter((item) => item && item !== msg)
      );
    }
  };

  const handleComplete = async (e) => {
    e.preventDefault();
    clearErrors();
    const parsed = actualDuration === '' ? undefined : Number(actualDuration);
    if (parsed !== undefined && (!Number.isInteger(parsed) || parsed < 0)) {
      setActionError('Actual duration must be a non-negative whole number of minutes.');
      return;
    }

    setSubmitting('complete');
    try {
      await onComplete(session._id, parsed);
      onClose();
    } catch (err) {
      handleApiFailure(err, 'Failed to mark session completed');
    } finally {
      setSubmitting('');
    }
  };

  const handleMiss = async () => {
    clearErrors();
    setSubmitting('miss');
    try {
      await onMiss(session._id);
      onClose();
    } catch (err) {
      handleApiFailure(err, 'Failed to mark session missed');
    } finally {
      setSubmitting('');
    }
  };

  const handleReschedule = async (e) => {
    e.preventDefault();
    clearErrors();

    if (!reschedDate || !reschedStart) {
      setActionError('Select a date and start time.');
      return;
    }

    const startTimeISO = zonedDateTimeToISO(reschedDate, reschedStart, timeZone);
    const resolvedStart = getZonedParts(startTimeISO, timeZone);
    if (resolvedStart.dayKey !== reschedDate || resolvedStart.hhmm !== reschedStart) {
      setActionError('This start time does not exist in your time zone.');
      return;
    }

    if (new Date(startTimeISO) <= new Date()) {
      setActionError('Choose a start time in the future.');
      return;
    }
    setSubmitting('reschedule');
    try {
      await onReschedule(session._id, { startTime: startTimeISO });
      onClose();
    } catch (err) {
      handleApiFailure(err, 'Failed to reschedule session');
    } finally {
      setSubmitting('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 dark:bg-black/75 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="sf-card w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-[0_24px_70px_rgba(15,23,42,0.3)] dark:shadow-[0_24px_70px_rgba(0,0,0,0.75)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-white/[0.07]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span
                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                  SESSION_BADGE[status] ?? SESSION_BADGE.scheduled
                }`}
              >
                {SESSION_LABEL[status] ?? status}
              </span>
              {subject && (
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/[0.08]">
                  {subject}
                </span>
              )}
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white truncate">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close session details"
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white transition text-xl leading-none shrink-0 disabled:opacity-50 cursor-pointer"
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4 text-sm">
          {actionError && (
            <div className="bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs rounded-xl px-4 py-3 space-y-1">
              <p className="font-semibold text-sm">{actionError}</p>
              {actionErrors.length > 0 && (
                <ul className="list-disc list-inside space-y-0.5">
                  {actionErrors.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <InfoBox
              label="Time Window"
              value={`${formatTimeInZone(session.startTime, timeZone)} – ${formatTimeInZone(
                session.endTime,
                timeZone
              )}`}
            />
            <InfoBox label="Duration" value={formatDurationMinutes(duration)} />
            <InfoBox
              label="Date"
              value={new Intl.DateTimeFormat('en-US', {
                timeZone,
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              }).format(new Date(session.startTime))}
            />
            <InfoBox label="Timezone" value={timeZone} />
          </div>

          {task && (
            <div className="sf-subcard p-4 space-y-2.5">
              <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Linked Task
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`text-xs font-semibold px-2 py-0.5 rounded-full border capitalize ${
                    PRIORITY_COLOR[priority] ?? PRIORITY_COLOR.medium
                  }`}
                >
                  {priority} priority
                </span>
                {task.status && (
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${
                      STATUS_COLOR[task.status] ?? STATUS_COLOR.pending
                    }`}
                  >
                    {STATUS_LABEL[task.status] ?? task.status}
                  </span>
                )}
              </div>

              {task.deadline && (
                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="text-slate-500 dark:text-slate-400">
                    Deadline:{' '}
                    <span className="text-slate-900 dark:text-slate-200 font-medium">
                      {formatDateTimeInZone(task.deadline, timeZone)}
                    </span>
                  </span>
                  {isOverdue ? (
                    <span className="text-rose-600 dark:text-rose-400 font-semibold">Overdue</span>
                  ) : (
                    countdown && (
                      <span className="text-teal-600 dark:text-teal-400 font-semibold sf-mono">
                        {countdown}
                      </span>
                    )
                  )}
                </div>
              )}

              {task.estimatedDuration != null && (
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Remaining / Estimated</span>
                  <span className="text-slate-900 dark:text-slate-200 font-semibold sf-mono">
                    {formatDurationMinutes(task.remainingDuration ?? 0)} /{' '}
                    {formatDurationMinutes(task.estimatedDuration)}
                  </span>
                </div>
              )}
            </div>
          )}

          {isScheduled && (
            <div className="border-t border-slate-200 dark:border-white/[0.07] pt-4 space-y-4">
              <form onSubmit={handleComplete} className="space-y-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Complete Session
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex-1 min-w-[140px]">
                    <input
                      type="number"
                      min={0}
                      value={actualDuration}
                      onChange={(e) => {
                        clearErrors();
                        setActualDuration(e.target.value);
                      }}
                      disabled={busy}
                      aria-label="Actual duration in minutes"
                      placeholder={`Planned (${session.plannedDuration} min)`}
                      className="sf-input sf-mono"
                    />
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400">min</span>
                  <button
                    type="submit"
                    disabled={busy}
                    className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs px-4 py-2.5 rounded-xl transition cursor-pointer"
                  >
                    {submitting === 'complete' ? 'Saving…' : 'Complete'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Planned: {session.plannedDuration} min. If you studied less, the remaining time is automatically rescheduled.
                </p>
              </form>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleMiss}
                  disabled={busy}
                  className="bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 border border-rose-200 dark:border-rose-500/35 disabled:opacity-50 text-rose-700 dark:text-rose-300 font-semibold text-xs px-4 py-2 rounded-xl transition cursor-pointer"
                >
                  {submitting === 'miss' ? 'Marking Missed…' : 'Missed'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearErrors();
                    setShowReschedule((prev) => !prev);
                  }}
                  disabled={busy}
                  className="bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 border border-teal-200 dark:border-teal-500/35 disabled:opacity-50 text-teal-700 dark:text-teal-300 font-semibold text-xs px-4 py-2 rounded-xl transition cursor-pointer"
                >
                  {showReschedule ? 'Hide Reschedule' : 'Reschedule'}
                </button>
              </div>

              {showReschedule && (
                <form onSubmit={handleReschedule} className="sf-subcard p-4 space-y-3">
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    Move Session ({timeZone})
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Session length stays at {formatDurationMinutes(session.plannedDuration)}.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">Date</label>
                      <input
                        type="date"
                        value={reschedDate}
                        onChange={(e) => {
                          clearErrors();
                          setReschedDate(e.target.value);
                        }}
                        disabled={busy}
                        className="sf-input text-xs py-1.5 px-2.5 sf-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">Start</label>
                      <input
                        type="time"
                        value={reschedStart}
                        onChange={(e) => {
                          clearErrors();
                          setReschedStart(e.target.value);
                        }}
                        disabled={busy}
                        className="sf-input text-xs py-1.5 px-2.5 sf-mono"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button type="submit" disabled={busy} className="btn-primary text-xs px-4 py-2">
                      {submitting === 'reschedule' ? 'Validating…' : 'Confirm New Time'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-white/[0.07] flex justify-end">
          <button type="button" onClick={onClose} disabled={busy} className="btn-secondary px-4 py-2">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function InfoBox({ label, value }) {
  return (
    <div className="sf-subcard px-3.5 py-2.5">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">{label}</p>
      <p className="text-slate-900 dark:text-slate-100 font-semibold mt-0.5 truncate sf-mono text-xs sm:text-sm">
        {value}
      </p>
    </div>
  );
}
