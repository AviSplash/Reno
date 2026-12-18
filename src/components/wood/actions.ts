'use client';

import type { Vec3, WoodPart, WoodStock } from '@/lib/model';
import { projectBounds } from '@/lib/wood';
import { uid } from '@/lib/id';
import { useWood, type Axis } from './store';

const st = () => useWood.getState();

export function addPart(stockId: string, name?: string) {
  const s = st();
  const p = s.project!;
  const stock = p.stock.find((x) => x.id === stockId);
  if (!stock) return;
  const b = projectBounds(p.parts);
  const x = b ? Math.ceil(b.max.x + 6) : 0;
  const part: WoodPart = {
    id: uid(),
    name: name || `${stock.kind === 'sheet' ? 'Panel' : 'Board'} ${p.parts.length + 1}`,
    stockId,
    // boards lie flat, length along X; sheets stand up as a 24" × 24" panel
    size: stock.kind === 'board' ? { x: 24, y: stock.width, z: stock.thickness } : { x: 24, y: stock.thickness, z: 24 },
    pos: { x, y: 0, z: 0 },
    rot: { x: 0, y: 0, z: 0 },
  };
  s.mutate((d) => void d.parts.push(part));
  s.select(part.id);
  return part.id;
}

function editableSel(): string[] {
  const s = st();
  return s.sel.filter((id) => {
    const part = s.project!.parts.find((p) => p.id === id);
    return part && !part.locked;
  });
}

export function deleteSel(): number {
  const ids = editableSel();
  if (!ids.length) return 0;
  st().mutate((d) => void (d.parts = d.parts.filter((p) => !ids.includes(p.id))));
  st().select(st().sel.filter((id) => !ids.includes(id)));
  return ids.length;
}

export function duplicateSel(offset?: Partial<Vec3>): string[] {
  const s = st();
  const src = s.project!.parts.filter((p) => s.sel.includes(p.id));
  if (!src.length) return [];
  const b = projectBounds(src)!;
  const off = { x: offset?.x ?? Math.ceil(b.max.x - b.min.x + 2), y: offset?.y ?? 0, z: offset?.z ?? 0 };
  const ids: string[] = [];
  s.mutate((d) => {
    for (const p of src) {
      const n: WoodPart = JSON.parse(JSON.stringify(p));
      n.id = uid();
      n.locked = false;
      n.pos = { x: p.pos.x + off.x, y: p.pos.y + off.y, z: p.pos.z + off.z };
      d.parts.push(n);
      ids.push(n.id);
    }
  });
  s.select(ids);
  return ids;
}

export function nudgeSel(axis: Axis, delta: number) {
  const ids = editableSel();
  if (!ids.length) return;
  st().mutate((d) => {
    for (const p of d.parts) if (ids.includes(p.id)) p.pos[axis] += delta;
  });
}

export function toggleLockSel(): 'locked' | 'unlocked' | null {
  const s = st();
  const parts = s.project!.parts.filter((p) => s.sel.includes(p.id));
  if (!parts.length) return null;
  const lock = !parts.every((p) => p.locked);
  s.mutate((d) => {
    for (const p of d.parts) if (s.sel.includes(p.id)) p.locked = lock;
  });
  return lock ? 'locked' : 'unlocked';
}

/** Copies of the selected part spaced evenly along an axis (slats, shelves, legs). */
export function arrayPart(id: string, count: number, axis: Axis, spacing: number) {
  const s = st();
  const src = s.project!.parts.find((p) => p.id === id);
  if (!src || count < 2) return;
  const ids = [id];
  s.mutate((d) => {
    for (let i = 1; i < count; i++) {
      const n: WoodPart = JSON.parse(JSON.stringify(src));
      n.id = uid();
      n.name = src.name.replace(/\s*\d+$/, '') + ` ${i + 1}`;
      n.locked = false;
      n.pos = { ...src.pos, [axis]: src.pos[axis] + i * spacing };
      d.parts.push(n);
      ids.push(n.id);
    }
    const first = d.parts.find((p) => p.id === id)!;
    if (!/\d+$/.test(first.name)) first.name = `${first.name} 1`;
  });
  s.select(ids);
}

/** Mirror copy across the centre of the whole project along an axis. */
export function mirrorCopy(id: string, axis: Axis) {
  const s = st();
  const p = s.project!;
  const src = p.parts.find((x) => x.id === id);
  const b = projectBounds(p.parts);
  if (!src || !b) return;
  const c = (b.min[axis] + b.max[axis]) / 2;
  const n: WoodPart = JSON.parse(JSON.stringify(src));
  n.id = uid();
  n.locked = false;
  n.pos = { ...src.pos, [axis]: 2 * c - (src.pos[axis] + src.size[axis]) };
  n.name = /left/i.test(src.name) ? src.name.replace(/left/i, 'Right') : /right/i.test(src.name) ? src.name.replace(/right/i, 'Left') : `${src.name} (mirror)`;
  s.mutate((d) => void d.parts.push(n));
  s.select(n.id);
}

/** Turn a part so its thickness runs along the given axis, keeping its centre. */
export function orientThickness(id: string, axis: Axis) {
  st().mutate((d) => {
    const p = d.parts.find((x) => x.id === id);
    if (!p) return;
    const dims = [p.size.x, p.size.y, p.size.z].sort((a, b) => a - b); // t, w, l
    const c = { x: p.pos.x + p.size.x / 2, y: p.pos.y + p.size.y / 2, z: p.pos.z + p.size.z / 2 };
    const others = (['x', 'y', 'z'] as Axis[]).filter((a) => a !== axis);
    // keep the length on whichever remaining axis already had the longer side
    const longFirst = p.size[others[0]] >= p.size[others[1]];
    const size = { x: 0, y: 0, z: 0 };
    size[axis] = dims[0];
    size[others[0]] = longFirst ? dims[2] : dims[1];
    size[others[1]] = longFirst ? dims[1] : dims[2];
    p.size = size;
    p.pos = { x: c.x - size.x / 2, y: c.y - size.y / 2, z: c.z - size.z / 2 };
    p.rot = { x: 0, y: 0, z: 0 };
  });
}

export function selectAllParts() {
  const s = st();
  s.select(s.project!.parts.filter((p) => !p.hidden).map((p) => p.id));
}

/* ---------------- clipboard (Ctrl/Cmd + C, X, V) ---------------- */

interface WoodClip {
  from: string; // project id the parts were copied from
  parts: WoodPart[];
  stock: WoodStock[];
}

const CLIP_KEY = 'reno:wood-clipboard';
let clip: WoodClip | null = null;
let pasteCount = 0;

function readClip(): WoodClip | null {
  try {
    const raw = localStorage.getItem(CLIP_KEY); // shared with other tabs and projects
    if (raw) return JSON.parse(raw) as WoodClip;
  } catch {
    /* private mode or bad data */
  }
  return clip;
}

/** Copies the selected parts (and the stock they're cut from). Returns how many. */
export function copySel(): number {
  const s = st();
  const p = s.project!;
  const parts = p.parts.filter((x) => s.sel.includes(x.id));
  if (!parts.length) return 0;
  const stockIds = new Set(parts.map((x) => x.stockId));
  clip = { from: p.id, parts: JSON.parse(JSON.stringify(parts)), stock: JSON.parse(JSON.stringify(p.stock.filter((x) => stockIds.has(x.id)))) };
  pasteCount = 0;
  try {
    localStorage.setItem(CLIP_KEY, JSON.stringify(clip));
  } catch {
    /* clipboard still works in this tab */
  }
  return parts.length;
}

/** Copies, then deletes the unlocked selected parts. Returns how many were cut. */
export function cutSel(): number {
  if (!copySel()) return 0;
  return deleteSel();
}

/**
 * Pastes the copied parts. In the same project each paste steps to the right of the last;
 * in another project they go to the right of what's already there. Stock the target
 * project lacks is added to it.
 */
export function pasteClipboard(): string[] {
  const c = readClip();
  const s = st();
  const p = s.project!;
  if (!c || !c.parts.length) return [];
  const src = projectBounds(c.parts)!;
  let off = { x: 0, y: 0, z: 0 };
  if (c.from === p.id) {
    pasteCount += 1;
    off.x = Math.ceil(src.max.x - src.min.x + 2) * pasteCount;
  } else {
    const b = projectBounds(p.parts);
    if (b) off = { x: Math.ceil(b.max.x + 6 - src.min.x), y: 0, z: 0 };
  }
  const ids: string[] = [];
  s.mutate((d) => {
    // match stock by id, then by identical size and kind; otherwise bring it along
    const stockMap = new Map<string, string>();
    for (const cs of c.stock) {
      const same =
        d.stock.find((x) => x.id === cs.id) ??
        d.stock.find((x) => x.kind === cs.kind && x.thickness === cs.thickness && x.width === cs.width && x.length === cs.length && x.name === cs.name);
      if (same) stockMap.set(cs.id, same.id);
      else {
        const n: WoodStock = { ...JSON.parse(JSON.stringify(cs)), id: d.stock.some((x) => x.id === cs.id) ? uid() : cs.id };
        d.stock.push(n);
        stockMap.set(cs.id, n.id);
      }
    }
    for (const part of c.parts) {
      const n: WoodPart = JSON.parse(JSON.stringify(part));
      n.id = uid();
      n.locked = false;
      n.hidden = false;
      n.stockId = stockMap.get(part.stockId) ?? part.stockId;
      n.pos = { x: part.pos.x + off.x, y: part.pos.y + off.y, z: part.pos.z + off.z };
      d.parts.push(n);
      ids.push(n.id);
    }
  });
  s.select(ids);
  return ids;
}
