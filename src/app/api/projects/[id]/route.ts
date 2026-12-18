import { requireAuth } from '@/lib/server/auth';
import { ConflictError, metaPath, projectPath, readJson, removePaths, storageConfigured, writeJson } from '@/lib/server/store';
import { validateProject } from '@/lib/server/validate';
import { PROJECT_ID_RE } from '@/lib/id';
import type { AnyProject } from '@/lib/model';
import { projectMeta } from '@/lib/meta';

type Ctx = { params: Promise<{ id: string }> };

async function guard(req: Request, ctx: Ctx) {
  const denied = await requireAuth(req);
  if (denied) return { error: denied };
  if (!storageConfigured()) return { error: Response.json({ error: 'Cloud storage is not connected' }, { status: 501 }) };
  const { id } = await ctx.params;
  if (!PROJECT_ID_RE.test(id)) return { error: Response.json({ error: 'Bad id' }, { status: 400 }) };
  return { id };
}

export async function GET(req: Request, ctx: Ctx) {
  const g = await guard(req, ctx);
  if (g.error) return g.error;
  const r = await readJson<AnyProject>(projectPath(g.id));
  if (!r) return Response.json({ error: 'Not found' }, { status: 404 });
  return Response.json({ project: r.data, etag: r.etag }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function PUT(req: Request, ctx: Ctx) {
  const g = await guard(req, ctx);
  if (g.error) return g.error;
  const body = await req.json().catch(() => null);
  const project = validateProject(body?.project);
  if (!project || project.id !== g.id) return Response.json({ error: 'Invalid project' }, { status: 400 });
  const ifMatch = req.headers.get('if-match') || undefined;
  const force = body?.force === true;
  try {
    const etag = await writeJson(projectPath(g.id), project, force ? undefined : ifMatch);
    await writeJson(metaPath(g.id), projectMeta(project));
    return Response.json({ etag });
  } catch (e) {
    if (e instanceof ConflictError) return Response.json({ error: 'conflict', etag: e.currentEtag }, { status: 409 });
    throw e;
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  const g = await guard(req, ctx);
  if (g.error) return g.error;
  await removePaths([projectPath(g.id), metaPath(g.id)]);
  return Response.json({ ok: true });
}
