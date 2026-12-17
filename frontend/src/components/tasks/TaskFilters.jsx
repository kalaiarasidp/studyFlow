import { useState } from 'react';
import { inputCls } from './taskUtils';

const STATUSES = ['', 'pending', 'in_progress', 'completed'];
const SORTS    = [
  { value: 'deadline',  label: 'Deadline (Earliest)' },
  { value: '-deadline', label: 'Deadline (Latest)' },
  { value: 'priority',  label: 'Priority (High → Low)' },
  { value: '-priority', label: 'Priority (Low → High)' },
];

export default function TaskFilters({ onFilter }) {
  const [f, setF] = useState({
    status: '', subject: '', deadlineFrom: '', deadlineTo: '', sort: 'deadline',
  });

  const set = (key) => (e) => {
    const next = { ...f, [key]: e.target.value };
    setF(next);
    const clean = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== ''));
    onFilter(clean);
  };

  const reset = () => {
    const empty = { status: '', subject: '', deadlineFrom: '', deadlineTo: '', sort: 'deadline' };
    setF(empty);
    onFilter({ sort: 'deadline' });
  };

  return (
    <div className="sf-card p-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <select value={f.status} onChange={set('status')} className={inputCls(false)}>
          <option value="">All statuses</option>
          {STATUSES.filter(Boolean).map((s) => (
            <option key={s} value={s}>{s.replace('_', ' ')}</option>
          ))}
        </select>

        <input
          type="text"
          placeholder="Search subject…"
          value={f.subject}
          onChange={set('subject')}
          className={inputCls(false)}
        />

        <input
          type="date"
          value={f.deadlineFrom}
          onChange={set('deadlineFrom')}
          aria-label="Deadline from"
          className={inputCls(false)}
        />

        <input
          type="date"
          value={f.deadlineTo}
          onChange={set('deadlineTo')}
          aria-label="Deadline to"
          className={inputCls(false)}
        />

        <div className="flex gap-2">
          <select value={f.sort} onChange={set('sort')} className={`${inputCls(false)} flex-1`}>
            {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <button
            type="button"
            onClick={reset}
            title="Reset filters"
            className="btn-secondary px-3"
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
}
