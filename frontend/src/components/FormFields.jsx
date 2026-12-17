export function Field({ label, error, children }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
        {label}
      </span>
      {children}
      {error && <span role="alert" className="block text-xs text-rose-600 dark:text-rose-400">{error}</span>}
    </label>
  );
}

export function Spinner() {
  return (
    <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
  );
}
