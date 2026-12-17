import { useState } from 'react';
import AuthLayout from '../components/AuthLayout';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { Field, Spinner } from '../components/FormFields';
import { inputCls } from '../components/tasks/taskUtils';

export default function Register() {
  const { register } = useAuth();
  const navigate     = useNavigate();

  const [form, setForm]         = useState({ name: '', email: '', password: '', confirm: '' });
  const [errors, setErrors]     = useState({});
  const [apiError, setApiError] = useState('');
  const [loading, setLoading]   = useState(false);

  const validate = () => {
    const e = {};
    if (!form.name.trim())  e.name = 'Name is required';
    if (!form.email)        e.email = 'Email is required';
    else if (!/\S+@\S+\.\S+/.test(form.email)) e.email = 'Enter a valid email';
    if (form.password.length < 8) e.password = 'Password must be at least 8 characters';
    if (form.password !== form.confirm) e.confirm = 'Passwords do not match';
    return e;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const e2 = validate();
    if (Object.keys(e2).length) { setErrors(e2); return; }

    setLoading(true);
    setApiError('');
    try {
      await register(form.name, form.email, form.password);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setApiError(err.response?.data?.message ?? 'Something went wrong');
    } finally {
      setLoading(false);
    }
  };

  const set = (field) => (e) => {
    setForm((p) => ({ ...p, [field]: e.target.value }));
    setErrors((p) => ({ ...p, [field]: '' }));
  };

  return (
    <AuthLayout register>
        <form onSubmit={handleSubmit} className="space-y-4">
          {apiError && (
            <div className="bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm rounded-xl px-4 py-3">
              {apiError}
            </div>
          )}

          <Field label="Full Name" error={errors.name}>
            <input type="text" value={form.name} onChange={set('name')}
              placeholder="Arjun Sharma" autoComplete="name"
              className={inputCls(errors.name)} />
          </Field>

          <Field label="Email" error={errors.email}>
            <input type="email" value={form.email} onChange={set('email')}
              placeholder="you@example.com" autoComplete="email"
              className={inputCls(errors.email)} />
          </Field>

          <Field label="Password" error={errors.password}>
            <input type="password" value={form.password} onChange={set('password')}
              placeholder="Min. 8 characters" autoComplete="new-password"
              className={inputCls(errors.password)} />
          </Field>

          <Field label="Confirm Password" error={errors.confirm}>
            <input type="password" value={form.confirm} onChange={set('confirm')}
              placeholder="••••••••" autoComplete="new-password"
              className={inputCls(errors.confirm)} />
          </Field>

          <button type="submit" disabled={loading} className="w-full btn-primary py-3 mt-2">
            {loading ? <span className="flex items-center justify-center gap-2"><Spinner /> Creating account…</span> : 'Create account'}
          </button>

          <p className="text-center text-sm text-slate-500 dark:text-slate-400 pt-1">
            Already have an account?{' '}
            <Link to="/login" className="text-teal-600 dark:text-teal-400 hover:underline font-semibold">Sign in</Link>
          </p>
        </form>
    </AuthLayout>
  );
}
