'use client';

import { ThemeToggle } from '@/components/theme';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';

function LoginForm() {
  const params = useSearchParams();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/status', { cache: 'no-store' })
      .then((r) => r.json())
      .then((s) => {
        setMode(s.auth);
        if (s.signedIn) window.location.href = params.get('next') || '/';
      })
      .catch(() => setMode('password'));
  }, [params]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const r = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    setBusy(false);
    if (r.ok) {
      const next = params.get('next') || '/';
      window.location.href = next.startsWith('/') ? next : '/';
    } else setError((await r.json().catch(() => ({}))).error || 'Sign-in failed');
  }

  if (mode === 'unconfigured')
    return (
      <div className="space-y-3 text-sm text-zinc-700">
        <p className="font-semibold text-zinc-900">One more setup step</p>
        <p>
          This copy of Reno has no password yet, so it&apos;s locked. In your Vercel dashboard open this project, go to{' '}
          <b>Settings → Environment Variables</b>, add <code className="rounded bg-zinc-100 px-1">APP_PASSWORD</code>, then
          redeploy (<b>Deployments → ⋯ → Redeploy</b>).
        </p>
      </div>
    );

  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block">
        <span className="lbl">Password</span>
        <input
          className="inp mt-1 h-9 text-base"
          type="password"
          autoFocus
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button className="btn btn-primary h-9 w-full" disabled={busy || !password}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
      <p className="text-xs text-zinc-500">The password is the APP_PASSWORD you set when deploying this copy.</p>
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="flex min-h-full items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-lg border border-zinc-300 bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-2">
          <svg viewBox="0 0 32 32" className="h-7 w-7">
            <rect width="32" height="32" rx="6" fill="#1d4ed8" />
            <path d="M7 25V12l9-6 9 6v13h-6v-7h-6v7z" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinejoin="round" />
          </svg>
          <h1 className="text-lg font-semibold">Reno</h1>
          <ThemeToggle className="ml-auto" />
        </div>
        <Suspense>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
