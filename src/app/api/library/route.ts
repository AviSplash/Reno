import { requireAuth } from '@/lib/server/auth';
import { LIBRARY_PATH, readJson, storageConfigured, writeJson } from '@/lib/server/store';
import type { Library } from '@/lib/model';

const empty: Library = { materials: [], trims: [], paints: [], stock: [], items: [], links: [] };

export async function GET(req: Request) {
  const denied = await requireAuth(req);
  if (denied) return denied;
  if (!storageConfigured()) return Response.json({ error: 'Cloud storage is not connected' }, { status: 501 });
  const r = await readJson<Library>(LIBRARY_PATH);
  return Response.json({ library: { ...empty, ...(r?.data ?? {}) } }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function PUT(req: Request) {
  const denied = await requireAuth(req);
  if (denied) return denied;
  if (!storageConfigured()) return Response.json({ error: 'Cloud storage is not connected' }, { status: 501 });
  const body = await req.json().catch(() => null);
  const lib = body?.library;
  if (!lib || typeof lib !== 'object') return Response.json({ error: 'Invalid library' }, { status: 400 });
  const clean: Library = { ...empty };
  for (const k of Object.keys(empty) as (keyof Library)[]) if (Array.isArray(lib[k])) (clean[k] as unknown[]) = lib[k];
  await writeJson(LIBRARY_PATH, clean);
  return Response.json({ ok: true });
}
