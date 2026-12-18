'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CloudUpload, Copy, Download, FolderOpen, Hammer, LayoutGrid, LogOut, Plus, Trash2, Upload } from 'lucide-react';
import type { AnyProject, ProjectMeta } from '@/lib/model';
import {
  browserOnlyLibraryCount,
  browserOnlyProjects,
  createProject,
  deleteProject,
  downloadFile,
  getStatus,
  listProjects,
  loadProject,
  logout,
  moveBrowserProjectsToCloud,
  safeFileName,
  type Status,
} from '@/lib/client/storage';
import { newFloorPlan, newWoodProject, WOOD_TEMPLATES, type WoodTemplate } from '@/lib/catalog';
import { uid } from '@/lib/id';
import { Field, Modal, cx } from '@/components/ui';
import { ThemeToggle } from '@/components/theme';

const hrefFor = (m: { kind: string; id: string }) => (m.kind === 'wood' ? `/wood/${m.id}` : `/plan/${m.id}`);

export default function Dashboard() {
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [projects, setProjects] = useState<ProjectMeta[] | null>(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState<null | 'plan' | 'wood'>(null);
  const [name, setName] = useState('');
  const [sample, setSample] = useState(false);
  const [template, setTemplate] = useState<WoodTemplate>('blank');
  const [busy, setBusy] = useState(false);
  const [stranded, setStranded] = useState<{ projects: ProjectMeta[]; library: number }>({ projects: [], library: 0 });
  const [moving, setMoving] = useState<{ done: number; total: number } | null>(null);
  const [notice, setNotice] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      const s = await getStatus();
      setStatus(s);
      // projects saved in this browser before cloud storage was connected
      setStranded(s.storage === 'cloud' ? { projects: browserOnlyProjects(), library: browserOnlyLibraryCount() } : { projects: [], library: 0 });
      setProjects(await listProjects());
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function create() {
    setBusy(true);
    try {
      const p: AnyProject =
        dialog === 'wood'
          ? newWoodProject(name.trim() || 'Untitled DIY project', template)
          : newFloorPlan(name.trim() || (sample ? 'Sample house' : 'Untitled floor plan'), sample);
      await createProject(p);
      router.push(hrefFor(p));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function duplicate(m: ProjectMeta) {
    const { project } = await loadProject(m.id);
    const copy = { ...project, id: uid(14), name: `${project.name} (copy)`, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } as AnyProject;
    await createProject(copy);
    refresh();
  }

  async function exportOne(m: ProjectMeta) {
    const { project } = await loadProject(m.id);
    downloadFile(`${safeFileName(project.name)}.reno.json`, JSON.stringify(project, null, 1));
  }

  async function moveToCloud() {
    setMoving({ done: 0, total: stranded.projects.length });
    setError('');
    try {
      const r = await moveBrowserProjectsToCloud((done, total) => setMoving({ done, total }));
      const parts: string[] = [];
      if (r.moved) parts.push(`Moved ${r.moved} project${r.moved === 1 ? '' : 's'} to cloud storage.`);
      if (r.alreadyThere) parts.push(`${r.alreadyThere} ${r.alreadyThere === 1 ? 'was' : 'were'} already there.`);
      if (r.libraryItems) parts.push(`Added ${r.libraryItems} saved material${r.libraryItems === 1 ? '' : 's'} to your library.`);
      setNotice(parts.join(' ') || 'Everything was already in cloud storage.');
      if (r.failed.length)
        setError(`Not moved (still in this browser): ${r.failed.map((f) => `${f.name} (${f.error})`).join('; ')}. Try again, or export them as files.`);
    } catch (e) {
      setError(`Move failed: ${(e as Error).message}. Your projects are still in this browser.`);
    }
    setMoving(null);
    refresh();
  }

  async function remove(m: ProjectMeta) {
    if (!confirm(`Delete "${m.name}"? This can't be undone. Export it first if you want a backup.`)) return;
    await deleteProject(m.id);
    refresh();
  }

  async function importFile(f: File) {
    try {
      const p = JSON.parse(await f.text()) as AnyProject;
      if (!p || (p.kind !== 'floorplan' && p.kind !== 'wood')) throw new Error('This file is not a Reno project.');
      const exists = projects?.some((x) => x.id === p.id);
      const project = { ...p, id: exists || !/^[a-z0-9]{6,40}$/.test(p.id ?? '') ? uid(14) : p.id, updatedAt: new Date().toISOString() } as AnyProject;
      await createProject(project);
      router.push(hrefFor(project));
    } catch (e) {
      setError(`Import failed: ${(e as Error).message}`);
    }
  }

  return (
    <div className="min-h-full">
      <header className="flex h-11 items-center gap-3 border-b border-zinc-300 bg-white px-3">
        <svg viewBox="0 0 32 32" className="h-6 w-6">
          <rect width="32" height="32" rx="6" fill="#1d4ed8" />
          <path d="M7 25V12l9-6 9 6v13h-6v-7h-6v7z" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinejoin="round" />
        </svg>
        <h1 className="text-[15px] font-semibold">Reno</h1>
        <span className="text-[12px] text-zinc-500">renovation &amp; DIY planner</span>
        <div className="ml-auto flex items-center gap-2">
          {status && (
            <span
              className={cx('rounded px-1.5 py-0.5 text-[11px]', status.storage === 'cloud' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800')}
              title={status.storage === 'cloud' ? 'Projects are saved to your Vercel Blob store and sync across devices.' : 'Projects are saved in this browser only.'}
            >
              {status.storage === 'cloud' ? 'Cloud sync on' : 'This browser only'}
            </span>
          )}
          <ThemeToggle />
          {status?.auth === 'password' && (
            <button className="btn btn-ghost" onClick={logout} title="Sign out">
              <LogOut size={14} /> Sign out
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 p-3 sm:p-5">
        {status?.storage === 'local' && (
          <div className="rounded border border-amber-300 bg-amber-50 p-2.5 text-[13px] text-amber-900">
            <b>Cloud storage isn&apos;t connected.</b> Projects are saved in this browser only. To sync across devices, open your project
            in the Vercel dashboard → <b>Storage</b> → <b>Create Database</b> → <b>Blob</b> (private), connect it to this project and
            redeploy. Use <i>Export</i> to keep backups either way.
          </div>
        )}
        {status?.storage === 'cloud' && (stranded.projects.length > 0 || stranded.library > 0) && (
          <div className="rounded border border-blue-300 bg-blue-50 p-2.5 text-[13px] text-blue-950">
            {stranded.projects.length > 0 ? (
              <>
                <b>
                  {stranded.projects.length} project{stranded.projects.length === 1 ? ' is' : 's are'} saved only in this browser
                </b>{' '}
                from before cloud storage was connected
                {stranded.library > 0 && <>, plus {stranded.library} saved material{stranded.library === 1 ? '' : 's'}</>}. Move them to
                cloud storage so they show up on all your devices.
                <div className="pt-1 text-blue-900">
                  {stranded.projects
                    .slice(0, 6)
                    .map((m) => m.name)
                    .join(', ')}
                  {stranded.projects.length > 6 && ` and ${stranded.projects.length - 6} more`}
                </div>
              </>
            ) : (
              <>
                <b>
                  {stranded.library} saved material{stranded.library === 1 ? ' is' : 's are'} only in this browser
                </b>{' '}
                from before cloud storage was connected. Move them to your cloud library.
              </>
            )}
            <div className="pt-2">
              <button className="btn btn-primary" disabled={!!moving} onClick={moveToCloud}>
                <CloudUpload size={14} />
                {moving ? `Moving ${Math.min(moving.done + 1, moving.total)} of ${moving.total}…` : 'Move to cloud storage'}
              </button>
            </div>
          </div>
        )}
        {notice && (
          <div className="flex items-center justify-between rounded border border-emerald-300 bg-emerald-50 p-2 text-[13px] text-emerald-900">
            {notice}
            <button className="btn btn-ghost h-6" onClick={() => setNotice('')}>
              Dismiss
            </button>
          </div>
        )}
        {error && (
          <div className="flex items-center justify-between rounded border border-red-300 bg-red-50 p-2 text-[13px] text-red-800">
            {error}
            <button className="btn btn-ghost h-6" onClick={() => setError('')}>
              Dismiss
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            className="btn btn-primary h-9 px-3"
            onClick={() => {
              setName('');
              setSample(false);
              setDialog('plan');
            }}
          >
            <LayoutGrid size={15} /> New floor plan
          </button>
          <button
            className="btn h-9 px-3"
            onClick={() => {
              setName('');
              setTemplate('blank');
              setDialog('wood');
            }}
          >
            <Hammer size={15} /> New woodworking / DIY project
          </button>
          <button className="btn h-9 px-3" onClick={() => fileRef.current?.click()}>
            <Upload size={15} /> Import file
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importFile(f);
              e.target.value = '';
            }}
          />
        </div>

        <section>
          <h2 className="mb-2 text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">Projects</h2>
          {projects === null ? (
            <p className="text-sm text-zinc-500">Loading…</p>
          ) : projects.length === 0 ? (
            <div className="rounded border border-dashed border-zinc-300 bg-white p-6 text-center text-sm text-zinc-600">
              No projects yet. Start a floor plan (try the sample house to see what it can do) or a woodworking project.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {projects.map((m) => (
                <div key={m.id} className="group flex overflow-hidden rounded border border-zinc-300 bg-white hover:border-blue-400">
                  <a href={hrefFor(m)} className="flex h-24 w-24 shrink-0 items-center justify-center border-r border-zinc-200 bg-zinc-50">
                    {m.thumb ? (
                      <svg viewBox="0 0 100 100" className="h-20 w-20">
                        <path d={m.thumb} fill={m.kind === 'wood' ? '#f3e2c0' : '#e8eef9'} stroke={m.kind === 'wood' ? '#8a6a3c' : '#334155'} strokeWidth="1.2" />
                      </svg>
                    ) : m.kind === 'wood' ? (
                      <Hammer className="text-zinc-300" />
                    ) : (
                      <LayoutGrid className="text-zinc-300" />
                    )}
                  </a>
                  <div className="flex min-w-0 flex-1 flex-col p-2">
                    <a href={hrefFor(m)} className="truncate text-[14px] font-semibold hover:text-blue-700">
                      {m.name}
                    </a>
                    <span className="text-[12px] text-zinc-500">
                      {m.kind === 'wood' ? 'Woodworking' : 'Floor plan'} · {m.summary}
                    </span>
                    <span className="text-[11px] text-zinc-400">Edited {new Date(m.updatedAt).toLocaleString()}</span>
                    <div className="mt-auto flex gap-1 pt-1">
                      <a className="btn h-6 px-1.5 text-[12px]" href={hrefFor(m)}>
                        <FolderOpen size={12} /> Open
                      </a>
                      <button className="btn h-6 px-1.5 text-[12px]" onClick={() => duplicate(m)} title="Duplicate">
                        <Copy size={12} />
                      </button>
                      <button className="btn h-6 px-1.5 text-[12px]" onClick={() => exportOne(m)} title="Export file (backup)">
                        <Download size={12} />
                      </button>
                      <button className="btn btn-danger ml-auto h-6 px-1.5 text-[12px]" onClick={() => remove(m)} title="Delete">
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {dialog && (
        <Modal
          title={dialog === 'plan' ? 'New floor plan' : 'New woodworking / DIY project'}
          onClose={() => setDialog(null)}
          footer={
            <>
              <button className="btn" onClick={() => setDialog(null)}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={create} disabled={busy}>
                <Plus size={14} /> Create
              </button>
            </>
          }
        >
          <div className="space-y-3">
            <Field label="Name">
              <input
                className="inp h-8"
                autoFocus
                value={name}
                placeholder={dialog === 'plan' ? 'e.g. Main floor' : 'e.g. Garage shelves'}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && create()}
              />
            </Field>
            {dialog === 'plan' ? (
              <div className="space-y-1 text-[13px]">
                <label className="flex items-center gap-2">
                  <input type="radio" checked={!sample} onChange={() => setSample(false)} /> Blank plan
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" checked={sample} onChange={() => setSample(true)} /> Sample house (rooms, flooring, trim, furniture)
                </label>
              </div>
            ) : (
              <div className="space-y-1 text-[13px]">
                {WOOD_TEMPLATES.map((t) => (
                  <label key={t.id} className="flex items-center gap-2">
                    <input type="radio" checked={template === t.id} onChange={() => setTemplate(t.id)} />
                    <span className="font-medium">{t.name}</span>
                    <span className="text-zinc-500">{t.hint}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
