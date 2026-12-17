import { useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import api from '../services/api';
import { Field } from '../components/FormFields';
import { inputCls } from '../components/tasks/taskUtils';

const TIMEZONES = ['Asia/Kolkata', 'UTC', 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Asia/Tokyo'];

export default function Profile() {
  const { user, updateUser } = useAuth();

  const [form, setForm] = useState({
    name:  user?.name  ?? '',
    email: user?.email ?? '',
    preferences: {
      maxDailyStudyMinutes:    user?.preferences?.maxDailyStudyMinutes    ?? 240,
      preferredSessionMinutes: user?.preferences?.preferredSessionMinutes ?? 50,
      minSessionMinutes:       user?.preferences?.minSessionMinutes       ?? 20,
      breakMinutes:            user?.preferences?.breakMinutes            ?? 10,
      timezone:                user?.preferences?.timezone                ?? 'Asia/Kolkata',
    },
  });

  const [errors, setErrors]     = useState({});
  const [apiError, setApiError] = useState('');
  const [success, setSuccess]   = useState(false);
  const [loading, setLoading]   = useState(false);

  const validate = () => {
    const e = {};
    if (!form.name.trim()) e.name = 'Name is required';
    if (!form.email)       e.email = 'Email is required';
    else if (!/\S+@\S+\.\S+/.test(form.email)) e.email = 'Enter a valid email';
    const p = form.preferences;
    if (p.maxDailyStudyMinutes < 30)    e.maxDaily  = 'Must be at least 30 min';
    if (p.preferredSessionMinutes < 10) e.preferred = 'Must be at least 10 min';
    if (p.minSessionMinutes < 5)        e.minSession = 'Must be at least 5 min';
    else if (p.minSessionMinutes > Math.min(p.preferredSessionMinutes, p.maxDailyStudyMinutes)) {
      e.minSession = 'Cannot exceed the preferred length or daily limit';
    }
    if (p.breakMinutes < 0)             e.break     = 'Cannot be negative';
    return e;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const e2 = validate();
    if (Object.keys(e2).length) { setErrors(e2); return; }

    setLoading(true);
    setApiError('');
    setSuccess(false);
    try {
      const { data } = await api.put('/users/profile', form);
      updateUser(data.user);
      setSuccess(true);
    } catch (err) {
      setApiError(err.response?.data?.message ?? 'Update failed');
    } finally {
      setLoading(false);
    }
  };

  const setField = (field) => (e) => {
    setForm((p) => ({ ...p, [field]: e.target.value }));
    setErrors((p) => ({ ...p, [field]: '' }));
    setSuccess(false);
  };

  const setPref = (key) => (e) => {
    const val = e.target.type === 'number' ? Number(e.target.value) : e.target.value;
    setForm((p) => ({ ...p, preferences: { ...p.preferences, [key]: val } }));
    setErrors((p) => ({ ...p, [key]: '' }));
    setSuccess(false);
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="sf-card p-6 flex items-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-teal-500 to-cyan-600 flex items-center justify-center text-white text-xl font-bold shadow-[0_6px_20px_rgba(13,148,136,0.4)] shrink-0">
          {user?.name?.[0]?.toUpperCase() ?? '?'}
        </div>
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight truncate">
            Profile &amp; Settings
          </h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-0.5 truncate">
            Manage your account details, timezone, and default scheduler preferences.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <section className="sf-card p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">Account Details</h3>

          {apiError && (
            <div className="bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm rounded-xl px-4 py-3">
              {apiError}
            </div>
          )}
          {success && (
            <div className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-sm rounded-xl px-4 py-3 font-medium">
              Profile updated and schedule synchronized.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Full Name" error={errors.name}>
              <input type="text" value={form.name} onChange={setField('name')} className={inputCls(errors.name)} />
            </Field>
            <Field label="Email" error={errors.email}>
              <input type="email" value={form.email} onChange={setField('email')} className={inputCls(errors.email)} />
            </Field>
          </div>
        </section>

        <section className="sf-card p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">Study Preferences</h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Max daily study (min)" error={errors.maxDaily}>
              <input type="number" min={30} value={form.preferences.maxDailyStudyMinutes}
                onChange={setPref('maxDailyStudyMinutes')} className={`${inputCls(errors.maxDaily)} sf-mono`} />
            </Field>
            <Field label="Preferred session (min)" error={errors.preferred}>
              <input type="number" min={10} value={form.preferences.preferredSessionMinutes}
                onChange={setPref('preferredSessionMinutes')} className={`${inputCls(errors.preferred)} sf-mono`} />
            </Field>
            <Field label="Min session (min)" error={errors.minSession}>
              <input type="number" min={5} value={form.preferences.minSessionMinutes}
                onChange={setPref('minSessionMinutes')} className={`${inputCls(errors.minSession)} sf-mono`} />
            </Field>
            <Field label="Break between sessions (min)" error={errors.break}>
              <input type="number" min={0} value={form.preferences.breakMinutes}
                onChange={setPref('breakMinutes')} className={`${inputCls(errors.break)} sf-mono`} />
            </Field>
          </div>

          <Field label="Timezone">
            <select value={form.preferences.timezone} onChange={setPref('timezone')}
              className={inputCls(false)}>
              {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
            </select>
          </Field>
        </section>

        <div className="flex justify-end">
          <button type="submit" disabled={loading} className="btn-primary px-6 py-2.5">
            {loading ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
}
