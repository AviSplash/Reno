'use client';

import type { Draft } from 'immer';
import type { Dimension, FloorPlanProject, Item, Note, Opening, Room, Vec, Wall } from '@/lib/model';
import { add, bbox, rotate } from '@/lib/geometry';
import { uid } from '@/lib/id';
import { collection, findEl, isLocked, usePlan, type Sel } from './store';

const st = () => usePlan.getState();

/** Selected elements that may be changed (locked ones are skipped). */
function editable(p: FloorPlanProject, sel: Sel[]): Sel[] {
  return sel.filter((s) => !isLocked(p, s) && findEl(p, s));
}

export function deleteSelection(): number {
  const s = st();
  const p = s.project;
  if (!p) return 0;
  const del = editable(p, s.sel);
  if (!del.length) return 0;
  const ids = new Set(del.map((x) => `${x.kind}:${x.id}`));
  s.mutate((d) => {
    d.rooms = d.rooms.filter((x) => !ids.has(`room:${x.id}`));
    d.walls = d.walls.filter((x) => !ids.has(`wall:${x.id}`));
    d.items = d.items.filter((x) => !ids.has(`item:${x.id}`));
    d.notes = d.notes.filter((x) => !ids.has(`note:${x.id}`));
    d.dimensions = d.dimensions.filter((x) => !ids.has(`dim:${x.id}`));
    // openings go with their room/wall
    d.openings = d.openings.filter((o) => !ids.has(`opening:${o.id}`) && !ids.has(`${o.host.kind}:${o.host.id}`));
  });
  s.select(s.sel.filter((x) => !ids.has(`${x.kind}:${x.id}`)));
  return del.length;
}

/* ---------------- copy / paste / duplicate ---------------- */

interface Clip {
  rooms: Room[];
  walls: Wall[];
  openings: Opening[];
  items: Item[];
  notes: Note[];
  dimensions: Dimension[];
}

let clipboard: Clip | null = null;
let pasteCount = 0;

function gather(p: FloorPlanProject, sel: Sel[]): Clip {
  const has = (k: Sel['kind'], id: string) => sel.some((x) => x.kind === k && x.id === id);
  const rooms = p.rooms.filter((r) => has('room', r.id));
  const walls = p.walls.filter((w) => has('wall', w.id));
  const hostIds = new Set([...rooms.map((r) => r.id), ...walls.map((w) => w.id)]);
  return {
    rooms,
    walls,
    openings: p.openings.filter((o) => hostIds.has(o.host.id)),
    items: p.items.filter((i) => has('item', i.id)),
    notes: p.notes.filter((n) => has('note', n.id)),
    dimensions: p.dimensions.filter((dm) => has('dim', dm.id)),
  };
}

function insertClip(c: Clip, offset: Vec): Sel[] {
  const s = st();
  const out: Sel[] = [];
  const idMap = new Map<string, string>();
  const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
  const mv = (v: Vec) => add(v, offset);
  s.mutate((d) => {
    for (const r of c.rooms) {
      const n = copy(r);
      n.id = uid();
      idMap.set(r.id, n.id);
      n.points = n.points.map(mv);
      n.locked = false;
      n.name = `${r.name} copy`;
      d.rooms.push(n);
      out.push({ kind: 'room', id: n.id });
    }
    for (const w of c.walls) {
      const n = copy(w);
      n.id = uid();
      idMap.set(w.id, n.id);
      n.a = mv(n.a);
      n.b = mv(n.b);
      n.locked = false;
      d.walls.push(n);
      out.push({ kind: 'wall', id: n.id });
    }
    for (const o of c.openings) {
      const host = idMap.get(o.host.id);
      if (!host) continue;
      const n = copy(o);
      n.id = uid();
      n.host = { ...n.host, id: host };
      d.openings.push(n);
    }
    for (const it of c.items) {
      const n = copy(it);
      n.id = uid();
      n.x += offset.x;
      n.y += offset.y;
      n.locked = false;
      d.items.push(n);
      out.push({ kind: 'item', id: n.id });
    }
    for (const nt of c.notes) {
      const n = copy(nt);
      n.id = uid();
      n.x += offset.x;
      n.y += offset.y;
      n.locked = false;
      d.notes.push(n);
      out.push({ kind: 'note', id: n.id });
    }
    for (const dm of c.dimensions) {
      const n = copy(dm);
      n.id = uid();
      n.a = mv(n.a);
      n.b = mv(n.b);
      n.locked = false;
      d.dimensions.push(n);
      out.push({ kind: 'dim', id: n.id });
    }
  });
  s.select(out);
  return out;
}

function clipSize(c: Clip) {
  return c.rooms.length + c.walls.length + c.items.length + c.notes.length + c.dimensions.length;
}

export function copySelection(): number {
  const s = st();
  if (!s.project) return 0;
  clipboard = JSON.parse(JSON.stringify(gather(s.project, s.sel)));
  pasteCount = 0;
  return clipSize(clipboard!);
}

export function pasteClipboard(): number {
  if (!clipboard || !clipSize(clipboard)) return 0;
  pasteCount++;
  const step = 12 * pasteCount;
  insertClip(clipboard, { x: step, y: step });
  return clipSize(clipboard);
}

export function duplicateSelection(): number {
  const s = st();
  if (!s.project) return 0;
  const c = gather(s.project, s.sel);
  if (!clipSize(c)) return 0;
  // rooms are offset by their own width so the copy sits next to the original
  let off: Vec = { x: 12, y: 12 };
  if (c.rooms.length && !c.items.length) {
    const b = bbox(c.rooms.flatMap((r) => r.points));
    off = { x: b.maxX - b.minX, y: 0 };
  }
  insertClip(c, off);
  return clipSize(c);
}

/* ---------------- transform ---------------- */

export function nudgeSelection(dx: number, dy: number) {
  const s = st();
  const p = s.project;
  if (!p) return;
  const list = editable(p, s.sel);
  if (!list.length) return;
  s.mutate((d) => {
    for (const x of list) moveEl(d, x, { x: dx, y: dy });
  });
}

export function moveEl(d: Draft<FloorPlanProject>, s: Sel, delta: Vec) {
  const el = collection(d, s.kind).find((e) => e.id === s.id) as unknown;
  if (!el) return;
  switch (s.kind) {
    case 'room':
      (el as Room).points = (el as Room).points.map((p) => add(p, delta));
      break;
    case 'wall':
    case 'dim':
      (el as Wall).a = add((el as Wall).a, delta);
      (el as Wall).b = add((el as Wall).b, delta);
      break;
    case 'item':
    case 'note':
      (el as Item).x += delta.x;
      (el as Item).y += delta.y;
      break;
  }
}

export function rotateSelection(deg: number) {
  const s = st();
  const p = s.project;
  if (!p) return;
  const list = editable(p, s.sel);
  if (!list.length) return;
  s.mutate((d) => {
    for (const x of list) {
      if (x.kind === 'item') {
        const it = d.items.find((i) => i.id === x.id)!;
        it.rotation = (((it.rotation + deg) % 360) + 360) % 360;
      } else if (x.kind === 'room') {
        const r = d.rooms.find((i) => i.id === x.id)!;
        const b = bbox(r.points);
        const c = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
        r.points = r.points.map((pt) => {
          const q = rotate(pt, deg, c);
          return { x: Math.round(q.x * 1000) / 1000, y: Math.round(q.y * 1000) / 1000 };
        });
        if (r.flooring) r.flooring.angle = (((r.flooring.angle + deg) % 360) + 360) % 360;
      } else if (x.kind === 'wall') {
        const w = d.walls.find((i) => i.id === x.id)!;
        const c = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
        w.a = rotate(w.a, deg, c);
        w.b = rotate(w.b, deg, c);
      }
    }
  });
}

/** Lock everything selected, or unlock if it is all locked already. */
export function toggleLockSelection(): 'locked' | 'unlocked' | null {
  const s = st();
  const p = s.project;
  if (!p || !s.sel.length) return null;
  const els = s.sel.map((x) => findEl(p, x) as { locked?: boolean } | undefined).filter(Boolean);
  const lock = !els.every((e) => e!.locked);
  s.mutate((d) => {
    for (const x of s.sel) {
      const el = collection(d, x.kind).find((e) => e.id === x.id) as { locked?: boolean } | undefined;
      if (el) el.locked = lock;
    }
  });
  return lock ? 'locked' : 'unlocked';
}

export function selectAll() {
  const s = st();
  const p = s.project;
  if (!p) return;
  const out: Sel[] = [];
  for (const r of p.rooms) if (!r.hidden) out.push({ kind: 'room', id: r.id });
  for (const w of p.walls) if (!w.hidden) out.push({ kind: 'wall', id: w.id });
  for (const i of p.items) if (!i.hidden) out.push({ kind: 'item', id: i.id });
  for (const n of p.notes) if (!n.hidden) out.push({ kind: 'note', id: n.id });
  for (const dm of p.dimensions) if (!dm.hidden) out.push({ kind: 'dim', id: dm.id });
  s.select(out);
}

/** Move an item to the start (drawn first, underneath) or the end of the list. */
export function reorderItem(id: string, where: 'front' | 'back') {
  st().mutate((d) => {
    const i = d.items.findIndex((x) => x.id === id);
    if (i < 0) return;
    const [it] = d.items.splice(i, 1);
    if (where === 'front') d.items.push(it);
    else d.items.unshift(it);
  });
}
