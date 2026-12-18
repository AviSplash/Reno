import { requireAuth } from '@/lib/server/auth';
import { listPaths, mapLimit, metaPath, projectPath, readJson, storageConfigured, writeJson } from '@/lib/server/store';
import { validateProject } from '@/lib/server/validate';
import type { ProjectMeta } from '@/lib/model';
import { projectMeta } from '@/lib/meta';

export async function GET(req: Request) {
  const denied = await requireAuth(req);
  if (denied) return denied;
  if (!storageConfigured()) return Response.json({ error: 'Cloud storage is not connected' }, { status: 501 });
  const paths = await listPaths('meta/');
  const metas = await mapLimit(paths, 8, async (p) => (await readJson<ProjectMeta>(p).catch(() => null))?.data ?? null);
  const list = metas.filter((m): m is ProjectMeta => !!m).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return Response.json({ projects: list }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: Request) {
  const denied = await requireAuth(req);
  if (denied) return denied;
  if (!storageConfigured()) return Response.json({ error: 'Cloud storage is not connected' }, { status: 501 });
  const body = await req.json().catch(() => null);
  const project = validateProject(body?.project);
  if (!project) return Response.json({ error: 'Invalid project' }, { status: 400 });
  const etag = await writeJson(projectPath(project.id), project);
  await writeJson(metaPath(project.id), projectMeta(project));
  return Response.json({ etag });
}
