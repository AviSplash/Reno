import type { FlooringMaterial, FlooringPlan, PatternId, Vec } from './model';
import { bbox, clipToRect, mergeIntervals, offsetPolygon, polygonArea, rotate, scanline } from './geometry';
import { SQIN_PER_SQFT } from './units';

export const KERF = 0.125;
const TINY = 1e-6;

export interface Piece {
  /** piece rectangle in pattern coordinates (u along the length, v across) */
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  kind: 'full' | 'cut';
  n: number;
  row: number;
  /** size actually needed inside the room (after cutting) */
  needU: number;
  needV: number;
  fromOffcut?: boolean;
}

export interface RowPiece {
  len: number;
  cut: boolean;
  fromOffcut: boolean;
}

export interface RowInfo {
  row: number;
  /** width of the row inside the room; less than the plank width means the row is ripped */
  width: number;
  ripped: boolean;
  pieces: RowPiece[];
}

export interface FlooringLayout {
  angle: number;
  /** world-space polygon the pieces are clipped to (room minus expansion gap) */
  clip: Vec[];
  pieces: Piece[];
  rows: RowInfo[];
  fullCount: number;
  cutCount: number;
  /** pieces that have to come out of the box (after reusing offcuts) */
  newPieces: number;
  offcutsUsed: number;
  areaSqIn: number;
  roomAreaSqIn: number;
  firstRowWidth: number | null;
  lastRowWidth: number | null;
  /** sheet goods: total length of strips to buy */
  sheetLength?: number;
  warnings: string[];
}

export const PATTERNS: { id: PatternId; label: string; types: FlooringMaterial['type'][]; hint: string }[] = [
  {
    id: 'stagger',
    label: 'Staggered (offcut starts next row)',
    types: ['plank'],
    hint: 'How LVP/laminate is usually installed: the cut-off from the end of one row starts the next row.',
  },
  { id: 'brick', label: 'Brick / 1/2 offset', types: ['plank', 'tile'], hint: 'Every other row shifted by half a piece.' },
  { id: 'third', label: '1/3 offset', types: ['plank', 'tile'], hint: 'Rows shifted by a third. Recommended for tiles longer than 18".' },
  { id: 'stack', label: 'Straight / stacked grid', types: ['plank', 'tile', 'sheet'], hint: 'Joints line up in both directions.' },
  { id: 'herringbone', label: 'Herringbone', types: ['plank', 'tile'], hint: 'Zig-zag of alternating pieces. Set angle 45° to run it along the room.' },
];

export function defaultPlan(mat: FlooringMaterial): FlooringPlan {
  return {
    materialId: mat.id,
    pattern: mat.type === 'plank' ? 'stagger' : mat.type === 'sheet' ? 'stack' : 'stack',
    angle: 0,
    offsetU: 0,
    offsetV: 0,
    gap: mat.type === 'plank' ? 0.25 : mat.type === 'tile' ? 0.25 : 0,
    minStagger: mat.type === 'plank' ? 6 : 0,
    minPiece: mat.type === 'plank' ? 8 : 2,
    balanceRows: true,
    showNumbers: false,
  };
}

/** Row origin so the first and last rows come out equally wide (and never a sliver). */
function balancedStart(min: number, max: number, pitch: number): number {
  const span = max - min;
  const r = span - Math.floor(span / pitch + TINY) * pitch;
  if (r < 1e-4 || pitch - r < 1e-4) return min;
  return min - (pitch - r) / 2;
}

function clippedArea(poly: Vec[], u0: number, v0: number, u1: number, v1: number) {
  const c = clipToRect(poly, u0, v0, u1, v1);
  if (c.length < 3) return { area: 0, ext: null as null | { du: number; dv: number } };
  const b = bbox(c);
  return { area: polygonArea(c), ext: { du: b.maxX - b.minX, dv: b.maxY - b.minY } };
}

/** u-intervals that a strip [va, vb] needs covered. */
function stripIntervals(poly: Vec[], va: number, vb: number): [number, number][] {
  const d = Math.min(0.01, (vb - va) / 100);
  const ys = [va + d, vb - d, (va + vb) / 2];
  for (const p of poly) if (p.y > va && p.y < vb) ys.push(p.y - d, p.y + d);
  const all: [number, number][] = [];
  for (const y of ys) all.push(...scanline(poly, y));
  return mergeIntervals(all, 1e-4);
}

class OffcutPool {
  private items: number[] = [];
  constructor(private readonly min: number) {}
  add(len: number) {
    if (len >= this.min - TINY) this.items.push(len);
  }
  /** candidates, most recent first */
  list(): number[] {
    return this.items.slice().reverse();
  }
  take(len: number) {
    const i = this.items.lastIndexOf(len);
    if (i >= 0) this.items.splice(i, 1);
  }
  /** smallest offcut that is at least `need` long */
  bestFit(need: number): number | null {
    let best: number | null = null;
    for (const o of this.items) if (o >= need - TINY && (best === null || o < best)) best = o;
    return best;
  }
}

export function layoutFlooring(room: Vec[], mat: FlooringMaterial, plan: FlooringPlan): FlooringLayout {
  const warnings: string[] = [];
  const roomAreaSqIn = polygonArea(room);
  const clip = plan.gap > 0 ? offsetPolygon(room, plan.gap) : room.slice();
  const empty: FlooringLayout = {
    angle: plan.angle,
    clip,
    pieces: [],
    rows: [],
    fullCount: 0,
    cutCount: 0,
    newPieces: 0,
    offcutsUsed: 0,
    areaSqIn: 0,
    roomAreaSqIn,
    firstRowWidth: null,
    lastRowWidth: null,
    warnings,
  };
  if (room.length < 3 || !(mat.length > 0) || !(mat.width > 0)) return empty;

  const poly = clip.map((p) => rotate(p, -plan.angle));
  const areaSqIn = polygonArea(poly);
  const bb = bbox(poly);
  const pattern: PatternId = mat.type === 'sheet' ? 'stack' : plan.pattern;
  const L = mat.length;
  const W = mat.width;
  const g = mat.type === 'sheet' ? 0 : Math.max(0, mat.grout || 0);
  const pu = L + g;
  const pv = W + g;

  // Guard against absurd piece counts (e.g. tiny mosaic tiles in a huge room).
  const estimate = ((bb.maxX - bb.minX) / pu + 2) * ((bb.maxY - bb.minY) / pv + 2) * (pattern === 'herringbone' ? 2 : 1);
  if (estimate > 60000) {
    warnings.push('Too many pieces to draw. Use larger pieces or a smaller room.');
    return { ...empty, areaSqIn };
  }

  if (mat.type === 'sheet') return layoutSheet(poly, clip, mat, plan, areaSqIn, roomAreaSqIn, warnings);
  if (pattern === 'stagger') return layoutStagger(poly, clip, mat, plan, areaSqIn, roomAreaSqIn, warnings);
  if (pattern === 'herringbone') return layoutHerringbone(poly, clip, mat, plan, areaSqIn, roomAreaSqIn, warnings);

  // Grid-like patterns: stack, brick, third.
  const originV = (plan.balanceRows ? balancedStart(bb.minY, bb.maxY, pv) : bb.minY) + plan.offsetV;
  const originU =
    (plan.balanceRows && pattern === 'stack' ? balancedStart(bb.minX, bb.maxX, pu) : bb.minX) + plan.offsetU;
  const k = pattern === 'brick' ? 2 : pattern === 'third' ? 3 : 1;
  const j0 = Math.floor((bb.minY - originV) / pv) - 1;
  const j1 = Math.ceil((bb.maxY - originV) / pv) + 1;
  const pieces: Piece[] = [];
  const pool = new OffcutPool(Math.max(plan.minPiece, 1));
  let n = 0;
  let row = 0;
  let newPieces = 0;
  let offcutsUsed = 0;
  const rowWidths: number[] = [];
  for (let j = j0; j <= j1; j++) {
    const v0 = originV + j * pv;
    const v1 = v0 + W;
    if (v1 <= bb.minY + TINY || v0 >= bb.maxY - TINY) continue;
    const shift = k > 1 ? ((((j % k) + k) % k) * pu) / k : 0;
    const base = originU + shift;
    const i0 = Math.floor((bb.minX - base) / pu) - 1;
    const i1 = Math.ceil((bb.maxX - base) / pu) + 1;
    let rowHas = false;
    let rowMaxV = 0;
    for (let i = i0; i <= i1; i++) {
      const u0 = base + i * pu;
      const u1 = u0 + L;
      const { area, ext } = clippedArea(poly, u0, v0, u1, v1);
      if (area < 0.01 || !ext) continue;
      if (!rowHas) row++;
      rowHas = true;
      rowMaxV = Math.max(rowMaxV, ext.dv);
      const full = area >= L * W * (1 - 1e-4);
      let fromOffcut = false;
      if (full) newPieces++;
      else {
        // A cut along the length only leaves a usable offcut.
        const lengthCut = ext.dv >= W - 1e-3;
        const fit = lengthCut ? pool.bestFit(ext.du) : null;
        if (fit !== null) {
          pool.take(fit);
          pool.add(fit - ext.du - KERF);
          fromOffcut = true;
          offcutsUsed++;
        } else {
          newPieces++;
          if (lengthCut) pool.add(L - ext.du - KERF);
        }
      }
      pieces.push({
        u0,
        v0,
        u1,
        v1,
        kind: full ? 'full' : 'cut',
        n: ++n,
        row,
        needU: ext.du,
        needV: ext.dv,
        fromOffcut,
      });
    }
    if (rowHas) rowWidths.push(rowMaxV);
  }
  const fullCount = pieces.filter((p) => p.kind === 'full').length;
  const result: FlooringLayout = {
    angle: plan.angle,
    clip,
    pieces,
    rows: [],
    fullCount,
    cutCount: pieces.length - fullCount,
    newPieces,
    offcutsUsed,
    areaSqIn,
    roomAreaSqIn,
    firstRowWidth: rowWidths.length ? rowWidths[0] : null,
    lastRowWidth: rowWidths.length ? rowWidths[rowWidths.length - 1] : null,
    warnings,
  };
  addRowWarnings(result, W);
  return result;
}

function addRowWarnings(r: FlooringLayout, W: number) {
  const check = (w: number | null, which: string) => {
    if (w !== null && w < W / 3 - 1e-3 && w > 0.01)
      r.warnings.push(
        `${which} row is only ${w.toFixed(2)}" wide (less than 1/3 of a piece). Turn on "Balance first/last rows" or shift the layout.`,
      );
  };
  check(r.firstRowWidth, 'First');
  if (r.rows.length !== 1) check(r.lastRowWidth, 'Last');
}

/* ------------------------------------------------------------------ */
/* Staggered plank layout with real offcut reuse                       */
/* ------------------------------------------------------------------ */

function layoutStagger(
  poly: Vec[],
  clip: Vec[],
  mat: FlooringMaterial,
  plan: FlooringPlan,
  areaSqIn: number,
  roomAreaSqIn: number,
  warnings: string[],
): FlooringLayout {
  const bb = bbox(poly);
  const L = mat.length;
  const W = mat.width;
  const g = Math.max(0, mat.grout || 0);
  const pv = W + g;
  const minPiece = Math.max(0, Math.min(plan.minPiece, L / 2));
  const minStagger = Math.max(0, plan.minStagger);
  const originV = (plan.balanceRows ? balancedStart(bb.minY, bb.maxY, pv) : bb.minY) + plan.offsetV;
  const j0 = Math.floor((bb.minY - originV) / pv) - 1;
  const j1 = Math.ceil((bb.maxY - originV) / pv) + 1;

  const pool = new OffcutPool(Math.max(minPiece, 1));
  const pieces: Piece[] = [];
  const rows: RowInfo[] = [];
  let prevJoints: number[] = [];
  let newPieces = 0;
  let offcutsUsed = 0;
  let n = 0;
  let row = 0;
  let staggerProblems = 0;

  const staggerOk = (joints: number[], minDist: number) => {
    let worst = Infinity;
    for (const j of joints) for (const p of prevJoints) worst = Math.min(worst, Math.abs(j - p));
    return { ok: worst >= minDist - 1e-6, worst };
  };

  for (let j = j0; j <= j1; j++) {
    const va = originV + j * pv;
    const vb = va + W;
    if (vb <= bb.minY + TINY || va >= bb.maxY - TINY) continue;
    const intervals = stripIntervals(poly, va, vb);
    if (!intervals.length) continue;
    row++;
    const stripClip = clipToRect(poly, bb.minX - 1, va, bb.maxX + 1, vb);
    const sb = stripClip.length >= 3 ? bbox(stripClip) : { minY: va, maxY: vb };
    const rowWidth = Math.min(W, sb.maxY - sb.minY);
    const ripped = rowWidth < W - 1e-3;
    const info: RowInfo = { row, width: rowWidth, ripped, pieces: [] };
    const joints: number[] = [];

    const place = (u0: number, length: number, fromOffcut: boolean) => {
      const u1 = u0 + length;
      const { area, ext } = clippedArea(poly, u0, va, u1, vb);
      const isFull = Math.abs(length - L) < 1e-6 && area >= L * W * (1 - 1e-4);
      pieces.push({
        u0,
        v0: va,
        u1,
        v1: vb,
        kind: isFull ? 'full' : 'cut',
        n: ++n,
        row,
        needU: ext ? ext.du : length,
        needV: ext ? ext.dv : rowWidth,
        fromOffcut,
      });
      info.pieces.push({ len: length, cut: !isFull, fromOffcut });
    };

    /** take a piece of the given length from the pool or a new plank */
    const takePiece = (length: number, preferOffcut: number | null): boolean => {
      if (preferOffcut !== null) {
        pool.take(preferOffcut);
        pool.add(preferOffcut - length - KERF);
        offcutsUsed++;
        return true;
      }
      if (length < L - 1e-6) {
        const fit = pool.bestFit(length);
        if (fit !== null) {
          pool.take(fit);
          pool.add(fit - length - KERF);
          offcutsUsed++;
          return true;
        }
      }
      newPieces++;
      if (length < L - 1e-6) pool.add(L - length - KERF);
      return false;
    };

    for (const [a, b] of intervals) {
      const span = b - a;
      if (span <= L + 1e-6) {
        const fromOff = takePiece(Math.min(span, L), null);
        place(a, Math.min(span, L), fromOff);
        continue;
      }
      // Pick the first piece length.
      type Cand = { f: number; offcut: number | null };
      const cands: Cand[] = [];
      for (const o of pool.list()) if (o >= minPiece - 1e-6 && o < span) cands.push({ f: o, offcut: o });
      cands.push({ f: L, offcut: null });
      const step = Math.max(0.5, L / 32);
      for (let f = L - step; f >= minPiece - 1e-6; f -= step) cands.push({ f, offcut: null });

      const evaluate = (f: number) => {
        const js: number[] = [];
        let pos = a + f;
        while (pos < b - 1e-6) {
          js.push(pos);
          pos += L;
        }
        const last = b - js[js.length - 1];
        const lastOk = last >= minPiece - 1e-6 || last < 1e-6;
        return { js, last, lastOk, ...staggerOk(js, minStagger) };
      };
      let chosen: (Cand & ReturnType<typeof evaluate>) | null = null;
      let fallback: (Cand & ReturnType<typeof evaluate>) | null = null;
      for (const c of cands) {
        const e = evaluate(c.f);
        if (!e.lastOk) continue;
        if (e.ok) {
          chosen = { ...c, ...e };
          break;
        }
        if (!fallback || e.worst > fallback.worst) fallback = { ...c, ...e };
      }
      if (!chosen) {
        chosen = fallback ?? { f: L, offcut: null, ...evaluate(L) };
        if (prevJoints.length) staggerProblems++;
      }
      // Lay the row.
      let pos = a;
      const firstFromOff = takePiece(chosen.f, chosen.offcut);
      place(pos, chosen.f, firstFromOff);
      pos += chosen.f;
      while (b - pos > L + 1e-6) {
        newPieces++;
        place(pos, L, false);
        pos += L;
      }
      const last = b - pos;
      if (last > 1e-6) {
        const fromOff = takePiece(last, null);
        place(pos, last, fromOff);
      }
      joints.push(...chosen.js);
    }
    prevJoints = joints;
    rows.push(info);
  }

  if (staggerProblems)
    warnings.push(
      `${staggerProblems} row(s) could not keep end joints ${minStagger}" apart from the row before. Try a smaller minimum stagger or shift the layout.`,
    );
  const fullCount = pieces.filter((p) => p.kind === 'full').length;
  const result: FlooringLayout = {
    angle: plan.angle,
    clip,
    pieces,
    rows,
    fullCount,
    cutCount: pieces.length - fullCount,
    newPieces,
    offcutsUsed,
    areaSqIn,
    roomAreaSqIn,
    firstRowWidth: rows.length ? rows[0].width : null,
    lastRowWidth: rows.length ? rows[rows.length - 1].width : null,
    warnings,
  };
  addRowWarnings(result, W);
  return result;
}

/* ------------------------------------------------------------------ */
/* Herringbone                                                         */
/* ------------------------------------------------------------------ */

/**
 * Herringbone lattice: translations (W,W) and (L,-L). Each cell has a horizontal
 * piece at the lattice point and a vertical one at +(L, W-L).
 */
export function herringboneRects(L: number, W: number, g: number, x0: number, y0: number, x1: number, y1: number, ox: number, oy: number) {
  const Lp = L + g;
  const Wp = W + g;
  const corners = [
    [x0 - ox, y0 - oy],
    [x1 - ox, y0 - oy],
    [x0 - ox, y1 - oy],
    [x1 - ox, y1 - oy],
  ];
  const as = corners.map(([x, y]) => (x + y) / (2 * Wp));
  const bs = corners.map(([x, y]) => (x - y) / (2 * Lp));
  const pad = Math.ceil(Lp / Wp) + 2;
  const a0 = Math.floor(Math.min(...as)) - pad;
  const a1 = Math.ceil(Math.max(...as)) + pad;
  const b0 = Math.floor(Math.min(...bs)) - 2;
  const b1 = Math.ceil(Math.max(...bs)) + 2;
  const out: { u0: number; v0: number; u1: number; v1: number; vertical: boolean }[] = [];
  for (let b = b0; b <= b1; b++) {
    for (let a = a0; a <= a1; a++) {
      const hx = ox + a * Wp + b * Lp;
      const hy = oy + a * Wp - b * Lp;
      out.push({ u0: hx, v0: hy, u1: hx + L, v1: hy + W, vertical: false });
      const vx = hx + Lp;
      const vy = hy + Wp - Lp;
      out.push({ u0: vx, v0: vy, u1: vx + W, v1: vy + L, vertical: true });
    }
  }
  return out;
}

function layoutHerringbone(
  poly: Vec[],
  clip: Vec[],
  mat: FlooringMaterial,
  plan: FlooringPlan,
  areaSqIn: number,
  roomAreaSqIn: number,
  warnings: string[],
): FlooringLayout {
  const bb = bbox(poly);
  const L = mat.length;
  const W = mat.width;
  const g = Math.max(0, mat.grout || 0);
  const cx = (bb.minX + bb.maxX) / 2 + plan.offsetU;
  const cy = (bb.minY + bb.maxY) / 2 + plan.offsetV;
  const rects = herringboneRects(L, W, g, bb.minX, bb.minY, bb.maxX, bb.maxY, cx, cy);
  const pieces: Piece[] = [];
  let n = 0;
  for (const r of rects) {
    if (r.u1 < bb.minX || r.u0 > bb.maxX || r.v1 < bb.minY || r.v0 > bb.maxY) continue;
    const { area, ext } = clippedArea(poly, r.u0, r.v0, r.u1, r.v1);
    if (area < 0.01 || !ext) continue;
    const full = area >= L * W * (1 - 1e-4);
    pieces.push({
      u0: r.u0,
      v0: r.v0,
      u1: r.u1,
      v1: r.v1,
      kind: full ? 'full' : 'cut',
      n: ++n,
      row: 0,
      needU: r.vertical ? ext.dv : ext.du,
      needV: r.vertical ? ext.du : ext.dv,
    });
  }
  const fullCount = pieces.filter((p) => p.kind === 'full').length;
  if (Math.abs(L / W - Math.round(L / W)) > 1e-6)
    warnings.push('Herringbone looks best when the piece length is a whole multiple of its width.');
  return {
    angle: plan.angle,
    clip,
    pieces,
    rows: [],
    fullCount,
    cutCount: pieces.length - fullCount,
    newPieces: pieces.length,
    offcutsUsed: 0,
    areaSqIn,
    roomAreaSqIn,
    firstRowWidth: null,
    lastRowWidth: null,
    warnings,
  };
}

/* ------------------------------------------------------------------ */
/* Sheet goods (vinyl, carpet): strips of the roll width               */
/* ------------------------------------------------------------------ */

export const SHEET_TRIM_ALLOWANCE = 3; // inches extra at each end of a strip

function layoutSheet(
  poly: Vec[],
  clip: Vec[],
  mat: FlooringMaterial,
  plan: FlooringPlan,
  areaSqIn: number,
  roomAreaSqIn: number,
  warnings: string[],
): FlooringLayout {
  const bb = bbox(poly);
  const W = mat.width;
  const maxLen = mat.length > 0 ? mat.length : Infinity;
  const originV = (plan.balanceRows ? balancedStart(bb.minY, bb.maxY, W) : bb.minY) + plan.offsetV;
  const j0 = Math.floor((bb.minY - originV) / W) - 1;
  const j1 = Math.ceil((bb.maxY - originV) / W) + 1;
  const pieces: Piece[] = [];
  const rows: RowInfo[] = [];
  let n = 0;
  let row = 0;
  let total = 0;
  for (let j = j0; j <= j1; j++) {
    const va = originV + j * W;
    const vb = va + W;
    if (vb <= bb.minY + TINY || va >= bb.maxY - TINY) continue;
    const intervals = stripIntervals(poly, va, vb);
    if (!intervals.length) continue;
    row++;
    const stripClip = clipToRect(poly, bb.minX - 1, va, bb.maxX + 1, vb);
    const sb = stripClip.length >= 3 ? bbox(stripClip) : { minY: va, maxY: vb };
    const width = Math.min(W, sb.maxY - sb.minY);
    const info: RowInfo = { row, width, ripped: width < W - 1e-3, pieces: [] };
    for (const [a, b] of intervals) {
      let pos = a;
      while (pos < b - 1e-6) {
        const l = Math.min(maxLen, b - pos);
        pieces.push({ u0: pos, v0: va, u1: pos + l, v1: vb, kind: 'cut', n: ++n, row, needU: l, needV: width });
        info.pieces.push({ len: l + 2 * SHEET_TRIM_ALLOWANCE, cut: true, fromOffcut: false });
        total += l + 2 * SHEET_TRIM_ALLOWANCE;
        pos += l;
      }
    }
    rows.push(info);
  }
  return {
    angle: plan.angle,
    clip,
    pieces,
    rows,
    fullCount: 0,
    cutCount: pieces.length,
    newPieces: pieces.length,
    offcutsUsed: 0,
    areaSqIn,
    roomAreaSqIn,
    firstRowWidth: rows.length ? rows[0].width : null,
    lastRowWidth: rows.length ? rows[rows.length - 1].width : null,
    sheetLength: total,
    warnings,
  };
}

/* ------------------------------------------------------------------ */
/* Quantities                                                          */
/* ------------------------------------------------------------------ */

export interface FlooringQuantity {
  pieces: number; // counted from the layout
  orderPieces: number; // with overage
  boxes: number;
  pieceSqft: number;
  boxSqft: number;
  purchaseSqft: number;
  cost: number;
  /** quick comparison: area × (1 + 10%) */
  areaEstimatePieces: number;
}

export function flooringQuantity(
  mat: FlooringMaterial,
  pieces: number,
  areaSqIn: number,
  sheetLength?: number,
): FlooringQuantity {
  const pieceSqft = (mat.length * mat.width) / SQIN_PER_SQFT;
  const over = 1 + Math.max(0, mat.overagePct) / 100;
  if (mat.type === 'sheet') {
    const purchaseSqft = (((sheetLength ?? 0) * mat.width) / SQIN_PER_SQFT) * over;
    const price = mat.priceUnit === 'sqft' ? mat.price : mat.price / Math.max(pieceSqft, 1e-9);
    return {
      pieces,
      orderPieces: pieces,
      boxes: 0,
      pieceSqft,
      boxSqft: 0,
      purchaseSqft,
      cost: purchaseSqft * price,
      areaEstimatePieces: 0,
    };
  }
  const orderPieces = Math.ceil(pieces * over - 1e-9);
  const perBox = Math.max(1, Math.round(mat.piecesPerBox || 1));
  const boxes = Math.ceil(orderPieces / perBox - 1e-9);
  const boxSqft = perBox * pieceSqft;
  let cost = 0;
  if (mat.priceUnit === 'box') cost = boxes * mat.price;
  else if (mat.priceUnit === 'sqft') cost = boxes * boxSqft * mat.price;
  else cost = orderPieces * mat.price;
  return {
    pieces,
    orderPieces,
    boxes,
    pieceSqft,
    boxSqft,
    purchaseSqft: boxes * boxSqft,
    cost,
    areaEstimatePieces: Math.ceil((areaSqIn / SQIN_PER_SQFT / Math.max(pieceSqft, 1e-9)) * 1.1),
  };
}

/** Pattern-space → world transform for SVG rendering. */
export function patternTransform(angle: number): string {
  return `rotate(${angle})`;
}
