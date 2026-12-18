'use client';

import { create } from 'zustand';
import { produce, type Draft } from 'immer';
import type { FloorPlanProject, FlooringMaterial, Item, Room, Vec } from '@/lib/model';
import { layoutFlooring, type FlooringLayout } from '@/lib/flooring';

export type SelKind = 'room' | 'wall' | 'opening' | 'item' | 'note' | 'dim';
export interface Sel {
  kind: SelKind;
  id: string;
}

export type Tool =
  | 'select'
  | 'pan'
  | 'rect'
  | 'poly'
  | 'wall'
  | 'door'
  | 'window'
  | 'furniture'
  | 'note'
  | 'dim';

export type OpeningPreset = 'door' | 'double-door' | 'slider' | 'pocket' | 'opening' | 'window';

export interface View {
  x: number; // screen offset (px)
  y: number;
  scale: number; // px per inch
}

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict';

export type RightTab = 'props' | 'layers' | 'materials' | 'add';

interface PlanStore {
  project: FloorPlanProject | null;
  etag: string | null;
  sel: Sel[];
  vertex: { roomId: string; index: number } | null;
  tool: Tool;
  openingPreset: OpeningPreset;
  furnitureKey: string | null;
  view: View;
  past: FloorPlanProject[];
  future: FloorPlanProject[];
  version: number; // bumps on every project change (autosave trigger)
  saveState: SaveState;
  saveError: string;
  rightTab: RightTab;
  cursor: Vec | null;
  canvasSize: { w: number; h: number };
  modal: null | 'shopping' | 'resources' | 'help' | 'export' | { kind: 'cutlist'; roomId: string } | { kind: 'addroom'; at: Vec };

  load(p: FloorPlanProject, etag: string | null): void;
  /** Apply a change. history=false is used during drags (call checkpoint() first). */
  mutate(fn: (d: Draft<FloorPlanProject>) => void, history?: boolean): void;
  checkpoint(): void;
  undo(): void;
  redo(): void;
  select(sel: Sel[] | Sel | null, additive?: boolean): void;
  setTool(t: Tool): void;
  set(partial: Partial<PlanStore>): void;
}

const HISTORY_LIMIT = 150;

export const usePlan = create<PlanStore>((set, get) => ({
  project: null,
  etag: null,
  sel: [],
  vertex: null,
  tool: 'select',
  openingPreset: 'door',
  furnitureKey: null,
  view: { x: 0, y: 0, scale: 2 },
  past: [],
  future: [],
  version: 0,
  saveState: 'idle',
  saveError: '',
  rightTab: 'props',
  cursor: null,
  canvasSize: { w: 900, h: 600 },
  modal: null,

  load(p, etag) {
    set({ project: p, etag, past: [], future: [], sel: [], vertex: null, version: 0, saveState: 'saved' });
  },

  mutate(fn, history = true) {
    const cur = get().project;
    if (!cur) return;
    const next = produce(cur, fn);
    if (next === cur) return;
    set((s) => ({
      project: next,
      past: history ? [...s.past.slice(-HISTORY_LIMIT), cur] : s.past,
      future: history ? [] : s.future,
      version: s.version + 1,
      saveState: s.saveState === 'conflict' ? 'conflict' : 'dirty',
    }));
  },

  checkpoint() {
    const cur = get().project;
    if (!cur) return;
    set((s) => ({ past: [...s.past.slice(-HISTORY_LIMIT), cur], future: [] }));
  },

  undo() {
    const { past, project } = get();
    if (!past.length || !project) return;
    const prev = past[past.length - 1];
    set((s) => ({
      project: prev,
      past: past.slice(0, -1),
      future: [project, ...s.future],
      version: s.version + 1,
      saveState: 'dirty',
      sel: s.sel.filter((x) => exists(prev, x)),
    }));
  },

  redo() {
    const { future, project } = get();
    if (!future.length || !project) return;
    const next = future[0];
    set((s) => ({
      project: next,
      future: future.slice(1),
      past: [...s.past, project],
      version: s.version + 1,
      saveState: 'dirty',
      sel: s.sel.filter((x) => exists(next, x)),
    }));
  },

  select(sel, additive = false) {
    const list = sel === null ? [] : Array.isArray(sel) ? sel : [sel];
    if (!additive) {
      set({ sel: list, vertex: null, rightTab: list.length ? 'props' : get().rightTab === 'add' ? 'add' : get().rightTab });
      return;
    }
    const cur = get().sel;
    const out = cur.slice();
    for (const s of list) {
      const i = out.findIndex((x) => x.kind === s.kind && x.id === s.id);
      if (i >= 0) out.splice(i, 1);
      else out.push(s);
    }
    set({ sel: out, vertex: null });
  },

  setTool(t) {
    set({ tool: t, rightTab: t === 'furniture' ? 'add' : get().rightTab === 'add' ? 'props' : get().rightTab });
  },

  set(partial) {
    set(partial);
  },
}));

export function exists(p: FloorPlanProject, s: Sel): boolean {
  return !!findEl(p, s);
}

export function findEl(p: FloorPlanProject, s: Sel) {
  switch (s.kind) {
    case 'room':
      return p.rooms.find((x) => x.id === s.id);
    case 'wall':
      return p.walls.find((x) => x.id === s.id);
    case 'opening':
      return p.openings.find((x) => x.id === s.id);
    case 'item':
      return p.items.find((x) => x.id === s.id);
    case 'note':
      return p.notes.find((x) => x.id === s.id);
    case 'dim':
      return p.dimensions.find((x) => x.id === s.id);
  }
}

/** Element is locked individually or through its layer lock. */
export function isLocked(p: FloorPlanProject, s: Sel): boolean {
  const el = findEl(p, s) as { locked?: boolean } | undefined;
  if (!el) return false;
  if (el.locked) return true;
  const L = p.settings.lock;
  if ((s.kind === 'room' || s.kind === 'wall' || s.kind === 'dim') && L.rooms) return true;
  if (s.kind === 'opening' && L.openings) return true;
  if (s.kind === 'item' && L.items) return true;
  if (s.kind === 'note' && L.notes) return true;
  return false;
}

export function collection(d: Draft<FloorPlanProject> | FloorPlanProject, kind: SelKind): { id: string }[] {
  switch (kind) {
    case 'room':
      return d.rooms;
    case 'wall':
      return d.walls;
    case 'opening':
      return d.openings;
    case 'item':
      return d.items;
    case 'note':
      return d.notes;
    case 'dim':
      return d.dimensions;
  }
}

/* ---------------- flooring layout cache ---------------- */

const layoutCache = new WeakMap<Room, { mat: FlooringMaterial; layout: FlooringLayout }>();

export function roomLayoutCached(room: Room, p: FloorPlanProject): FlooringLayout | null {
  if (!room.flooring) return null;
  const mat = p.materials.find((m) => m.id === room.flooring!.materialId);
  if (!mat) return null;
  const c = layoutCache.get(room);
  if (c && c.mat === mat) return c.layout;
  const layout = layoutFlooring(room.points, mat, room.flooring);
  layoutCache.set(room, { mat, layout });
  return layout;
}

export function layoutMap(p: FloorPlanProject): Map<string, FlooringLayout> {
  const m = new Map<string, FlooringLayout>();
  for (const r of p.rooms) {
    const l = roomLayoutCached(r, p);
    if (l) m.set(r.id, l);
  }
  return m;
}

export function selectedItems(p: FloorPlanProject, sel: Sel[]): Item[] {
  return sel.filter((s) => s.kind === 'item').map((s) => p.items.find((i) => i.id === s.id)!).filter(Boolean);
}
