'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CircleHelp, Columns3, Grid2x2, Magnet, Maximize, PanelRight, Plus, Redo2, Scissors, ShoppingCart, Square, Undo2 } from 'lucide-react';
import type { AnyProject, WoodFifthView, WoodProject } from '@/lib/model';
import { formatMoney } from '@/lib/units';
import { woodShoppingList } from '@/lib/wood';
import { clearBackup, loadProject, readBackup } from '@/lib/client/storage';
import { cx, Tabs } from '@/components/ui';
import { ConflictBanner, SaveBadge } from '@/components/SaveBadge';
import { useAutosave, type SaveStoreApi } from '@/components/useAutosave';
import { ThemeToggle } from '@/components/theme';
import { addPart, copySel, cutSel, deleteSel, duplicateSel, nudgeSel, pasteClipboard, selectAllParts, toggleLockSel } from './actions';
import { OrthoViewPane } from './OrthoView';
import { PartPanel, PartsList, ProjectPanel, StockPanel } from './Panels';
import { WoodModals } from './Modals';
import { Wood3D } from './Wood3D';
import { is3D, nudgeView, useWood, VIEW_AXES, VIEW_NAMES, type OrthoView, type ViewId, type WoodTab } from './store';

const woodSaveApi: SaveStoreApi = {
  getState: () => useWood.getState(),
  setState: (p) => useWood.setState(p as Parameters<typeof useWood.setState>[0]),
};

export function WoodEditor({ id }: { id: string }) {
  const project = useWood((s) => s.project);
  const [error, setError] = useState('');
  const [backup, setBackup] = useState<AnyProject | null>(null);
  useEffect(() => {
    let alive = true;
    useWood.setState({ project: null });
    loadProject(id)
      .then(({ project: p, etag }) => {
        if (!alive) return;
        if (p.kind !== 'wood') {
          window.location.replace(`/plan/${id}`);
          return;
        }
        useWood.getState().load(p, etag);
        const b = readBackup(id);
        if (b && b.updatedAt > p.updatedAt) setBackup(b);
        else if (b) clearBackup(id);
      })
      .catch((e) => alive && setError(String(e.message || e)));
    return () => {
      alive = false;
    };
  }, [id]);
  if (error)
    return (
      <div className="p-6">
        <p className="text-red-700">Could not open the project: {error}</p>
        <Link className="btn mt-3" href="/">
          <ArrowLeft size={13} /> Back to projects
        </Link>
      </div>
    );
  if (!project) return <div className="p-6 text-[13px] text-zinc-500">Loading project…</div>;
  return <Shell backup={backup} dropBackup={() => setBackup(null)} />;
}

function Shell({ backup, dropBackup }: { backup: AnyProject | null; dropBackup: () => void }) {
  const p = useWood((s) => s.project)!;
  const version = useWood((s) => s.version);
  const saveState = useWood((s) => s.saveState);
  const saveError = useWood((s) => s.saveError);
  const tab = useWood((s) => s.tab);
  const sel = useWood((s) => s.sel);
  const past = useWood((s) => s.past.length);
  const future = useWood((s) => s.future.length);
  const activeView = useWood((s) => s.activeView);
  const [panel, setPanel] = useState(true);
  const [toast, setToast] = useState('');
  const onReload = useCallback((np: AnyProject, etag: string) => {
    if (np.kind === 'wood') useWood.getState().load(np, etag);
  }, []);
  const { saveNow, overwrite, reloadTheirs } = useAutosave(woodSaveApi, version, onReload);
  const total = useMemo(() => {
    const lines = woodShoppingList(p);
    const sub = lines.reduce((s, l) => s + l.total, 0);
    return sub * (1 + (p.settings.taxPct || 0) / 100);
  }, [p]);
  const layout = p.settings.layout;
  const set = useWood.getState().set;
  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast((t) => (t === m ? '' : t)), 1600);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const s = useWood.getState();
      if (s.modal) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      let handled = true;
      const ax = VIEW_AXES[nudgeView(s.activeView)];
      const step = (s.project!.settings.snap ? s.project!.settings.grid : 1 / 16) * (e.shiftKey ? 8 : 1);
      if (mod && k === 'z' && !e.shiftKey) s.undo();
      else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) s.redo();
      else if (mod && k === 'd') duplicateSel();
      else if (mod && k === 'c') {
        const n = copySel();
        if (n) flash(`Copied ${n} part${n === 1 ? '' : 's'}`);
        else handled = false; // nothing selected: leave normal text copy alone
      } else if (mod && k === 'x') {
        const before = s.sel.length;
        const n = cutSel();
        if (before) flash(n < before ? `Cut ${n}; locked parts were copied but not removed` : `Cut ${n} part${n === 1 ? '' : 's'}`);
        else handled = false;
      } else if (mod && k === 'v') {
        const ids = pasteClipboard();
        if (ids.length) flash(`Pasted ${ids.length} part${ids.length === 1 ? '' : 's'}`);
        else handled = false;
      }
      else if (mod && k === 'a') selectAllParts();
      else if (mod && k === 's') void saveNow();
      else if (mod) handled = false;
      else if (k === 'delete' || k === 'backspace') {
        const before = s.sel.length;
        const n = deleteSel();
        if (before && n < before) flash('Locked parts were not deleted');
      } else if (k === 'escape') s.select(null);
      else if (k === 'arrowleft') nudgeSel(ax.u, -step * ax.su);
      else if (k === 'arrowright') nudgeSel(ax.u, step * ax.su);
      else if (k === 'arrowup') nudgeSel(ax.v, -step * ax.sv);
      else if (k === 'arrowdown') nudgeSel(ax.v, step * ax.sv);
      else if (k === 'l') {
        const r = toggleLockSel();
        if (r) flash(r === 'locked' ? 'Locked' : 'Unlocked');
      } else if (k === '0') s.set({ fitToken: s.fitToken + 1 });
      else if (k === 'b') {
        const board = s.project!.stock.find((x) => x.kind === 'board');
        if (board) addPart(board.id);
      } else if (k === '?') s.set({ modal: 'help' });
      else handled = false;
      if (handled) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saveNow]);

  const views: ViewId[] = ['top', '3d', 'front', 'side'];
  const single: ViewId = activeView;
  const fifth = layout === 'quad' && !!p.settings.fifth;
  const boards = p.stock.filter((x) => x.kind === 'board');
  const sheets = p.stock.filter((x) => x.kind === 'sheet');

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-white">
      <header className="no-print flex h-10 shrink-0 items-center gap-1 border-b border-zinc-300 bg-zinc-50 px-1.5">
        <Link href="/" className="btn btn-ghost px-1.5" title="All projects">
          <ArrowLeft size={14} />
        </Link>
        <input
          className="h-7 w-40 min-w-0 rounded border border-transparent bg-transparent px-1 text-[13px] font-semibold hover:border-zinc-300 focus:border-blue-500 focus:bg-white focus:outline-none sm:w-56"
          defaultValue={p.name}
          key={p.id + p.name}
          onBlur={(e) => e.target.value.trim() && e.target.value !== p.name && useWood.getState().mutate((d) => void (d.name = e.target.value.trim()))}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
        <SaveBadge state={saveState} error={saveError} onRetry={saveNow} />
        <div className="mx-0.5 h-5 w-px bg-zinc-300" />
        <button className="btn btn-ghost px-1.5" disabled={!past} onClick={() => useWood.getState().undo()} title="Undo (Ctrl+Z)">
          <Undo2 size={14} />
        </button>
        <button className="btn btn-ghost px-1.5" disabled={!future} onClick={() => useWood.getState().redo()} title="Redo (Ctrl+Shift+Z)">
          <Redo2 size={14} />
        </button>
        <div className="mx-0.5 h-5 w-px bg-zinc-300" />
        <AddMenu label="Board" options={boards} />
        <AddMenu label="Panel" options={sheets} />
        <div className="mx-0.5 h-5 w-px bg-zinc-300" />
        <button
          className="btn btn-ghost px-1.5"
          title={layout === 'quad' ? 'Show one big view' : 'Show four views'}
          onClick={() => useWood.getState().mutate((d) => void (d.settings.layout = d.settings.layout === 'quad' ? 'single' : 'quad'), false)}
        >
          {layout === 'quad' ? <Square size={14} /> : <Grid2x2 size={14} />}
        </button>
        {layout === 'quad' && (
          <button
            className={cx('btn btn-ghost px-1.5', fifth && 'text-blue-700')}
            title={fifth ? 'Hide the 5th view' : 'Add a 5th view of the other side (3D from behind, back, left or bottom)'}
            onClick={() => {
              const s = useWood.getState();
              s.set({ refitOnResize: s.refitOnResize + 1 });
              s.mutate((d) => void (d.settings.fifth = !d.settings.fifth), false);
            }}
          >
            <Columns3 size={14} />
          </button>
        )}
        {layout === 'single' && (
          <select
            className="inp h-7 w-32"
            value={single}
            onChange={(e) => {
              set({ activeView: e.target.value as ViewId });
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {(['3d', '3d-back', 'top', 'front', 'side', 'back', 'left', 'bottom'] as ViewId[]).map((v) => (
              <option key={v} value={v}>
                {VIEW_NAMES[v]}
              </option>
            ))}
          </select>
        )}
        <button className="btn btn-ghost px-1.5" onClick={() => set({ fitToken: useWood.getState().fitToken + 1 })} title="Fit all views (0)">
          <Maximize size={14} />
        </button>
        <button
          className={cx('btn btn-ghost hidden px-1.5 sm:inline-flex', p.settings.snap && 'text-blue-700')}
          onClick={() => useWood.getState().mutate((d) => void (d.settings.snap = !d.settings.snap), false)}
          title={`Snap: ${p.settings.snap ? 'on' : 'off'}`}
        >
          <Magnet size={14} />
        </button>
        <div className="ml-auto flex items-center gap-1">
          <button className="btn" onClick={() => set({ modal: 'cutlist' })} title="Cut list & cutting diagrams">
            <Scissors size={13} /> <span className="hidden sm:inline">Cut list</span>
          </button>
          <button className="btn" onClick={() => set({ modal: 'shopping' })} title="Shopping list">
            <ShoppingCart size={13} /> <span className="font-mono">{formatMoney(total, p.settings.currency)}</span>
          </button>
          <ThemeToggle />
          <button className="btn btn-ghost px-1.5" onClick={() => set({ modal: 'help' })} title="Help (?)">
            <CircleHelp size={14} />
          </button>
          <button className={cx('btn btn-ghost px-1.5', panel && 'text-blue-700')} onClick={() => setPanel(!panel)} title="Side panel">
            <PanelRight size={14} />
          </button>
        </div>
      </header>
      {saveState === 'conflict' && <ConflictBanner onReload={reloadTheirs} onOverwrite={overwrite} />}
      {backup && (
        <div className="no-print flex flex-wrap items-center gap-2 border-b border-amber-300 bg-amber-50 px-3 py-1.5 text-[12px] text-amber-900">
          Unsaved changes from {new Date(backup.updatedAt).toLocaleString()} were found in this browser.
          <button
            className="btn h-6 text-[12px]"
            onClick={() => {
              const s = useWood.getState();
              s.checkpoint();
              s.set({ project: backup as WoodProject, version: s.version + 1, saveState: 'dirty' });
              dropBackup();
            }}
          >
            Restore them
          </button>
          <button
            className="btn h-6 text-[12px]"
            onClick={() => {
              clearBackup(p.id);
              dropBackup();
            }}
          >
            Discard
          </button>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1">
        <main className="relative min-w-0 flex-1 bg-zinc-300">
          {layout === 'quad' ? (
            <div className={cx('grid h-full grid-cols-1 gap-px', fifth ? 'grid-rows-5 md:grid-cols-3 md:grid-rows-2' : 'grid-rows-4 md:grid-cols-2 md:grid-rows-2')}>
              {views.map((v) => (
                <div key={v} className="min-h-0 min-w-0">
                  {v === '3d' ? <Wood3D /> : <OrthoViewPane view={v as OrthoView} compact />}
                </div>
              ))}
              {fifth && (
                <div className="min-h-0 min-w-0 md:col-start-3 md:row-span-2 md:row-start-1">
                  <FifthPane view={p.settings.fifthView ?? '3d-back'} />
                </div>
              )}
            </div>
          ) : is3D(single) ? (
            <Wood3D key={single} id={single} />
          ) : (
            <OrthoViewPane key={single} view={single} />
          )}
          {toast && <div className="pointer-events-none absolute bottom-8 left-1/2 -translate-x-1/2 rounded bg-zinc-900/90 px-3 py-1 text-[12px] text-white">{toast}</div>}
          {p.parts.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="pointer-events-auto rounded border border-zinc-300 bg-white p-4 text-center text-[13px] shadow">
                <p className="font-medium">Empty project</p>
                <p className="pt-1 text-zinc-600">Add a board or a panel, then size it on the right.</p>
                <div className="flex justify-center gap-2 pt-3">
                  {boards[0] && (
                    <button className="btn btn-primary" onClick={() => addPart(boards[0].id)}>
                      <Plus size={13} /> {boards[0].name} board
                    </button>
                  )}
                  {sheets[0] && (
                    <button className="btn" onClick={() => addPart(sheets[0].id)}>
                      <Plus size={13} /> {sheets[0].name} panel
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </main>
        {panel && (
          <aside className="no-print absolute inset-y-0 right-0 z-20 flex w-[min(340px,92vw)] flex-col border-l border-zinc-300 bg-white shadow-lg md:static md:z-auto md:w-[320px] md:shadow-none">
            <Tabs<WoodTab>
              value={tab}
              onChange={(v) => set({ tab: v })}
              tabs={[
                { value: 'part', label: sel.length > 1 ? `Parts (${sel.length})` : 'Part' },
                { value: 'parts', label: `All parts (${p.parts.length})` },
                { value: 'stock', label: 'Stock' },
                { value: 'project', label: 'Project' },
              ]}
            />
            <div className="min-h-0 flex-1 overflow-y-auto">
              {tab === 'part' && <PartPanel />}
              {tab === 'parts' && <PartsList />}
              {tab === 'stock' && <StockPanel />}
              {tab === 'project' && <ProjectPanel />}
            </div>
          </aside>
        )}
      </div>
      <WoodModals />
    </div>
  );
}

const FIFTH_VIEWS: WoodFifthView[] = ['3d-back', 'back', 'left', 'bottom'];

/** Optional 5th view for the far side of the project: you can orbit, select and rotate parts there too. */
function FifthPane({ view }: { view: WoodFifthView }) {
  return (
    <div className="relative h-full w-full">
      {is3D(view) ? <Wood3D key={view} id={view} labelInset /> : <OrthoViewPane key={view} view={view} compact />}
      <select
        className="inp absolute top-1 right-1.5 z-20 h-6 w-auto py-0 pr-1 text-[11px]"
        value={view}
        title="What the 5th view shows"
        onChange={(e) => useWood.getState().mutate((d) => void (d.settings.fifthView = e.target.value as WoodFifthView), false)}
        onKeyDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {FIFTH_VIEWS.map((v) => (
          <option key={v} value={v}>
            {VIEW_NAMES[v]}
          </option>
        ))}
      </select>
    </div>
  );
}

function AddMenu({ label, options }: { label: string; options: { id: string; name: string }[] }) {
  return (
    <select
      className="inp h-7 w-auto max-w-32 pr-1 font-medium"
      value=""
      title={`Add a ${label.toLowerCase()}`}
      onChange={(e) => e.target.value && addPart(e.target.value)}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <option value="">+ {label}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}
