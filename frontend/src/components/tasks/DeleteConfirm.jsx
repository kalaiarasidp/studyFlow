import { useState } from 'react';

export default function DeleteConfirm({ open, task, onConfirm, onClose }) {
  const [loading, setLoading] = useState(false);

  if (!open || !task) return null;

  const handleConfirm = async () => {
    setLoading(true);
    try { await onConfirm(task._id); onClose(); }
    finally { setLoading(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sf-card w-full max-w-sm p-6 space-y-5 shadow-[0_24px_70px_rgba(0,0,0,0.75)]">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-rose-50 dark:bg-rose-500/15 flex items-center justify-center shrink-0">
            <svg className="w-5 h-5 text-rose-600 dark:text-rose-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round"
                d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
            </svg>
          </div>
          <div>
            <h3 className="text-slate-900 dark:text-white font-bold text-sm">Delete task?</h3>
            <p className="text-slate-500 dark:text-slate-400 text-xs mt-0.5">
              &quot;<span className="text-slate-800 dark:text-slate-200 font-medium">{task.title}</span>&quot; will be permanently deleted.
            </p>
          </div>
        </div>
        <div className="flex justify-end gap-3">
          <button onClick={onClose} className="btn-secondary px-4 py-2">
            Cancel
          </button>
          <button onClick={handleConfirm} disabled={loading}
            className="px-4 py-2 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white transition cursor-pointer">
            {loading ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
}
