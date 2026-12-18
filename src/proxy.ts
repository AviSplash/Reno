import { NextResponse, type NextRequest } from 'next/server';
import { authMode, SESSION_COOKIE, verifySession } from '@/lib/server/auth';

// Optimistic page guard. API routes check the session themselves.
export async function proxy(request: NextRequest) {
  const mode = authMode();
  if (mode === 'open') return NextResponse.next();
  const ok = mode === 'password' && (await verifySession(request.cookies.get(SESSION_COOKIE)?.value));
  if (ok) return NextResponse.next();
  const url = request.nextUrl.clone();
  const next = request.nextUrl.pathname + request.nextUrl.search;
  url.pathname = '/login';
  url.search = next && next !== '/' ? `?next=${encodeURIComponent(next)}` : '';
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/((?!api|login|_next/static|_next/image|favicon.ico|icon.svg|robots.txt).*)'],
};
