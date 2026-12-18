'use client';

import type { Vec3, WoodPart } from '@/lib/model';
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
