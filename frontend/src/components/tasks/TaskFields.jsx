export function FieldError({ msg }) {
  return msg ? <p className="text-xs text-rose-600 dark:text-rose-400 mt-1">{msg}</p> : null;
}

export function Label({ children }) {
  return (
    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
      {children}
    </label>
  );
}
