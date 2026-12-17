import { useState } from 'react';
import { useTasks } from '../hooks/useTasks';
import { useClock } from '../hooks/useClock';
import { useSocketEvent } from '../hooks/useSocket';
import TaskFilters from '../components/tasks/TaskFilters';
import TaskCard from '../components/tasks/TaskCard';
import TaskModal from '../components/tasks/TaskModal';
import DeleteConfirm from '../components/tasks/DeleteConfirm';

export default function Tasks() {
  const now = useClock();
  const [filters, setFilters]       = useState({ sort: 'deadline' });
  const { tasks, loading, error, refetch, createTask, updateTask, deleteTask } = useTasks(filters);

  useSocketEvent(['connect', 'task:updated', 'task:completed'], () => {
    refetch({ silent: true });
  });

  // Modal state
  const [modalOpen, setModalOpen]   = useState(false);
  const [editTarget, setEditTarget] = useState(null); // null = create mode

  // Delete confirm state
  const [deleteTarget, setDeleteTarget] = useState(null);

  const openCreate = () => { setEditTarget(null); setModalOpen(true); };
  const openEdit   = (task) => { setEditTarget(task); setModalOpen(true); };
  const closeModal = () => setModalOpen(false);

  const handleSubmit = (payload) =>
    editTarget ? updateTask(editTarget._id, payload) : createTask(payload);

  return (
    <div className="space-y-6">
      {/* ── Page header ──────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">Study Tasks</h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-0.5">
            {loading ? 'Loading…' : `${tasks.length} task${tasks.length !== 1 ? 's' : ''} · Changes automatically regenerate your schedule`}
          </p>
        </div>
        <button onClick={openCreate} className="btn-primary px-5 py-2.5 shrink-0 self-start sm:self-auto">
          <span className="text-base leading-none">+</span> Add Task
        </button>
      </div>

      {/* ── Filters ──────────────────────────────────────────────────────── */}
      <TaskFilters onFilter={setFilters} />

      {/* ── States ───────────────────────────────────────────────────────── */}
      {error && (
        <div className="bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm rounded-xl px-4 py-3">
          {error}
        </div>
      )}

      {loading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {[...Array(6)].map((_, i) => <SkeletonCard key={i} />)}
        </div>
      )}

      {!loading && !error && tasks.length === 0 && (
        <div className="sf-card flex flex-col items-center justify-center py-20 text-center px-6">
          <div className="w-16 h-16 rounded-2xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200 dark:border-teal-500/30 flex items-center justify-center mb-4">
            <svg className="w-8 h-8 text-teal-600 dark:text-teal-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round"
                d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
            </svg>
          </div>
          <p className="text-slate-900 dark:text-white font-bold text-base">No tasks found</p>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">Add a task or change your filters to see more results.</p>
          <button onClick={openCreate} className="mt-5 btn-primary px-5 py-2.5">
            + Add Task
          </button>
        </div>
      )}

      {!loading && !error && tasks.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {tasks.map((task) => (
            <TaskCard
              key={task._id}
              now={now}
              task={task}
              onEdit={openEdit}
              onDelete={setDeleteTarget}
            />
          ))}
        </div>
      )}

      {/* ── Modals ───────────────────────────────────────────────────────── */}
      {modalOpen && <TaskModal
        onClose={closeModal}
        onSubmit={handleSubmit}
        initialData={editTarget}
      />}

      <DeleteConfirm
        open={Boolean(deleteTarget)}
        task={deleteTarget}
        onConfirm={deleteTask}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}

function SkeletonCard() {
  return (
    <div className="sf-card p-5 space-y-4 animate-pulse">
      <div className="h-4 bg-slate-200 dark:bg-white/[0.06] rounded w-3/4" />
      <div className="h-3 bg-slate-200 dark:bg-white/[0.06] rounded w-1/2" />
      <div className="flex gap-2">
        <div className="h-5 bg-slate-200 dark:bg-white/[0.06] rounded-md w-16" />
        <div className="h-5 bg-slate-200 dark:bg-white/[0.06] rounded-md w-12" />
      </div>
      <div className="h-1.5 bg-slate-200 dark:bg-white/[0.06] rounded-full" />
      <div className="h-3 bg-slate-200 dark:bg-white/[0.06] rounded w-2/3" />
    </div>
  );
}
