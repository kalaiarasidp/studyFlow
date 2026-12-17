export default function AuthLayout({ children, register = false }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-5 py-10">
      <div className="sf-card w-full max-w-md p-7 sm:p-9">
        <div className="mb-8 flex items-center gap-3 text-xl font-extrabold tracking-tight">
          <img src="/favicon.svg" alt="" width="42" height="42" />
          <span>StudyFlow</span>
        </div>
        <h1 className="text-3xl font-bold tracking-tight">
          {register ? 'Create an account' : 'Welcome back'}
        </h1>
        <p className="mb-7 mt-2 text-sm text-slate-600 dark:text-slate-400">
          {register ? 'Set your study hours and plan your first week.' : 'Sign in to view your study plan.'}
        </p>
        {children}
      </div>
    </main>
  );
}
