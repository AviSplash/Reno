/* Cutting-stock helpers shared by trim (sticks), lumber (boards) and sheet goods. */

export interface Cut1D<T = unknown> {
  length: number;
  ref: T;
}

export interface Bin1D<T = unknown> {
  stockLength: number;
  cuts: { length: number; offset: number; ref: T }[];
  used: number;
  waste: number;
}

export interface Pack1DResult<T = unknown> {
  bins: Bin1D<T>[];
  /** pieces longer than the stock: split into several pieces joined end to end */
  oversize: { ref: T; length: number }[];
}

/**
 * First-fit decreasing. `kerf` is lost between consecutive cuts.
 * Pieces longer than the stock are split into stock-length pieces plus a remainder
 * when splitOversize is true (trim with scarf joints), otherwise reported as oversize.
 */
export function pack1D<T>(
  items: Cut1D<T>[],
  stockLength: number,
  kerf: number,
  splitOversize = true,
): Pack1DResult<T> {
  const oversize: { ref: T; length: number }[] = [];
  const pieces: Cut1D<T>[] = [];
  for (const it of items) {
    if (!(it.length > 0)) continue;
    if (it.length > stockLength + 1e-6) {
      if (!splitOversize) {
        oversize.push({ ref: it.ref, length: it.length });
        continue;
      }
      let rest = it.length;
      while (rest > stockLength + 1e-6) {
        pieces.push({ length: stockLength, ref: it.ref });
        rest -= stockLength;
      }
      if (rest > 1e-6) pieces.push({ length: rest, ref: it.ref });
    } else pieces.push(it);
  }
  pieces.sort((a, b) => b.length - a.length);
  const bins: Bin1D<T>[] = [];
  for (const p of pieces) {
    let placed = false;
    for (const bin of bins) {
      const need = bin.cuts.length ? p.length + kerf : p.length;
      if (bin.used + need <= bin.stockLength + 1e-6) {
        bin.cuts.push({ length: p.length, offset: bin.used + (bin.cuts.length ? kerf : 0), ref: p.ref });
        bin.used += need;
        placed = true;
        break;
      }
    }
    if (!placed) bins.push({ stockLength, cuts: [{ length: p.length, offset: 0, ref: p.ref }], used: p.length, waste: 0 });
  }
  for (const b of bins) b.waste = Math.max(0, b.stockLength - b.used);
  return { bins, oversize };
}

/* ------------------------------------------------------------------ */
/* 2D: MaxRects, best short side fit                                   */
/* ------------------------------------------------------------------ */

export interface Rect2D<T = unknown> {
  w: number; // along sheet width (x)
  h: number; // along sheet length (y)
  ref: T;
  /** may be rotated 90° (no grain constraint) */
  canRotate: boolean;
}

export interface Placed2D<T = unknown> {
  x: number;
  y: number;
  w: number;
  h: number;
  rotated: boolean;
  ref: T;
}

export interface Sheet2D<T = unknown> {
  width: number;
  length: number;
  placed: Placed2D<T>[];
  usedArea: number;
}

interface Free {
  x: number;
  y: number;
  w: number;
  h: number;
}

class MaxRects {
  free: Free[];
  constructor(
    public W: number,
    public H: number,
  ) {
    this.free = [{ x: 0, y: 0, w: W, h: H }];
  }

  find(w: number, h: number, canRotate: boolean) {
    let best: { x: number; y: number; w: number; h: number; rotated: boolean; score: number; score2: number } | null = null;
    const tryFit = (rw: number, rh: number, rotated: boolean) => {
      for (const f of this.free) {
        if (rw <= f.w + 1e-6 && rh <= f.h + 1e-6) {
          const short = Math.min(f.w - rw, f.h - rh);
          const long = Math.max(f.w - rw, f.h - rh);
          if (!best || short < best.score - 1e-9 || (Math.abs(short - best.score) < 1e-9 && long < best.score2)) {
            best = { x: f.x, y: f.y, w: rw, h: rh, rotated, score: short, score2: long };
          }
        }
      }
    };
    tryFit(w, h, false);
    if (canRotate && Math.abs(w - h) > 1e-9) tryFit(h, w, true);
    return best as null | { x: number; y: number; w: number; h: number; rotated: boolean };
  }

  place(r: { x: number; y: number; w: number; h: number }) {
    const next: Free[] = [];
    for (const f of this.free) {
      if (r.x >= f.x + f.w - 1e-9 || r.x + r.w <= f.x + 1e-9 || r.y >= f.y + f.h - 1e-9 || r.y + r.h <= f.y + 1e-9) {
        next.push(f);
        continue;
      }
      if (r.x > f.x + 1e-9) next.push({ x: f.x, y: f.y, w: r.x - f.x, h: f.h });
      if (r.x + r.w < f.x + f.w - 1e-9) next.push({ x: r.x + r.w, y: f.y, w: f.x + f.w - (r.x + r.w), h: f.h });
      if (r.y > f.y + 1e-9) next.push({ x: f.x, y: f.y, w: f.w, h: r.y - f.y });
      if (r.y + r.h < f.y + f.h - 1e-9) next.push({ x: f.x, y: r.y + r.h, w: f.w, h: f.y + f.h - (r.y + r.h) });
    }
    // prune contained rectangles
    this.free = next.filter(
      (a, i) =>
        !next.some(
          (b, j) =>
            i !== j &&
            a.x >= b.x - 1e-9 &&
            a.y >= b.y - 1e-9 &&
            a.x + a.w <= b.x + b.w + 1e-9 &&
            a.y + a.h <= b.y + b.h + 1e-9 &&
            (j < i || a.w !== b.w || a.h !== b.h || a.x !== b.x || a.y !== b.y),
        ),
    );
  }
}

export interface Pack2DResult<T = unknown> {
  sheets: Sheet2D<T>[];
  oversize: T[];
}

/** Pack rectangles onto sheets. The kerf is added to each part so neighbours have saw clearance. */
export function pack2D<T>(items: Rect2D<T>[], sheetW: number, sheetL: number, kerf: number): Pack2DResult<T> {
  const sorted = items
    .filter((r) => r.w > 0 && r.h > 0)
    .slice()
    .sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h);
  const sheets: { mr: MaxRects; sheet: Sheet2D<T> }[] = [];
  const oversize: T[] = [];
  for (const it of sorted) {
    const w = it.w + kerf;
    const h = it.h + kerf;
    const fitsSheet =
      (it.w <= sheetW + 1e-6 && it.h <= sheetL + 1e-6) || (it.canRotate && it.h <= sheetW + 1e-6 && it.w <= sheetL + 1e-6);
    if (!fitsSheet) {
      oversize.push(it.ref);
      continue;
    }
    // allow the kerf to hang off the sheet edge
    const W = sheetW + kerf;
    const H = sheetL + kerf;
    let done = false;
    for (const s of sheets) {
      const spot = s.mr.find(w, h, it.canRotate);
      if (spot) {
        s.mr.place(spot);
        s.sheet.placed.push({ x: spot.x, y: spot.y, w: spot.w - kerf, h: spot.h - kerf, rotated: spot.rotated, ref: it.ref });
        s.sheet.usedArea += it.w * it.h;
        done = true;
        break;
      }
    }
    if (!done) {
      const mr = new MaxRects(W, H);
      const spot = mr.find(w, h, it.canRotate);
      if (!spot) {
        oversize.push(it.ref);
        continue;
      }
      mr.place(spot);
      const sheet: Sheet2D<T> = {
        width: sheetW,
        length: sheetL,
        placed: [{ x: spot.x, y: spot.y, w: spot.w - kerf, h: spot.h - kerf, rotated: spot.rotated, ref: it.ref }],
        usedArea: it.w * it.h,
      };
      sheets.push({ mr, sheet });
    }
  }
  return { sheets: sheets.map((s) => s.sheet), oversize };
}
