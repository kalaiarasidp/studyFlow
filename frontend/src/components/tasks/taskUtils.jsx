export const inputCls = (err) =>
  `w-full bg-white dark:bg-[#0b111e] border rounded-xl px-3.5 py-2.5 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500
   text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/30 transition
   ${err ? 'border-rose-500' : 'border-slate-300 dark:border-white/[0.12] focus:border-teal-600 dark:focus:border-teal-400'}`;

export const PRIORITY_COLOR = {
  high:   'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30',
  medium: 'bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
  low:    'bg-slate-100 dark:bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-500/30',
};

export const STATUS_COLOR = {
  pending:     'bg-slate-100 dark:bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-500/30',
  in_progress: 'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/30',
  completed:   'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
};

export const STATUS_LABEL = {
  pending: 'Pending',
  in_progress: 'In Progress',
  completed: 'Completed',
};

export const toHM = (total) => ({ hours: Math.floor(total / 60), minutes: total % 60 });
export const fromHM = (h, m) => Number(h) * 60 + Number(m);

export function deadlineLabel(deadline) {
  const diff = new Date(deadline) - Date.now();
  if (diff < 0) return null;
  const days  = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  if (days > 0)  return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h left`;
  return 'Due soon';
}
