import type { Vec } from './model';

export const EPS = 1e-7;

export const v = (x: number, y: number): Vec => ({ x, y });
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Vec, k: number): Vec => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vec, b: Vec): number => a.x * b.y - a.y * b.x;
export const len = (a: Vec): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: Vec, b: Vec, t: number): Vec => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const norm = (a: Vec): Vec => {
  const l = len(a);
  return l < EPS ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
};
export const perp = (a: Vec): Vec => ({ x: -a.y, y: a.x });
export const deg2rad = (d: number) => (d * Math.PI) / 180;
export const rad2deg = (r: number) => (r * 180) / Math.PI;

export function rotate(p: Vec, deg: number, about: Vec = { x: 0, y: 0 }): Vec {
  const r = deg2rad(deg);
  const c = Math.cos(r);
  const s = Math.sin(r);
  const dx = p.x - about.x;
  const dy = p.y - about.y;
  return { x: about.x + dx * c - dy * s, y: about.y + dx * s + dy * c };
}

/** Signed area (positive when counter-clockwise in a y-up frame). */
export function signedArea(pts: Vec[]): number {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

export const polygonArea = (pts: Vec[]) => Math.abs(signedArea(pts));

export function perimeter(pts: Vec[]): number {
  let s = 0;
  for (let i = 0, n = pts.length; i < n; i++) s += dist(pts[i], pts[(i + 1) % n]);
  return s;
}

export function edges(pts: Vec[]): [Vec, Vec][] {
  return pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);
}

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function bbox(pts: Vec[]): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

export function unionBBox(boxes: BBox[]): BBox | null {
  if (!boxes.length) return null;
  return {
    minX: Math.min(...boxes.map((b) => b.minX)),
    minY: Math.min(...boxes.map((b) => b.minY)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    maxY: Math.max(...boxes.map((b) => b.maxY)),
  };
}

export function pointInPolygon(p: Vec, pts: Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y + 0) + a.x) inside = !inside;
  }
  return inside;
}

/** Closest point on segment ab to p, with the parameter t in [0,1]. */
export function closestOnSegment(p: Vec, a: Vec, b: Vec): { point: Vec; t: number; d: number } {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  let t = l2 < EPS ? 0 : dot(sub(p, a), ab) / l2;
  t = Math.max(0, Math.min(1, t));
  const point = lerp(a, b, t);
  return { point, t, d: dist(p, point) };
}

/** Intersection of infinite lines p + t*r and q + u*s. */
export function lineIntersect(p: Vec, r: Vec, q: Vec, s: Vec): Vec | null {
  const rxs = cross(r, s);
  if (Math.abs(rxs) < EPS) return null;
  const t = cross(sub(q, p), s) / rxs;
  return add(p, mul(r, t));
}

/**
 * Offset a simple polygon. Positive d moves edges inward, negative outward.
 * Works well for the mostly-orthogonal shapes used for rooms.
 */
export function offsetPolygon(pts: Vec[], d: number): Vec[] {
  const n = pts.length;
  if (n < 3 || Math.abs(d) < EPS) return pts.slice();
  const sign = signedArea(pts) > 0 ? 1 : -1;
  // inward normal for CCW (positive area) is the left normal
  const lines = pts.map((p, i) => {
    const q = pts[(i + 1) % n];
    const dir = norm(sub(q, p));
    const inward = mul(perp(dir), sign);
    return { p: add(p, mul(inward, d)), dir };
  });
  const out: Vec[] = [];
  for (let i = 0; i < n; i++) {
    const prev = lines[(i - 1 + n) % n];
    const cur = lines[i];
    const x = lineIntersect(prev.p, prev.dir, cur.p, cur.dir);
    if (!x) {
      out.push(cur.p);
      continue;
    }
    // Guard against huge spikes at very sharp corners.
    if (dist(x, pts[i]) > Math.abs(d) * 8) out.push(cur.p);
    else out.push(x);
  }
  return out;
}

/** Sutherland–Hodgman: clip subject polygon by a convex clip polygon. */
export function clipConvex(subject: Vec[], clip: Vec[]): Vec[] {
  let output = subject;
  const cs = signedArea(clip) > 0 ? 1 : -1;
  for (let i = 0; i < clip.length; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const input = output;
    output = [];
    if (!input.length) break;
    const inside = (p: Vec) => cs * cross(sub(b, a), sub(p, a)) >= -EPS;
    for (let j = 0; j < input.length; j++) {
      const cur = input[j];
      const prev = input[(j - 1 + input.length) % input.length];
      const curIn = inside(cur);
      const prevIn = inside(prev);
      if (curIn) {
        if (!prevIn) {
          const x = lineIntersect(prev, sub(cur, prev), a, sub(b, a));
          if (x) output.push(x);
        }
        output.push(cur);
      } else if (prevIn) {
        const x = lineIntersect(prev, sub(cur, prev), a, sub(b, a));
        if (x) output.push(x);
      }
    }
  }
  return output;
}

/** Clip a polygon to an axis-aligned rectangle (fast path of clipConvex). */
export function clipToRect(subject: Vec[], x0: number, y0: number, x1: number, y1: number): Vec[] {
  const edgesDef: [(p: Vec) => boolean, (a: Vec, b: Vec) => Vec][] = [
    [(p) => p.x >= x0 - EPS, (a, b) => ({ x: x0, y: a.y + ((b.y - a.y) * (x0 - a.x)) / (b.x - a.x) })],
    [(p) => p.x <= x1 + EPS, (a, b) => ({ x: x1, y: a.y + ((b.y - a.y) * (x1 - a.x)) / (b.x - a.x) })],
    [(p) => p.y >= y0 - EPS, (a, b) => ({ x: a.x + ((b.x - a.x) * (y0 - a.y)) / (b.y - a.y), y: y0 })],
    [(p) => p.y <= y1 + EPS, (a, b) => ({ x: a.x + ((b.x - a.x) * (y1 - a.y)) / (b.y - a.y), y: y1 })],
  ];
  let output = subject;
  for (const [inside, intersect] of edgesDef) {
    const input = output;
    output = [];
    if (!input.length) break;
    for (let j = 0; j < input.length; j++) {
      const cur = input[j];
      const prev = input[(j - 1 + input.length) % input.length];
      const ci = inside(cur);
      const pi = inside(prev);
      if (ci) {
        if (!pi) output.push(intersect(prev, cur));
        output.push(cur);
      } else if (pi) output.push(intersect(prev, cur));
    }
  }
  return output;
}

/** Intervals [x0,x1] where the horizontal line y crosses into the polygon. */
export function scanline(pts: Vec[], y: number): [number, number][] {
  const xs: number[] = [];
  for (let i = 0, n = pts.length; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
      xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
    }
  }
  xs.sort((p, q) => p - q);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i], xs[i + 1]]);
  return out;
}

export function mergeIntervals(list: [number, number][], tol = 1e-6): [number, number][] {
  const s = list.filter(([a, b]) => b - a > tol).sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = [];
  for (const iv of s) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1] + tol) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

/** A point that is guaranteed to be inside the polygon, near its visual centre. */
export function labelPoint(pts: Vec[]): Vec {
  const b = bbox(pts);
  const c = centroid(pts);
  if (pointInPolygon(c, pts)) return c;
  // Use the widest interval on the scanline through the centre.
  const midY = (b.minY + b.maxY) / 2;
  let best: Vec = { x: (b.minX + b.maxX) / 2, y: midY };
  let bestW = -1;
  for (let k = 1; k < 10; k++) {
    const y = b.minY + ((b.maxY - b.minY) * k) / 10;
    for (const [x0, x1] of scanline(pts, y)) {
      if (x1 - x0 > bestW) {
        bestW = x1 - x0;
        best = { x: (x0 + x1) / 2, y };
      }
    }
  }
  return best;
}

export function centroid(pts: Vec[]): Vec {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % n];
    const f = p.x * q.y - q.x * p.y;
    a += f;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
  }
  if (Math.abs(a) < EPS) {
    const b = bbox(pts);
    return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

/**
 * Corner type at each vertex as seen from inside the room:
 * 'inside' (convex vertex, e.g. a normal room corner) or 'outside' (reflex, a corner that sticks into the room).
 */
export function cornerTypes(pts: Vec[]): ('inside' | 'outside' | 'straight')[] {
  const sign = signedArea(pts) > 0 ? 1 : -1;
  return pts.map((p, i) => {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const next = pts[(i + 1) % pts.length];
    const c = cross(sub(p, prev), sub(next, p)) * sign;
    const l = dist(p, prev) * dist(next, p);
    if (Math.abs(c) < 1e-6 * Math.max(l, 1)) return 'straight';
    return c > 0 ? 'inside' : 'outside';
  });
}

/** Convex hull (monotone chain). */
export function convexHull(points: Vec[]): Vec[] {
  const pts = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const lower: Vec[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(sub(lower[lower.length - 1], lower[lower.length - 2]), sub(p, lower[lower.length - 1])) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Vec[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(sub(upper[upper.length - 1], upper[upper.length - 2]), sub(p, upper[upper.length - 1])) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

export function rectCorners(cx: number, cy: number, w: number, d: number, rotationDeg: number): Vec[] {
  const hw = w / 2;
  const hd = d / 2;
  const c = { x: cx, y: cy };
  return [
    { x: cx - hw, y: cy - hd },
    { x: cx + hw, y: cy - hd },
    { x: cx + hw, y: cy + hd },
    { x: cx - hw, y: cy + hd },
  ].map((p) => rotate(p, rotationDeg, c));
}

/** Snap a direction so the angle is a multiple of stepDeg. */
export function snapAngle(from: Vec, to: Vec, stepDeg: number): Vec {
  const d = sub(to, from);
  const l = len(d);
  if (l < EPS) return to;
  const ang = Math.atan2(d.y, d.x);
  const step = deg2rad(stepDeg);
  const snapped = Math.round(ang / step) * step;
  return { x: from.x + Math.cos(snapped) * l, y: from.y + Math.sin(snapped) * l };
}

export function polygonPath(pts: Vec[]): string {
  if (!pts.length) return '';
  return `M${pts.map((p) => `${round3(p.x)},${round3(p.y)}`).join('L')}Z`;
}

export const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function isRectangle(pts: Vec[]): boolean {
  if (pts.length !== 4) return false;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const c = pts[(i + 2) % 4];
    if (Math.abs(dot(norm(sub(b, a)), norm(sub(c, b)))) > 1e-6) return false;
  }
  return true;
}

/**
 * Change the length of edge i by moving every vertex beyond the edge's midpoint
 * (measured along the edge direction) — this "stretches" the room and keeps it closed.
 */
export function stretchEdge(pts: Vec[], i: number, newLength: number): Vec[] {
  const a = pts[i];
  const b = pts[(i + 1) % pts.length];
  const cur = dist(a, b);
  if (cur < EPS) return pts;
  const dir = norm(sub(b, a));
  const delta = newLength - cur;
  const mid = (dot(a, dir) + dot(b, dir)) / 2;
  return pts.map((p) => (dot(p, dir) > mid + EPS ? add(p, mul(dir, delta)) : p));
}

/** Move edge i along its normal by distance d (positive = outward). */
export function pushEdge(pts: Vec[], i: number, delta: Vec): Vec[] {
  const j = (i + 1) % pts.length;
  return pts.map((p, k) => (k === i || k === j ? add(p, delta) : p));
}
