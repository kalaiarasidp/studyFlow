import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { getZonedParts, resolveTimeZone, zonedDateTimeToISO } from '../../utils/calendarUtils';
import { FieldError, Label } from './TaskFields';
import { inputCls, fromHM, toHM } from './taskUtils';

const EMPTY = {
  title: '', subject: '', description: '',
  deadline: '', estHours: '0', estMinutes: '30', priority: 'medium',
};

const validate = (f, newDeadline) => {
  const e = {};
  if (!f.title.trim())   e.title    = 'Title is required';
  if (!f.deadline)       e.deadline = 'Deadline is required';
  else if (newDeadline && new Date(newDeadline) <= new Date()) e.deadline = 'Deadline must be in the future';
  const mins = fromHM(f.estHours, f.estMinutes);
  if (mins < 1) e.duration = 'Duration must be at least 1 minute';
  return e;
};

// Format a Date for datetime-local input (YYYY-MM-DDTHH:mm)
const toInputDT = (d, zone) => {
  const { dayKey, hhmm } = getZonedParts(d, zone);
  return dayKey + 'T' + hhmm;
};

export default function TaskModal({ onClose, onSubmit, initialData }) {
  const isEdit = Boolean(initialData);
  const { user } = useAuth();
  const zone = resolveTimeZone(user?.preferences?.timezone);
  const [form, setForm]   = useState(() => {
    if (!initialData) return EMPTY;
    const { hours, minutes } = toHM(initialData.estimatedDuration);
    return {
      title: initialData.title ?? '',
      subject: initialData.subject ?? '',
      description: initialData.description ?? '',
      deadline: toInputDT(initialData.deadline, zone),
      estHours: String(hours),
      estMinutes: String(minutes),
      priority: initialData.priority ?? 'medium',
    };
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [apiError, setApiError] = useState('');

  const set = (key) => (e) => {
    setForm((p) => ({ ...p, [key]: e.target.value }));
    setErrors((p) => ({ ...p, [key]: undefined, duration: undefined }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const unchanged = isEdit && form.deadline === toInputDT(initialData.deadline, zone);
    const [day, time] = form.deadline.split('T');
    const deadline = !unchanged && day && time ? zonedDateTimeToISO(day, time, zone) : undefined;
    const errs = validate(form, deadline);
    if (deadline && toInputDT(deadline, zone) !== form.deadline) {
      errs.deadline = 'This time does not exist in your time zone.';
    }
    if (Object.keys(errs).length) { setErrors(errs); return; }

    setSaving(true);
    setApiError('');
    try {
      await onSubmit({
        title:             form.title.trim(),
        subject:           form.subject.trim(),
        description:       form.description.trim(),
        deadline,
        estimatedDuration: fromHM(form.estHours, form.estMinutes),
        priority:          form.priority,
      });
      onClose();
    } catch (err) {
      setApiError(err.response?.data?.message ?? 'Something went wrong');
    } finally {
      setSaving(false);
    }
  };


  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>

      <div className="sf-card w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-[0_24px_70px_rgba(15,23,42,0.3)] dark:shadow-[0_24px_70px_rgba(0,0,0,0.75)]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-white/[0.07]">
          <h2 className="text-slate-900 dark:text-white font-bold text-base">{isEdit ? 'Edit Task' : 'New Study Task'}</h2>
          <button onClick={onClose}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white transition text-xl leading-none cursor-pointer">×</button>
        </div>

        <form onSubmit={handleSubmit} className="px-6 py-5 space-y-4">
          {apiError && (
            <div className="bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm rounded-xl px-4 py-3">
              {apiError}
            </div>
          )}

          {/* Title */}
          <div>
            <Label>Title *</Label>
            <input type="text" value={form.title} onChange={set('title')}
              placeholder="e.g. Study Operating Systems" className={inputCls(errors.title)} />
            <FieldError msg={errors.title} />
          </div>

          {/* Subject */}
          <div>
            <Label>Subject</Label>
            <input type="text" value={form.subject} onChange={set('subject')}
              placeholder="e.g. OS, DBMS, Networks" className={inputCls(false)} />
          </div>

          {/* Description */}
          <div>
            <Label>Description</Label>
            <textarea value={form.description} onChange={set('description')} rows={3}
              placeholder="Optional notes…"
              className={`${inputCls(false)} resize-none`} />
          </div>

          {/* Deadline */}
          <div>
            <Label>Deadline *</Label>
            <input type="datetime-local" value={form.deadline} onChange={set('deadline')}
              className={inputCls(errors.deadline)} />
            <FieldError msg={errors.deadline} />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{zone}</p>
          </div>

          {/* Estimated duration */}
          <div>
            <Label>Estimated Duration *</Label>
            <div className="flex gap-3">
              <div className="flex-1">
                <div className="relative">
                  <input type="number" min={0} max={99} value={form.estHours}
                    onChange={set('estHours')} className={inputCls(errors.duration)} />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 text-xs pointer-events-none">
                    hrs
                  </span>
                </div>
              </div>
              <div className="flex-1">
                <div className="relative">
                  <input type="number" min={0} max={59} value={form.estMinutes}
                    onChange={set('estMinutes')} className={inputCls(errors.duration)} />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 text-xs pointer-events-none">
                    min
                  </span>
                </div>
              </div>
            </div>
            <FieldError msg={errors.duration} />
          </div>

          {/* Priority */}
          <div>
            <Label>Priority</Label>
            <div className="flex gap-2">
              {['low', 'medium', 'high'].map((p) => (
                <button key={p} type="button" onClick={() => setForm((f) => ({ ...f, priority: p }))}
                  className={`flex-1 py-2 rounded-xl text-sm font-semibold border transition capitalize cursor-pointer
                    ${form.priority === p
                      ? p === 'high'   ? 'bg-rose-50 dark:bg-rose-500/20 border-rose-300 dark:border-rose-500/50 text-rose-700 dark:text-rose-300'
                      : p === 'medium' ? 'bg-amber-50 dark:bg-amber-500/20 border-amber-300 dark:border-amber-500/50 text-amber-800 dark:text-amber-300'
                                       : 'bg-slate-100 dark:bg-slate-500/20 border-slate-300 dark:border-slate-500/50 text-slate-800 dark:text-slate-200'
                      : 'bg-transparent border-slate-200 dark:border-white/[0.1] text-slate-500 hover:border-slate-300 dark:hover:border-white/[0.2]'
                    }`}>
                  {p}
                </button>
              ))}
            </div>
          </div>

          {/* Footer */}
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary px-4 py-2">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary px-5 py-2">
              {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
