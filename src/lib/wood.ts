import type { Link, Vec3, WoodPart, WoodProject, WoodStock } from './model';
import { pack1D, pack2D, type Bin1D, type Sheet2D } from './packing';
import { boardFeet } from './units';

export const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** Thickness ≤ width ≤ length of a part. */
export function partDims(p: WoodPart): [number, number, number] {
  const d = [p.size.x, p.size.y, p.size.z].sort((a, b) => a - b);
  return [d[0], d[1], d[2]];
}

export function partCenter(p: WoodPart): Vec3 {
  return v3(p.pos.x + p.size.x / 2, p.pos.y + p.size.y / 2, p.pos.z + p.size.z / 2);
}

function rotX(v: Vec3, deg: number): Vec3 {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return v3(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
}
function rotY(v: Vec3, deg: number): Vec3 {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return v3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
}
function rotZ(v: Vec3, deg: number): Vec3 {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return v3(v.x * c - v.y * s, v.x * s + v.y * c, v.z);
}

export function isAxisAligned(p: WoodPart): boolean {
  return [p.rot.x, p.rot.y, p.rot.z].every((a) => Math.abs((((a % 90) + 90) % 90)) < 1e-6);
}

/** 8 world-space corners of the (possibly rotated) part. */
export function partCorners(p: WoodPart): Vec3[] {
  const c = partCenter(p);
  const hx = p.size.x / 2;
  const hy = p.size.y / 2;
  const hz = p.size.z / 2;
  const out: Vec3[] = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) {
        let q = v3(sx * hx, sy * hy, sz * hz);
        q = rotX(q, p.rot.x);
        q = rotY(q, p.rot.y);
        q = rotZ(q, p.rot.z);
        out.push(v3(q.x + c.x, q.y + c.y, q.z + c.z));
      }
  return out;
}

export interface AABB3 {
  min: Vec3;
  max: Vec3;
}

export function partBounds(p: WoodPart): AABB3 {
  const cs = partCorners(p);
  return {
    min: v3(Math.min(...cs.map((c) => c.x)), Math.min(...cs.map((c) => c.y)), Math.min(...cs.map((c) => c.z))),
    max: v3(Math.max(...cs.map((c) => c.x)), Math.max(...cs.map((c) => c.y)), Math.max(...cs.map((c) => c.z))),
  };
}

export function projectBounds(parts: WoodPart[]): AABB3 | null {
  const visible = parts.filter((p) => !p.hidden);
  if (!visible.length) return null;
  const bs = visible.map(partBounds);
  return {
    min: v3(Math.min(...bs.map((b) => b.min.x)), Math.min(...bs.map((b) => b.min.y)), Math.min(...bs.map((b) => b.min.z))),
    max: v3(Math.max(...bs.map((b) => b.max.x)), Math.max(...bs.map((b) => b.max.y)), Math.max(...bs.map((b) => b.max.z))),
  };
}

/* ------------------------------------------------------------------ */
/* Cut list                                                            */
/* ------------------------------------------------------------------ */

export interface CutListRow {
  key: string;
  stock: WoodStock | undefined;
  names: string[];
  partIds: string[];
  qty: number;
  t: number;
  w: number;
  l: number;
  boardFeet: number;
  notes: string[];
}

const r32 = (n: number) => Math.round(n * 32) / 32;

export function cutList(project: WoodProject): CutListRow[] {
  const stockById = new Map(project.stock.map((s) => [s.id, s]));
  const rows = new Map<string, CutListRow>();
  for (const p of project.parts) {
    if (p.hidden) continue;
    const [t, w, l] = partDims(p);
    const key = `${p.stockId}|${r32(t)}|${r32(w)}|${r32(l)}`;
    const stock = stockById.get(p.stockId);
    let row = rows.get(key);
    if (!row) {
      const notes: string[] = [];
      if (stock) {
        if (t > stock.thickness + 1e-3) notes.push(`thicker than ${stock.name} (glue up)`);
        else if (t < stock.thickness - 1e-3) notes.push(`plane to ${t.toFixed(3)}"`);
        if (stock.kind === 'board') {
          if (w > stock.width + 1e-3) notes.push(`wider than ${stock.name} (glue up)`);
          else if (w < stock.width - 1e-3) notes.push('rip to width');
          if (l > stock.length + 1e-3) notes.push(`longer than ${stock.length}" stock`);
        }
      }
      row = { key, stock, names: [], partIds: [], qty: 0, t, w, l, boardFeet: 0, notes };
      rows.set(key, row);
    }
    row.qty++;
    if (!row.names.includes(p.name)) row.names.push(p.name);
    row.partIds.push(p.id);
    row.boardFeet += boardFeet(t, w, l);
  }
  return [...rows.values()].sort(
    (a, b) => (a.stock?.name ?? '').localeCompare(b.stock?.name ?? '') || b.l - a.l || b.w - a.w,
  );
}

export interface PartRef {
  partId: string;
  name: string;
  t: number;
  w: number;
  l: number;
}

export interface StockPlan {
  stock: WoodStock;
  boards?: Bin1D<PartRef>[];
  sheets?: Sheet2D<PartRef>[];
  count: number;
  cost: number;
  oversize: PartRef[];
  usedPct: number;
}

export function stockPlans(project: WoodProject): StockPlan[] {
  const kerf = project.settings.kerf;
  const plans: StockPlan[] = [];
  for (const stock of project.stock) {
    const parts = project.parts.filter((p) => p.stockId === stock.id && !p.hidden);
    if (!parts.length) continue;
    const refs: PartRef[] = parts.map((p) => {
      const [t, w, l] = partDims(p);
      return { partId: p.id, name: p.name, t, w, l };
    });
    if (stock.kind === 'board') {
      // Pieces wider than the board need several strips glued up: count one strip per board width.
      const items = refs.flatMap((r) => {
        const strips = Math.max(1, Math.ceil(r.w / stock.width - 1e-6));
        return Array.from({ length: strips }, () => ({ length: r.l, ref: r }));
      });
      const res = pack1D(items, stock.length, kerf, false);
      const used = res.bins.reduce((s, b) => s + b.used, 0);
      plans.push({
        stock,
        boards: res.bins,
        count: res.bins.length,
        cost: res.bins.length * stock.price,
        oversize: res.oversize.map((o) => o.ref),
        usedPct: res.bins.length ? (used / (res.bins.length * stock.length)) * 100 : 0,
      });
    } else {
      const parts2 = project.parts.filter((p) => p.stockId === stock.id && !p.hidden);
      const items = refs.map((r, i) => ({ w: r.w, h: r.l, ref: r, canRotate: !parts2[i].grain }));
      const res = pack2D(items, stock.width, stock.length, kerf);
      const used = res.sheets.reduce((s, sh) => s + sh.usedArea, 0);
      plans.push({
        stock,
        sheets: res.sheets,
        count: res.sheets.length,
        cost: res.sheets.length * stock.price,
        oversize: res.oversize,
        usedPct: res.sheets.length ? (used / (res.sheets.length * stock.width * stock.length)) * 100 : 0,
      });
    }
  }
  return plans;
}

export interface WoodLine {
  key: string;
  category: string;
  name: string;
  qty: number;
  unit: string;
  unitPrice: number;
  total: number;
  detail?: string;
  links: Link[];
}

export function woodShoppingList(project: WoodProject, plans = stockPlans(project)): WoodLine[] {
  const lines: WoodLine[] = [];
  for (const p of plans) {
    const isBoard = p.stock.kind === 'board';
    lines.push({
      key: `stock:${p.stock.id}`,
      category: isBoard ? 'Lumber' : 'Sheet goods',
      name: isBoard ? `${p.stock.name} × ${Math.round(p.stock.length / 12)} ft` : `${p.stock.name} ${p.stock.width / 12}×${p.stock.length / 12} ft`,
      qty: p.count,
      unit: isBoard ? 'board' : 'sheet',
      unitPrice: p.stock.price,
      total: p.cost,
      detail: `${p.usedPct.toFixed(0)}% used${p.oversize.length ? ` · ${p.oversize.length} part(s) don't fit` : ''}`,
      links: p.stock.links,
    });
  }
  for (const e of project.extras) {
    lines.push({
      key: `extra:${e.id}`,
      category: e.category || 'Other',
      name: e.name,
      qty: e.qty,
      unit: e.unit,
      unitPrice: e.price,
      total: e.qty * e.price,
      detail: e.notes,
      links: e.links,
    });
  }
  return lines;
}
