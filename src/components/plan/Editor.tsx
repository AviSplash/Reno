'use client';

import { ThemeToggle } from '@/components/theme';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AppWindow,
  ArrowLeft,
  BookOpen,
  BrickWall,
  CircleHelp,
  DoorOpen,
  Download,
  Hand,
  Lock,
  LockOpen,
  Magnet,
  Maximize,
  MousePointer2,
  PanelRight,
  Pentagon,
  Redo2,
  Ruler,
  ShoppingCart,
  Sofa,
  Square,
  StickyNote,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AnyProject, FloorPlanProject } from '@/lib/model';
import { formatLength, formatMoney } from '@/lib/units';
import { planEstimate } from '@/lib/estimate';
import { clearBackup, loadProject, readBackup } from '@/lib/client/storage';
import { cx, Tabs } from '@/components/ui';
import { SaveBadge, ConflictBanner } from '@/components/SaveBadge';
import { useAutosave, type SaveStoreApi } from '@/components/useAutosave';
import { canvasKeys, fitView, PlanCanvas } from './Canvas';
import { Inspector } from './Inspector';
import { FurniturePanel, LayersPanel } from './Panels';
import { MaterialsPanel } from './Materials';
import { PlanModals } from './Modals';
import { copySelection, deleteSelection, duplicateSelection, nudgeSelection, pasteClipboard, rotateSelection, selectAll, toggleLockSelection } from './actions';
import { layoutMap, usePlan, type OpeningPreset, type RightTab, type Tool } from './store';

const planSaveApi: SaveStoreApi = {
  getState: () => usePlan.getState(),
  setState: (p) => usePlan.setState(p as Parameters<typeof usePlan.setState>[0]),
};

const TOOLS: { id: Tool; key: string; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
  { id: 'select', key: 'V', label: 'Select / move', icon: MousePointer2 },
  { id: 'pan', key: 'H', label: 'Pan', icon: Hand },
  { id: 'rect', key: 'R', label: 'Room (rectangle)', icon: Square },
  { id: 'poly', key: 'P', label: 'Room (any shape)', icon: Pentagon },
  { id: 'wall', key: 'W', label: 'Free wall', icon: BrickWall },
  { id: 'door', key: 'D', label: 'Door', icon: DoorOpen },
  { id: 'window', key: 'N', label: 'Window', icon: AppWindow },
  { id: 'furniture', key: 'F', label: 'Furniture & fixtures', icon: Sofa },
  { id: 'note', key: 'T', label: 'Note', icon: StickyNote },
  { id: 'dim', key: 'M', label: 'Measure', icon: Ruler },
];

const DOOR_PRESETS: { id: OpeningPreset; label: string }[] = [
  { id: 'door', label: 'Swing door' },
  { id: 'double-door', label: 'Double door' },
  { id: 'slider', label: 'Sliding' },
  { id: 'pocket', label: 'Pocket' },
  { id: 'opening', label: 'Open doorway' },
];

export function PlanEditor({ id }: { id: string }) {
  const project = usePlan((s) => s.project);
  const [error, setError] = useState('');
  const [backup, setBackup] = useState<AnyProject | null>(null);

  useEffect(() => {
    let alive = true;
    usePlan.setState({ project: null });
    loadProject(id)
      .then(({ project: p, etag }) => {
        if (!alive) return;
        if (p.kind !== 'floorplan') {
          window.location.replace(`/wood/${id}`);
          return;
        }
        usePlan.getState().load(p, etag);
        const b = readBackup(id);
        if (b && b.updatedAt > p.updatedAt) setBackup(b);
        else if (b) clearBackup(id);
        requestAnimationFrame(() => requestAnimationFrame(fitView));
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
  if (!project) return <div className="p-6 text-[13px] text-zinc-500">Loading plan…</div>;
  return <EditorShell backup={backup} clearBackupOffer={() => setBackup(null)} />;
}

function EditorShell({ backup, clearBackupOffer }: { backup: AnyProject | null; clearBackupOffer: () => void }) {
  const p = usePlan((s) => s.project)!;
  const version = usePlan((s) => s.version);
  const saveState = usePlan((s) => s.saveState);
  const saveError = usePlan((s) => s.saveError);
  const tool = usePlan((s) => s.tool);
  const rightTab = usePlan((s) => s.rightTab);
  const past = usePlan((s) => s.past.length);
  const future = usePlan((s) => s.future.length);
  const view = usePlan((s) => s.view);
  const cursor = usePlan((s) => s.cursor);
  const sel = usePlan((s) => s.sel);
  const openingPreset = usePlan((s) => s.openingPreset);
  const [panel, setPanel] = useState(true);
  const [toast, setToast] = useState('');

  const onReload = useCallback((np: AnyProject, etag: string) => {
    if (np.kind === 'floorplan') usePlan.getState().load(np, etag);
  }, []);
  const { saveNow, overwrite, reloadTheirs } = useAutosave(planSaveApi, version, onReload);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? '' : t)), 1800);
  };

  const estimate = useMemo(() => planEstimate(p, layoutMap(p)), [p]);

  /* ---------------- keyboard ---------------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (canvasKeys.handler?.(e)) {
        e.preventDefault();
        return;
      }
      if (e.type !== 'keydown') return;
      const s = usePlan.getState();
      if (s.modal) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const step = (s.project!.settings.units === 'imperial' ? 1 : 0.3937) * (e.shiftKey ? (s.project!.settings.units === 'imperial' ? 12 : 10) : 1);
      let handled = true;
      if (mod && k === 'z' && !e.shiftKey) s.undo();
      else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) s.redo();
      else if (mod && k === 'd') {
        const n = duplicateSelection();
        if (n) flash(`Duplicated ${n}`);
      } else if (mod && k === 'c') {
        const n = copySelection();
        if (n) flash(`Copied ${n}`);
      } else if (mod && k === 'v') pasteClipboard();
      else if (mod && k === 'a') selectAll();
      else if (mod && k === 's') void saveNow();
      else if (mod) handled = false;
      else if (k === 'delete' || k === 'backspace') {
        const before = s.sel.length;
        const n = deleteSelection();
        if (before && n < before) flash(`${before - n} locked item(s) were not deleted`);
      } else if (k === 'escape') {
        if (s.tool !== 'select') s.setTool('select');
        else s.select(null);
      } else if (k === 'arrowleft') nudgeSelection(-step, 0);
      else if (k === 'arrowright') nudgeSelection(step, 0);
      else if (k === 'arrowup') nudgeSelection(0, -step);
      else if (k === 'arrowdown') nudgeSelection(0, step);
      else if (e.key === '[' || e.key === '{') rotateSelection(e.shiftKey ? -15 : -90);
      else if (e.key === ']' || e.key === '}') rotateSelection(e.shiftKey ? 15 : 90);
      else if (k === 'l') {
        const r = toggleLockSelection();
        if (r) flash(r === 'locked' ? 'Locked' : 'Unlocked');
      } else if (k === '0') fitView();
      else if (k === '?') s.set({ modal: 'help' });
      else if (k === '=' || k === '+') zoomBy(1.25);
      else if (k === '-') zoomBy(0.8);
      else {
        const tl = TOOLS.find((x) => x.key.toLowerCase() === k);
        if (tl) s.setTool(tl.id);
        else handled = false;
      }
      if (handled) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
    };
  }, [saveNow]);

  const lock = p.settings.lock;
  const allLocked = lock.rooms && lock.openings;
  const setLock = (patch: Partial<FloorPlanProject['settings']['lock']>) => usePlan.getState().mutate((d) => void Object.assign(d.settings.lock, patch));
  const set = usePlan.getState().set;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-white">
      {/* ---------------- top bar ---------------- */}
      <header className="no-print flex h-10 shrink-0 items-center gap-1 border-b border-zinc-300 bg-zinc-50 px-1.5">
        <Link href="/" className="btn btn-ghost px-1.5" title="All projects">
          <ArrowLeft size={14} />
        </Link>
        <input
          className="h-7 w-40 min-w-0 rounded border border-transparent bg-transparent px-1 text-[13px] font-semibold hover:border-zinc-300 focus:border-blue-500 focus:bg-white focus:outline-none sm:w-56"
          defaultValue={p.name}
          key={p.id + p.name}
          onBlur={(e) => e.target.value.trim() && e.target.value !== p.name && usePlan.getState().mutate((d) => void (d.name = e.target.value.trim()))}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
        <SaveBadge state={saveState} error={saveError} onRetry={saveNow} />
        <Sep />
        <button className="btn btn-ghost px-1.5" disabled={!past} onClick={() => usePlan.getState().undo()} title="Undo (Ctrl+Z)">
          <Undo2 size={14} />
        </button>
        <button className="btn btn-ghost px-1.5" disabled={!future} onClick={() => usePlan.getState().redo()} title="Redo (Ctrl+Shift+Z)">
          <Redo2 size={14} />
        </button>
        <Sep />
        <button
          className={cx('btn', allLocked ? 'border-orange-400 bg-orange-50 text-orange-800' : '')}
          onClick={() => setLock({ rooms: !allLocked, openings: !allLocked })}
          title="Lock all rooms, walls, doors and windows so they cannot be moved by accident"
        >
          {allLocked ? <Lock size={13} /> : <LockOpen size={13} />}
          <span className="hidden md:inline">{allLocked ? 'Walls locked' : 'Lock walls'}</span>
        </button>
        <button
          className={cx('btn', lock.items ? 'border-orange-400 bg-orange-50 text-orange-800' : '')}
          onClick={() => setLock({ items: !lock.items })}
          title="Lock all furniture and fixtures"
        >
          {lock.items ? <Lock size={13} /> : <LockOpen size={13} />}
          <span className="hidden md:inline">{lock.items ? 'Furniture locked' : 'Lock furniture'}</span>
        </button>
        <Sep />
        <button
          className="btn btn-ghost hidden px-1.5 font-mono text-[12px] sm:inline-flex"
          onClick={() => usePlan.getState().mutate((d) => void (d.settings.units = d.settings.units === 'imperial' ? 'metric' : 'imperial'), false)}
          title="Switch units"
        >
          {p.settings.units === 'imperial' ? "ft-in" : 'metric'}
        </button>
        <button
          className={cx('btn btn-ghost hidden px-1.5 sm:inline-flex', p.settings.snap && 'text-blue-700')}
          onClick={() => usePlan.getState().mutate((d) => void (d.settings.snap = !d.settings.snap), false)}
          title={`Snap to grid: ${p.settings.snap ? 'on' : 'off'} (hold Alt while dragging to skip)`}
        >
          <Magnet size={14} />
        </button>
        <div className="ml-auto flex items-center gap-1">
          <button className="btn" onClick={() => set({ modal: 'shopping' })} title="Shopping list & cost">
            <ShoppingCart size={13} /> <span className="font-mono">{formatMoney(estimate.total, p.settings.currency)}</span>
          </button>
          <button className="btn btn-ghost px-1.5" onClick={() => set({ modal: 'resources' })} title="Videos, guides & store links">
            <BookOpen size={14} />
          </button>
          <button className="btn btn-ghost px-1.5" onClick={() => set({ modal: 'export' })} title="Export / print">
            <Download size={14} />
          </button>
          <ThemeToggle />
          <button className="btn btn-ghost px-1.5" onClick={() => set({ modal: 'help' })} title="Shortcuts (?)">
            <CircleHelp size={14} />
          </button>
          <button className={cx('btn btn-ghost px-1.5', panel && 'text-blue-700')} onClick={() => setPanel(!panel)} title="Show / hide side panel">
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
              const s = usePlan.getState();
              s.checkpoint();
              s.set({ project: backup as FloorPlanProject, version: s.version + 1, saveState: 'dirty' });
              clearBackupOffer();
            }}
          >
            Restore them
          </button>
          <button
            className="btn h-6 text-[12px]"
            onClick={() => {
              clearBackup(p.id);
              clearBackupOffer();
            }}
          >
            Discard
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* ---------------- tools ---------------- */}
        <nav className="no-print flex w-11 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-r border-zinc-300 bg-zinc-50 py-1">
          {TOOLS.map((t) => {
            const I = t.icon;
            return (
              <button
                key={t.id}
                className={cx('flex h-9 w-9 flex-col items-center justify-center rounded text-zinc-700 hover:bg-zinc-200', tool === t.id && 'bg-blue-600 text-[#fff] hover:bg-blue-600')}
                onClick={() => usePlan.getState().setTool(t.id)}
                title={`${t.label} (${t.key})`}
              >
                <I size={16} />
                <span className="text-[9px] leading-none opacity-70">{t.key}</span>
              </button>
            );
          })}
          <div className="my-1 h-px w-7 bg-zinc-300" />
          <button className="flex h-8 w-9 items-center justify-center rounded text-zinc-700 hover:bg-zinc-200" onClick={() => zoomBy(1.25)} title="Zoom in (+)">
            <ZoomIn size={15} />
          </button>
          <button className="flex h-8 w-9 items-center justify-center rounded text-zinc-700 hover:bg-zinc-200" onClick={() => zoomBy(0.8)} title="Zoom out (-)">
            <ZoomOut size={15} />
          </button>
          <button className="flex h-8 w-9 items-center justify-center rounded text-zinc-700 hover:bg-zinc-200" onClick={fitView} title="Zoom to fit (0)">
            <Maximize size={15} />
          </button>
        </nav>

        {/* ---------------- canvas ---------------- */}
        <main className="relative min-w-0 flex-1">
          {tool === 'door' && (
            <div className="no-print absolute top-2 left-2 z-10 flex gap-0.5 rounded border border-zinc-300 bg-white p-0.5 shadow-sm">
              {DOOR_PRESETS.map((d) => (
                <button key={d.id} className={cx('btn h-6 border-0 px-1.5 text-[12px]', openingPreset === d.id && 'btn-on')} onClick={() => set({ openingPreset: d.id })}>
                  {d.label}
                </button>
              ))}
            </div>
          )}
          {tool === 'rect' && (
            <div className="no-print absolute top-2 left-2 z-10">
              <button
                className="btn shadow-sm"
                onClick={() => {
                  const s = usePlan.getState();
                  const c = { x: (s.canvasSize.w / 2 - s.view.x) / s.view.scale, y: (s.canvasSize.h / 2 - s.view.y) / s.view.scale };
                  s.set({ modal: { kind: 'addroom', at: { x: Math.round(c.x / 12) * 12, y: Math.round(c.y / 12) * 12 } } });
                }}
              >
                Type a size…
              </button>
            </div>
          )}
          <PlanCanvas />
          {toast && <div className="pointer-events-none absolute bottom-8 left-1/2 -translate-x-1/2 rounded bg-zinc-900/90 px-3 py-1 text-[12px] text-white">{toast}</div>}
          <div className="no-print pointer-events-none absolute right-0 bottom-0 left-0 flex h-6 items-center gap-3 border-t border-zinc-200 bg-white/90 px-2 font-mono text-[11px] text-zinc-600">
            <span>{cursor ? `${formatLength(cursor.x, p.settings.units)}, ${formatLength(cursor.y, p.settings.units)}` : '—'}</span>
            <span>{Math.round((view.scale / 2) * 100)}%</span>
            {sel.length > 0 && <span>{sel.length} selected</span>}
            {(lock.rooms || lock.items || lock.openings || lock.notes) && (
              <span className="text-orange-700">
                🔒 {[lock.rooms && 'walls', lock.openings && 'doors', lock.items && 'furniture', lock.notes && 'notes'].filter(Boolean).join(', ')}
              </span>
            )}
            <span className="ml-auto hidden font-sans lg:inline">Scroll: zoom · drag empty space: pan · Shift+drag: box select · ? for shortcuts</span>
          </div>
        </main>

        {/* ---------------- side panel ---------------- */}
        {panel && (
          <aside className="no-print absolute inset-y-10 right-0 z-20 flex w-[min(340px,92vw)] flex-col border-l border-zinc-300 bg-white shadow-lg md:static md:z-auto md:w-[320px] md:shadow-none">
            <Tabs<RightTab>
              value={rightTab}
              onChange={(v) => set({ rightTab: v })}
              tabs={[
                { value: 'props', label: 'Properties' },
                { value: 'add', label: 'Furniture' },
                { value: 'layers', label: 'Layers' },
                { value: 'materials', label: 'Materials' },
              ]}
            />
            <div className="min-h-0 flex-1 overflow-y-auto">
              {rightTab === 'props' && <Inspector />}
              {rightTab === 'add' && <FurniturePanel />}
              {rightTab === 'layers' && <LayersPanel />}
              {rightTab === 'materials' && <MaterialsPanel />}
            </div>
          </aside>
        )}
      </div>
      <PlanModals />
    </div>
  );
}

function Sep() {
  return <div className="mx-0.5 h-5 w-px bg-zinc-300" />;
}

function zoomBy(k: number) {
  const s = usePlan.getState();
  const { w, h } = s.canvasSize;
  const scale = Math.max(0.05, Math.min(60, s.view.scale * k));
  const wx = (w / 2 - s.view.x) / s.view.scale;
  const wy = (h / 2 - s.view.y) / s.view.scale;
  s.set({ view: { scale, x: w / 2 - wx * scale, y: h / 2 - wy * scale } });
}
