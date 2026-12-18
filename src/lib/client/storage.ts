'use client';

import type { AnyProject, Library, ProjectMeta } from '@/lib/model';
import { projectMeta } from '@/lib/meta';

export interface Status {
  auth: 'open' | 'password' | 'unconfigured';
  signedIn: boolean;
  storage: 'cloud' | 'local';
}

export class ConflictError extends Error {
  constructor() {
    super('This project was changed somewhere else (another device or tab).');
  }
}

export class AuthError extends Error {}

let statusPromise: Promise<Status> | null = null;

export function getStatus(refresh = false): Promise<Status> {
  if (!statusPromise || refresh)
    statusPromise = fetch('/api/status', { cache: 'no-store' })
      .then((r) => r.json() as Promise<Status>)
      .catch(() => ({ auth: 'open', signedIn: true, storage: 'local' }) as Status);
  return statusPromise;
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: 'no-store', ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
  if (r.status === 401 || r.status === 503) {
    if (typeof window !== 'undefined') window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    throw new AuthError('Not signed in');
  }
  if (r.status === 409) throw new ConflictError();
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${r.status})`);
  }
  return r.json() as Promise<T>;
}

/* ---------------- local (this browser only) ---------------- */

const LP = 'reno:project:';
const LM = 'reno:meta:';
const LL = 'reno:library';

const local = {
  list(): ProjectMeta[] {
    const out: ProjectMeta[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (k.startsWith(LM)) {
        try {
          out.push(JSON.parse(localStorage.getItem(k)!));
        } catch {
          /* skip */
        }
      }
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  load(id: string): { project: AnyProject; etag: string } | null {
    const s = localStorage.getItem(LP + id);
    if (!s) return null;
    const project = JSON.parse(s) as AnyProject;
    return { project, etag: project.updatedAt };
  },
  save(p: AnyProject): string {
    localStorage.setItem(LP + p.id, JSON.stringify(p));
    localStorage.setItem(LM + p.id, JSON.stringify(projectMeta(p)));
    return p.updatedAt;
  },
  remove(id: string) {
    localStorage.removeItem(LP + id);
    localStorage.removeItem(LM + id);
  },
};

/* ---------------- moving browser-only data to the cloud ---------------- */

/** Projects saved in this browser while cloud storage wasn't connected. */
export function browserOnlyProjects(): ProjectMeta[] {
  try {
    return local.list();
  } catch {
    return [];
  }
}

function browserLibrary(): Library | null {
  try {
    const raw = localStorage.getItem(LL);
    return raw ? { ...emptyLibrary(), ...(JSON.parse(raw) as Partial<Library>) } : null;
  } catch {
    return null;
  }
}

/** Number of saved materials, stock, items and links in this browser's library. */
export function browserOnlyLibraryCount(): number {
  const lib = browserLibrary();
  if (!lib) return 0;
  return (Object.keys(emptyLibrary()) as (keyof Library)[]).reduce((n, k) => n + (Array.isArray(lib[k]) ? lib[k].length : 0), 0);
}

export interface MoveResult {
  moved: number;
  alreadyThere: number;
  libraryItems: number;
  failed: { name: string; error: string }[];
}

/**
 * Uploads every browser-only project (and the browser's saved library) to cloud storage.
 * Each browser copy is removed only after the cloud has it. A project already in the
 * cloud with the same or a newer save is left as it is.
 */
export async function moveBrowserProjectsToCloud(onProgress?: (done: number, total: number) => void): Promise<MoveResult> {
  const s = await getStatus(true);
  if (s.storage !== 'cloud') throw new Error('Cloud storage is not connected yet.');
  const res: MoveResult = { moved: 0, alreadyThere: 0, libraryItems: 0, failed: [] };
  const inCloud = new Map((await api<{ projects: ProjectMeta[] }>('/api/projects')).projects.map((m) => [m.id, m.updatedAt]));
  const metas = local.list();
  for (let i = 0; i < metas.length; i++) {
    const m = metas[i];
    onProgress?.(i, metas.length);
    try {
      const saved = local.load(m.id)?.project ?? null;
      const unsaved = readBackup(m.id);
      // use whichever copy is newer: the saved one or an unsaved-change backup
      const project = saved && unsaved ? (unsaved.updatedAt > saved.updatedAt ? unsaved : saved) : (saved ?? unsaved);
      if (project) {
        const cloudAt = inCloud.get(project.id);
        if (cloudAt && cloudAt >= project.updatedAt) res.alreadyThere++;
        else {
          await api('/api/projects', { method: 'POST', body: JSON.stringify({ project }) });
          res.moved++;
        }
      }
      local.remove(m.id);
      clearBackup(m.id);
    } catch (e) {
      if (e instanceof AuthError) throw e;
      res.failed.push({ name: m.name, error: (e as Error).message });
    }
  }
  onProgress?.(metas.length, metas.length);

  const lib = browserLibrary();
  if (lib) {
    try {
      const cloud = (await api<{ library: Library }>('/api/library')).library;
      const merged = { ...emptyLibrary(), ...cloud } as Library;
      for (const k of Object.keys(emptyLibrary()) as (keyof Library)[]) {
        const list = [...((merged[k] as unknown[]) ?? [])];
        const seen = new Set(list.map((x) => JSON.stringify(x)));
        for (const x of (lib[k] as unknown[]) ?? []) {
          if (seen.has(JSON.stringify(x))) continue;
          list.push(x);
          res.libraryItems++;
        }
        (merged[k] as unknown[]) = list;
      }
      if (res.libraryItems) await api('/api/library', { method: 'PUT', body: JSON.stringify({ library: merged }) });
      localStorage.removeItem(LL);
    } catch (e) {
      if (e instanceof AuthError) throw e;
      res.failed.push({ name: 'My library (saved materials)', error: (e as Error).message });
    }
  }
  return res;
}

/* ---------------- public API ---------------- */

export async function listProjects(): Promise<ProjectMeta[]> {
  const s = await getStatus();
  if (s.storage === 'local') return local.list();
  return (await api<{ projects: ProjectMeta[] }>('/api/projects')).projects;
}

export async function loadProject(id: string): Promise<{ project: AnyProject; etag: string }> {
  const s = await getStatus();
  if (s.storage === 'local') {
    const r = local.load(id);
    if (!r) throw new Error('Project not found in this browser.');
    return r;
  }
  return api<{ project: AnyProject; etag: string }>(`/api/projects/${id}`);
}

export async function createProject(p: AnyProject): Promise<string> {
  const s = await getStatus();
  if (s.storage === 'local') return local.save(p);
  return (await api<{ etag: string }>('/api/projects', { method: 'POST', body: JSON.stringify({ project: p }) })).etag;
}

export async function saveProject(p: AnyProject, etag: string | null, force = false): Promise<string> {
  const s = await getStatus();
  backup(p);
  if (s.storage === 'local') return local.save(p);
  const r = await api<{ etag: string }>(`/api/projects/${p.id}`, {
    method: 'PUT',
    body: JSON.stringify({ project: p, force }),
    headers: etag && !force ? { 'if-match': etag } : {},
    keepalive: JSON.stringify(p).length < 60_000,
  });
  clearBackup(p.id);
  return r.etag;
}

export async function deleteProject(id: string): Promise<void> {
  const s = await getStatus();
  if (s.storage === 'local') return local.remove(id);
  await api(`/api/projects/${id}`, { method: 'DELETE' });
}

const emptyLibrary = (): Library => ({ materials: [], trims: [], paints: [], stock: [], items: [], links: [] });

export async function loadLibrary(): Promise<Library> {
  const s = await getStatus();
  if (s.storage === 'local') {
    try {
      return { ...emptyLibrary(), ...JSON.parse(localStorage.getItem(LL) || '{}') };
    } catch {
      return emptyLibrary();
    }
  }
  return (await api<{ library: Library }>('/api/library')).library;
}

export async function saveLibrary(lib: Library): Promise<void> {
  const s = await getStatus();
  if (s.storage === 'local') {
    localStorage.setItem(LL, JSON.stringify(lib));
    return;
  }
  await api('/api/library', { method: 'PUT', body: JSON.stringify({ library: lib }) });
}

/* Unsaved-change backup, in case the network drops mid-edit. */
const LB = 'reno:backup:';
function backup(p: AnyProject) {
  try {
    localStorage.setItem(LB + p.id, JSON.stringify(p));
  } catch {
    /* quota */
  }
}
function clearBackup(id: string) {
  localStorage.removeItem(LB + id);
}
export function readBackup(id: string): AnyProject | null {
  try {
    const s = localStorage.getItem(LB + id);
    return s ? (JSON.parse(s) as AnyProject) : null;
  } catch {
    return null;
  }
}
export { clearBackup };

export async function logout() {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = '/login';
}

export function downloadFile(name: string, content: string | Blob, type = 'application/json') {
  const blob = typeof content === 'string' ? new Blob([content], { type }) : content;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function safeFileName(s: string) {
  return s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'project';
}
