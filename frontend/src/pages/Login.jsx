import { useState } from 'react';
import { Field, Spinner } from '../components/FormFields';
import { inputCls } from '../components/tasks/taskUtils';
import AuthLayout from '../components/AuthLayout';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

export default function Login() {
  const { login } = useAuth();
  const navigate  = useNavigate();
  const location  = useLocation();
  const from      = location.state?.from?.pathname ?? '/dashboard';

  const [form, setForm]         = useState({ email: '', password: '' });
  const [errors, setErrors]     = useState({});
  const [apiError, setApiError] = useState('');
  const [loading, setLoading]   = useState(false);

  const validate = () => {
    const e = {};
    if (!form.email)    e.email    = 'Email is required';
    else if (!/\S+@\S+\.\S+/.test(form.email)) e.email = 'Enter a valid email';
    if (!form.password) e.password = 'Password is required';
    return e;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const e2 = validate();
    if (Object.keys(e2).length) { setErrors(e2); return; }

    setLoading(true);
    setApiError('');
    try {
      await login(form.email, form.password);
      navigate(from, { replace: true });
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
    <AuthLayout>
        <form onSubmit={handleSubmit} className="space-y-5">
          {apiError && (
            <div className="bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm rounded-xl px-4 py-3">
              {apiError}
            </div>
          )}

          <Field label="Email address" error={errors.email}>
            <input
              type="email"
              value={form.email}
              onChange={set('email')}
              placeholder="you@example.com"
              autoComplete="email"
              className={inputCls(errors.email)}
            />
          </Field>

          <Field label="Password" error={errors.password}>
            <input
              type="password"
              value={form.password}
              onChange={set('password')}
              placeholder="••••••••"
              autoComplete="current-password"
              className={inputCls(errors.password)}
            />
          </Field>

          <button type="submit" disabled={loading} className="w-full btn-primary py-3">
            {loading ? <Spinner /> : 'Sign in'}
          </button>

          <p className="text-center text-sm text-slate-500 dark:text-slate-400 pt-1">
            New to StudyFlow?{' '}
            <Link to="/register" className="text-teal-600 dark:text-teal-400 hover:underline font-semibold">
              Create an account
            </Link>
          </p>
        </form>
    </AuthLayout>
  );
}
