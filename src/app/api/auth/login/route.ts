import { NextResponse } from 'next/server';
import { authMode, checkPassword, createSession, SESSION_COOKIE } from '@/lib/server/auth';

export async function POST(req: Request) {
  if (authMode() === 'unconfigured')
    return NextResponse.json({ error: 'Set APP_PASSWORD in your Vercel project settings, then redeploy.' }, { status: 503 });
  if (authMode() === 'open') return NextResponse.json({ ok: true });
  let password = '';
  try {
    const body = (await req.json()) as { password?: unknown };
    password = typeof body.password === 'string' ? body.password : '';
  } catch {
    /* empty body */
  }
  if (!(await checkPassword(password))) {
    await new Promise((r) => setTimeout(r, 600)); // slow down guessing
    return NextResponse.json({ error: 'Wrong password' }, { status: 401 });
  }
  const session = await createSession();
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, session.value, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: session.maxAge,
  });
  return res;
}
