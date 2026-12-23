'use client';

import { create } from 'zustand';
import { produce, type Draft } from 'immer';
import type { Vec3, WoodPart, WoodProject, WoodViewId } from '@/lib/model';
import type { SaveState } from '@/components/useAutosave';

export type ViewId = WoodViewId;
export type OrthoView = Exclude<ViewId, '3d' | '3d-back'>;
export type View3D = Extract<ViewId, '3d' | '3d-back'>;
export type WoodTab = 'part' | 'parts' | 'stock' | 'project';

export interface View2D {
  x: number;
  y: number;
  scale: number; // px per inch
}

interface WoodStore {
  project: WoodProject | null;
  etag: string | null;
  sel: string[];
  past: WoodProject[];
  future: WoodProject[];
  version: number;
  saveState: SaveState;
  saveError: string;
  tab: WoodTab;
  views: Record<OrthoView, View2D>;
  sizes: Record<OrthoView, { w: number; h: number }>;
  activeView: ViewId;
  explode: number;
  fitToken: number;
  /** bumped when the layout changes: flat views refit once they have their new size */
  refitOnResize: number;
  modal: null | 'cutlist' | 'shopping' | 'help' | 'addpart';

  load(p: WoodProject, etag: string | null): void;
  mutate(fn: (d: Draft<WoodProject>) => void, history?: boolean): void;
  checkpoint(): void;
  undo(): void;
  redo(): void;
  select(ids: string[] | string | null, additive?: boolean): void;
  set(p: Partial<WoodStore>): void;
}

const LIMIT = 150;
const ORTHO_VIEWS: OrthoView[] = ['top', 'front', 'side', 'back', 'left', 'bottom'];

export const useWood = create<WoodStore>((set, get) => ({
  project: null,
  etag: null,
  sel: [],
  past: [],
  future: [],
  version: 0,
  saveState: 'idle',
  saveError: '',
  tab: 'project',
  views: Object.fromEntries(ORTHO_VIEWS.map((v) => [v, { x: 40, y: 40, scale: 4 }])) as Record<OrthoView, View2D>,
  sizes: Object.fromEntries(ORTHO_VIEWS.map((v) => [v, { w: 400, h: 300 }])) as Record<OrthoView, { w: number; h: number }>,
  activeView: '3d',
  explode: 0,
  fitToken: 0,
  refitOnResize: 0,
  modal: null,

  load(p, etag) {
    set({ project: p, etag, past: [], future: [], sel: [], version: 0, saveState: 'saved', activeView: p.settings.activeView });
  },
  mutate(fn, history = true) {
    const cur = get().project;
    if (!cur) return;
    const next = produce(cur, fn);
    if (next === cur) return;
    set((s) => ({
      project: next,
      past: history ? [...s.past.slice(-LIMIT), cur] : s.past,
      future: history ? [] : s.future,
      version: s.version + 1,
      saveState: s.saveState === 'conflict' ? 'conflict' : 'dirty',
    }));
  },
  checkpoint() {
    const cur = get().project;
    if (cur) set((s) => ({ past: [...s.past.slice(-LIMIT), cur], future: [] }));
  },
  undo() {
    const { past, project } = get();
    if (!past.length || !project) return;
    const prev = past[past.length - 1];
    set((s) => ({ project: prev, past: past.slice(0, -1), future: [project, ...s.future], version: s.version + 1, saveState: 'dirty', sel: s.sel.filter((id) => prev.parts.some((p) => p.id === id)) }));
  },
  redo() {
    const { future, project } = get();
    if (!future.length || !project) return;
    const next = future[0];
    set((s) => ({ project: next, future: future.slice(1), past: [...s.past, project], version: s.version + 1, saveState: 'dirty', sel: s.sel.filter((id) => next.parts.some((p) => p.id === id)) }));
  },
  select(ids, additive = false) {
    const list = ids === null ? [] : Array.isArray(ids) ? ids : [ids];
    if (!additive) {
      set({ sel: list, tab: list.length ? 'part' : get().tab === 'part' ? 'parts' : get().tab });
      return;
    }
    const out = get().sel.slice();
    for (const id of list) {
      const i = out.indexOf(id);
      if (i >= 0) out.splice(i, 1);
      else out.push(id);
    }
    set({ sel: out, tab: out.length ? 'part' : get().tab });
  },
  set(p) {
    set(p);
  },
}));

/* ---------------- view geometry ---------------- */

export type Axis = 'x' | 'y' | 'z';

/**
 * Screen axes for each orthographic view: u = right, v = down (sign maps world → screen).
 * The viewer sits on the `depthSign` side of the `depth` axis, looking back at the project.
 */
export const VIEW_AXES: Record<OrthoView, { u: Axis; v: Axis; su: 1 | -1; sv: 1 | -1; depth: Axis; depthSign: 1 | -1; label: string }> = {
  top: { u: 'x', v: 'y', su: 1, sv: -1, depth: 'z', depthSign: 1, label: 'Top (looking down)' },
  front: { u: 'x', v: 'z', su: 1, sv: -1, depth: 'y', depthSign: -1, label: 'Front' },
  side: { u: 'y', v: 'z', su: 1, sv: -1, depth: 'x', depthSign: 1, label: 'Side (from the right)' },
  back: { u: 'x', v: 'z', su: -1, sv: -1, depth: 'y', depthSign: 1, label: 'Back' },
  left: { u: 'y', v: 'z', su: -1, sv: -1, depth: 'x', depthSign: -1, label: 'Left side' },
  bottom: { u: 'x', v: 'y', su: 1, sv: 1, depth: 'z', depthSign: -1, label: 'Bottom (looking up)' },
};

export const VIEW_NAMES: Record<ViewId, string> = {
  '3d': '3D',
  '3d-back': '3D from behind',
  top: 'Top',
  front: 'Front',
  side: 'Side (right)',
  back: 'Back',
  left: 'Left side',
  bottom: 'Bottom',
};

export const is3D = (v: ViewId): v is View3D => v === '3d' || v === '3d-back';

/** The flat view whose axes the arrow keys follow while a view is active. */
export function nudgeView(v: ViewId): OrthoView {
  return v === '3d' ? 'front' : v === '3d-back' ? 'back' : v;
}

/** World direction pointing out of the screen toward the viewer of a flat view. */
export function viewNormal(view: OrthoView): Vec3 {
  const a = VIEW_AXES[view];
  return { x: 0, y: 0, z: 0, [a.depth]: a.depthSign };
}

export function project2(view: OrthoView, p: Vec3): { x: number; y: number } {
  const a = VIEW_AXES[view];
  return { x: a.su * p[a.u], y: a.sv * p[a.v] };
}

export function selectedParts(p: WoodProject, sel: string[]): WoodPart[] {
  return p.parts.filter((x) => sel.includes(x.id));
}

export function isRot0(p: WoodPart) {
  return !p.rot.x && !p.rot.y && !p.rot.z;
}
