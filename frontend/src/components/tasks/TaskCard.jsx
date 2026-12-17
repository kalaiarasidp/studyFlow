import {
  PRIORITY_COLOR, STATUS_COLOR, STATUS_LABEL, toHM, deadlineLabel,
} from './taskUtils';
import { useAuth } from '../../hooks/useAuth';

const PRIORITY_STRIPE = {
  high: 'from-rose-500 to-pink-500',
  medium: 'from-amber-400 to-orange-500',
  low: 'from-slate-400 to-slate-500',
};

export default function TaskCard({ task, now, onEdit, onDelete }) {
  const estimated  = task.estimatedDuration;
  const remaining  = task.remainingDuration;
  const completed  = Math.max(0, estimated - remaining);
  const pct        = estimated > 0 ? Math.round((completed / estimated) * 100) : 0;
  const { user } = useAuth();
  const countdown = task.status === 'completed' ? null : deadlineLabel(task.deadline);
  const isOverdue = task.status !== 'completed' && new Date(task.deadline) < now;

  const { hours: eh, minutes: em } = toHM(estimated);
  const { hours: ch, minutes: cm } = toHM(completed);

  return (
    <div className="sf-card-hover p-5 flex flex-col gap-4 relative overflow-hidden">
      <div
        className={`absolute top-0 left-0 right-0 h-[3px] bg-gradient-to-r ${
          PRIORITY_STRIPE[task.priority] ?? PRIORITY_STRIPE.medium
        }`}
      />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-slate-900 dark:text-white font-bold text-base truncate">{task.title}</h3>
          {task.subject ? (
            <p className="text-teal-700 dark:text-teal-300 text-xs font-semibold mt-0.5 truncate">{task.subject}</p>
          ) : (
            <p className="text-slate-400 dark:text-slate-500 text-xs mt-0.5">General</p>
          )}
        </div>

        <div className="flex gap-1 shrink-0">
          <button
            onClick={() => onEdit(task)}
            aria-label="Edit task"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.07] transition cursor-pointer"
          >
            <PencilIcon />
          </button>
          <button
            onClick={() => onDelete(task)}
            aria-label="Delete task"
            className="p-2 rounded-xl text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition cursor-pointer"
          >
            <TrashIcon />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Badge cls={STATUS_COLOR[task.status]}>{STATUS_LABEL[task.status]}</Badge>
        <Badge cls={PRIORITY_COLOR[task.priority]}>{task.priority}</Badge>
        {isOverdue && (
          <Badge cls="bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/40 font-semibold">
            Overdue
          </Badge>
        )}
        {!isOverdue && countdown && (
          <Badge cls="bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-500/30 sf-mono">
            {countdown}
          </Badge>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400 sf-mono">
          <span>
            {ch}h {cm}m done
          </span>
          <span>
            {eh}h {em}m total ({pct}%)
          </span>
        </div>
        <div className="h-2 bg-slate-200 dark:bg-white/[0.08] rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              task.status === 'completed'
                ? 'bg-gradient-to-r from-emerald-500 to-green-400'
                : 'bg-gradient-to-r from-teal-500 to-cyan-500'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <div className="pt-2 border-t border-slate-100 dark:border-white/[0.06] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>Deadline</span>
        <span className="text-slate-800 dark:text-slate-200 font-medium sf-mono">
          {new Date(task.deadline).toLocaleDateString('en-IN', {
            timeZone: user?.preferences?.timezone,
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </span>
      </div>
    </div>
  );
}

function Badge({ cls, children }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border capitalize ${cls}`}>
      {children}
    </span>
  );
}

function PencilIcon() {
  return (
    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round"
        d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round"
        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
    </svg>
  );
}
