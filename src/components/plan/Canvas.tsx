'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Draft } from 'immer';
import type { Dimension, FloorPlanProject, Item, Note, Opening, Room, Vec, Wall } from '@/lib/model';
import {
  add,
  bbox,
  closestOnSegment,
  dist,
  dot,
  mul,
  norm,
  perp,
  pointInPolygon,
  polygonPath,
  rectCorners,
  rotate,
  signedArea,
  snapAngle,
  sub,
} from '@/lib/geometry';
import { formatLength, niceGridStep, parseLength, defaultUnitFor } from '@/lib/units';
import { FURNITURE_BY_KEY, makeItem } from '@/lib/catalog';
import { uid } from '@/lib/id';
import { DARK_THEME, DimensionLine, ItemShape, OpeningShape, PlanDrawing, THEMES, hostGeom, type Theme } from './render';
import { useDark } from '@/components/theme';
import { collection, findEl, isLocked, usePlan, type Sel } from './store';

/* ------------------------------------------------------------------ */
/* Keyboard hook-up: the editor forwards keys here first               */
/* ------------------------------------------------------------------ */

export const canvasKeys: { handler: ((e: KeyboardEvent) => boolean) | null } = { handler: null };

type Drag =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { kind: 'pinch'; d0: number; s0: number; mx: number; my: number; vx: number; vy: number }
  | { kind: 'move'; start: Vec; moved: boolean; orig: Map<string, unknown>; selectOnly?: Sel }
  | { kind: 'vertex'; roomId: string; index: number; orig: Vec[]; moved: boolean; ortho: boolean }
  | { kind: 'edge'; roomId: string; index: number; start: Vec; orig: Vec[]; n: Vec; moved: boolean }
  | { kind: 'resize'; id: string; hx: number; hy: number; orig: Item; moved: boolean }
  | { kind: 'rotate'; id: string; orig: Item; moved: boolean }
  | { kind: 'opening'; id: string; orig: Opening; grab: number; moved: boolean }
  | { kind: 'opening-end'; id: string; end: 0 | 1; orig: Opening; moved: boolean }
  | { kind: 'wall-end'; id: string; end: 'a' | 'b'; moved: boolean }
  | { kind: 'dim-end'; id: string; end: 'a' | 'b'; moved: boolean }
  | { kind: 'dim-offset'; id: string; moved: boolean }
  | { kind: 'rect'; a: Vec }
  | { kind: 'marquee'; a: Vec };

interface Guides {
  x?: number;
  y?: number;
  pt?: Vec;
}

const ROT_HANDLE_PX = 22;

function isOrthogonal(pts: Vec[]): boolean {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const c = pts[(i + 2) % n];
    const h1 = Math.abs(a.y - b.y) < 1e-6;
    const v1 = Math.abs(a.x - b.x) < 1e-6;
    const h2 = Math.abs(b.y - c.y) < 1e-6;
    const v2 = Math.abs(b.x - c.x) < 1e-6;
    if (!(h1 || v1) || !(h2 || v2)) return false;
    if ((h1 && h2) || (v1 && v2)) return false; // collinear neighbours
  }
  return true;
}

function roundTo(v: number, step: number) {
  return Math.round(v / step) * step;
}

/** Fine rounding when grid snap is off, so typed-looking numbers stay clean. */
function fine(units: FloorPlanProject['settings']['units']) {
  return units === 'imperial' ? 1 / 16 : 0.03937; // 1/16" or 1 mm
}

/* Distances from an axis-aligned item to the walls of the room it sits in. */
function clearances(it: Item, p: FloorPlanProject): { a: Vec; b: Vec }[] {
  const rot = ((it.rotation % 360) + 360) % 360;
  if (Math.abs(rot % 90) > 0.01 && Math.abs((rot % 90) - 90) > 0.01) return [];
  const room = p.rooms.find((r) => !r.hidden && pointInPolygon({ x: it.x, y: it.y }, r.points));
  if (!room) return [];
  const swap = Math.round(rot / 90) % 2 === 1;
  const hw = (swap ? it.d : it.w) / 2;
  const hh = (swap ? it.w : it.d) / 2;
  const rays: [Vec, Vec][] = [
    [{ x: it.x + hw, y: it.y }, { x: 1, y: 0 }],
    [{ x: it.x - hw, y: it.y }, { x: -1, y: 0 }],
    [{ x: it.x, y: it.y + hh }, { x: 0, y: 1 }],
    [{ x: it.x, y: it.y - hh }, { x: 0, y: -1 }],
  ];
  const out: { a: Vec; b: Vec }[] = [];
  for (const [o, d] of rays) {
    let best = Infinity;
    const pts = room.points;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const e = sub(b, a);
      const den = d.x * e.y - d.y * e.x;
      if (Math.abs(den) < 1e-9) continue;
      const w = sub(a, o);
      const t = (w.x * e.y - w.y * e.x) / den;
      const u = (w.x * d.y - w.y * d.x) / den;
      if (t > 0.01 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.min(best, t);
    }
    if (isFinite(best) && best < 2000) out.push({ a: o, b: add(o, mul(d, best)) });
  }
  return out;
}

export function PlanCanvas() {
  const project = usePlan((s) => s.project)!;
  const view = usePlan((s) => s.view);
  const sel = usePlan((s) => s.sel);
  const tool = usePlan((s) => s.tool);
  const vertexSel = usePlan((s) => s.vertex);
  const furnitureKey = usePlan((s) => s.furnitureKey);
  const openingPreset = usePlan((s) => s.openingPreset);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const space = useRef(false);
  const [hover, setHover] = useState<Vec | null>(null);
  const [draft, setDraft] = useState<Vec[]>([]);
  const [typed, setTyped] = useState('');
  const [rectDraft, setRectDraft] = useState<{ a: Vec; b: Vec } | null>(null);
  const [marquee, setMarquee] = useState<{ a: Vec; b: Vec } | null>(null);
  const [guides, setGuides] = useState<Guides>({});
  const [cursor, setCursor] = useState('default');
  const dark = useDark();
  const theme: Theme = dark && project.settings.theme === 'paper' ? DARK_THEME : THEMES[project.settings.theme];
  const units = project.settings.units;
  const sc = view.scale;

  /* ---------------- size ---------------- */
  useEffect(() => {
    const el = svgRef.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize({ w: r.width, h: r.height });
      usePlan.setState({ canvasSize: { w: r.width, h: r.height } });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset drawing state when the tool changes.
  useEffect(() => {
    setDraft([]);
    setTyped('');
    setRectDraft(null);
  }, [tool]);

  /* ---------------- helpers ---------------- */
  const toWorld = (e: { clientX: number; clientY: number }): Vec => {
    const r = svgRef.current!.getBoundingClientRect();
    const v = usePlan.getState().view;
    return { x: (e.clientX - r.left - v.x) / v.scale, y: (e.clientY - r.top - v.y) / v.scale };
  };

  const st = () => usePlan.getState();

  function snapPoint(
    p: Vec,
    o: { alt?: boolean; shift?: boolean; from?: Vec | null; excludeRoom?: string; excludeVertex?: number; noEdges?: boolean } = {},
  ): { p: Vec; g: Guides } {
    const s = st();
    const pr = s.project!;
    const scale = s.view.scale;
    let q = p;
    if (o.from && o.shift) q = snapAngle(o.from, q, 45);
    if (o.alt) return { p: q, g: {} };
    const th = 10 / scale;
    let best: Vec | null = null;
    let bd = th;
    const verts: Vec[] = [];
    for (const r of pr.rooms) {
      if (r.hidden) continue;
      r.points.forEach((v, i) => {
        if (r.id === o.excludeRoom && i === o.excludeVertex) return;
        verts.push(v);
      });
    }
    for (const w of pr.walls) if (!w.hidden) verts.push(w.a, w.b);
    for (const v of verts) {
      const d = dist(v, q);
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    if (best) return { p: { ...best }, g: { pt: best } };
    if (!o.noEdges) {
      let eb: Vec | null = null;
      let ed = th * 0.8;
      for (const r of pr.rooms) {
        if (r.hidden) continue;
        const n = r.points.length;
        for (let i = 0; i < n; i++) {
          if (r.id === o.excludeRoom && (i === o.excludeVertex || (i + 1) % n === o.excludeVertex)) continue;
          const c = closestOnSegment(q, r.points[i], r.points[(i + 1) % n]);
          if (c.d < ed) {
            ed = c.d;
            eb = c.point;
          }
        }
      }
      if (eb && !(o.from && o.shift)) return { p: eb, g: { pt: eb } };
    }
    if (o.from && o.shift) return { p: { x: roundTo(q.x, fine(pr.settings.units)), y: roundTo(q.y, fine(pr.settings.units)) }, g: {} };
    const g: Guides = {};
    let x = q.x;
    let y = q.y;
    let bx = th;
    let by = th;
    for (const v of verts) {
      if (Math.abs(v.x - q.x) < bx) {
        bx = Math.abs(v.x - q.x);
        x = v.x;
        g.x = v.x;
      }
      if (Math.abs(v.y - q.y) < by) {
        by = Math.abs(v.y - q.y);
        y = v.y;
        g.y = v.y;
      }
    }
    const step = pr.settings.snap ? pr.settings.gridSize : fine(pr.settings.units);
    if (g.x === undefined) x = roundTo(x, step);
    if (g.y === undefined) y = roundTo(y, step);
    return { p: { x, y }, g };
  }

  /** Snap an item so its sides sit flush against walls and other furniture. */
  function snapItem(it: Item, exclude: Set<string>, alt: boolean): Vec {
    const s = st();
    const pr = s.project!;
    const rot = ((it.rotation % 360) + 360) % 360;
    const fineStep = 0.5;
    if (alt || Math.abs(rot - Math.round(rot / 90) * 90) > 0.01) return { x: roundTo(it.x, fineStep), y: roundTo(it.y, fineStep) };
    const swap = Math.round(rot / 90) % 2 === 1;
    const hw = (swap ? it.d : it.w) / 2;
    const hh = (swap ? it.w : it.d) / 2;
    const th = 9 / s.view.scale;
    let dx: number | null = null;
    let dy: number | null = null;
    let bx = th;
    let by = th;
    const tryX = (lineX: number, y0: number, y1: number) => {
      if (Math.min(y0, y1) > it.y + hh || Math.max(y0, y1) < it.y - hh) return;
      for (const side of [it.x - hw, it.x + hw]) {
        const diff = lineX - side;
        if (Math.abs(diff) < bx) {
          bx = Math.abs(diff);
          dx = diff;
        }
      }
    };
    const tryY = (lineY: number, x0: number, x1: number) => {
      if (Math.min(x0, x1) > it.x + hw || Math.max(x0, x1) < it.x - hw) return;
      for (const side of [it.y - hh, it.y + hh]) {
        const diff = lineY - side;
        if (Math.abs(diff) < by) {
          by = Math.abs(diff);
          dy = diff;
        }
      }
    };
    for (const r of pr.rooms) {
      if (r.hidden) continue;
      const n = r.points.length;
      for (let i = 0; i < n; i++) {
        const a = r.points[i];
        const b = r.points[(i + 1) % n];
        if (Math.abs(a.x - b.x) < 1e-6) tryX(a.x, a.y, b.y);
        else if (Math.abs(a.y - b.y) < 1e-6) tryY(a.y, a.x, b.x);
      }
    }
    for (const o of pr.items) {
      if (o.hidden || exclude.has(o.id)) continue;
      const orot = ((o.rotation % 360) + 360) % 360;
      if (Math.abs(orot - Math.round(orot / 90) * 90) > 0.01) continue;
      const os = Math.round(orot / 90) % 2 === 1;
      const ohw = (os ? o.d : o.w) / 2;
      const ohh = (os ? o.w : o.d) / 2;
      tryX(o.x - ohw, o.y - ohh, o.y + ohh);
      tryX(o.x + ohw, o.y - ohh, o.y + ohh);
      tryY(o.y - ohh, o.x - ohw, o.x + ohw);
      tryY(o.y + ohh, o.x - ohw, o.x + ohw);
    }
    return {
      x: dx !== null ? it.x + dx : roundTo(it.x, fineStep),
      y: dy !== null ? it.y + dy : roundTo(it.y, fineStep),
    };
  }

  function nearestHost(w: Vec, maxPx = 40): { host: Opening['host']; t: number; d: number } | null {
    const s = st();
    const pr = s.project!;
    const th = maxPx / s.view.scale;
    let best: { host: Opening['host']; t: number; d: number } | null = null;
    for (const r of pr.rooms) {
      if (r.hidden) continue;
      const n = r.points.length;
      for (let i = 0; i < n; i++) {
        const a = r.points[i];
        const b = r.points[(i + 1) % n];
        const c = closestOnSegment(w, a, b);
        if (c.d < th && (!best || c.d < best.d)) best = { host: { kind: 'room', id: r.id, edge: i }, t: c.t * dist(a, b), d: c.d };
      }
    }
    for (const wl of pr.walls) {
      if (wl.hidden) continue;
      const c = closestOnSegment(w, wl.a, wl.b);
      if (c.d < th && (!best || c.d < best.d)) best = { host: { kind: 'wall', id: wl.id, edge: 0 }, t: c.t * dist(wl.a, wl.b), d: c.d };
    }
    return best;
  }

  function clampT(t: number, width: number, L: number, scale: number) {
    let v = Math.max(width / 2, Math.min(L - width / 2, t));
    if (Math.abs(v - L / 2) < 8 / scale) v = L / 2; // snap to the middle of the wall
    else v = roundTo(v, 0.5);
    return v;
  }

  function newOpening(preset: string, host: Opening['host'], t: number, L: number): Opening | null {
    const defaults: Record<string, [number, number]> = {
      door: [32, 80],
      'double-door': [60, 80],
      slider: [72, 80],
      pocket: [30, 80],
      opening: [36, 80],
      window: [36, 48],
    };
    const [w0, h] = defaults[preset] ?? [32, 80];
    const width = Math.min(w0, L);
    if (L < 6) return null;
    const pr = st().project!;
    const casing = pr.trims.find((x) => x.kind === 'casing');
    return {
      id: uid(),
      type: preset as Opening['type'],
      host,
      t: clampT(t, width, L, st().view.scale),
      width,
      height: h,
      sill: preset === 'window' ? 30 : undefined,
      casingId: casing && preset !== 'opening' ? casing.id : undefined,
      casingSides: preset === 'window' ? 1 : 2,
    };
  }

  /* ---------------- finishing drawing tools ---------------- */
  function finishPoly(pts: Vec[]) {
    if (pts.length < 3) return;
    const s = st();
    const id = uid();
    const n = s.project!.rooms.length + 1;
    s.mutate((d) => {
      d.rooms.push({ id, name: `Room ${n}`, points: pts, trims: [], flooring: null, paint: null });
    });
    s.select({ kind: 'room', id });
    s.setTool('select');
    setDraft([]);
    setTyped('');
  }

  function placeDraftPoint(p: Vec) {
    const s = st();
    if (s.tool === 'poly') {
      if (draft.length >= 3 && dist(p, draft[0]) < 10 / s.view.scale) return finishPoly(draft);
      if (draft.length && dist(p, draft[draft.length - 1]) < 1e-6) return;
      setDraft([...draft, p]);
    } else if (s.tool === 'wall') {
      if (draft.length) {
        const a = draft[draft.length - 1];
        if (dist(a, p) > 1) {
          const id = uid();
          s.mutate((d) => {
            d.walls.push({ id, a, b: p, thickness: d.settings.wallThickness });
          });
        }
      }
      setDraft([p]);
    } else if (s.tool === 'dim') {
      if (draft.length) {
        const a = draft[0];
        if (dist(a, p) > 0.5) {
          const id = uid();
          s.mutate((d) => {
            d.dimensions.push({ id, a, b: p, offset: 12 });
          });
          s.select({ kind: 'dim', id });
        }
        setDraft([]);
        s.setTool('select');
      } else setDraft([p]);
    }
    setTyped('');
  }

  /* ---------------- keyboard for drawing tools ---------------- */
  useEffect(() => {
    canvasKeys.handler = (e: KeyboardEvent) => {
      const s = st();
      if (e.type === 'keyup') {
        if (e.key === ' ') space.current = false;
        return false;
      }
      const drawing = s.tool === 'poly' || s.tool === 'wall' || s.tool === 'dim';
      if (!drawing || !draft.length || (e.key === ' ' && !typed)) {
        if (e.key === ' ') {
          space.current = true; // hold space to pan
          return true;
        }
        return false;
      }
      if (e.key === 'Escape') {
        if (s.tool === 'poly' && draft.length >= 3 && !typed) finishPoly(draft);
        setDraft([]);
        setTyped('');
        return true;
      }
      if (e.key === 'Enter') {
        if (typed) {
          const L = parseLength(typed, defaultUnitFor(s.project!.settings.units, 'large'));
          const last = draft[draft.length - 1];
          if (L && L > 0) {
            let dir = hover ? norm(sub(hover, last)) : { x: 1, y: 0 };
            if (dir.x === 0 && dir.y === 0) dir = { x: 1, y: 0 };
            // lengths typed while drawing follow the nearest 15° direction of the mouse
            const ang = Math.round((Math.atan2(dir.y, dir.x) * 180) / Math.PI / 15) * 15;
            dir = { x: Math.cos((ang * Math.PI) / 180), y: Math.sin((ang * Math.PI) / 180) };
            placeDraftPoint(add(last, mul(dir, L)));
          } else setTyped('');
          return true;
        }
        if (s.tool === 'poly') finishPoly(draft);
        else {
          setDraft([]);
          s.setTool('select');
        }
        return true;
      }
      if (e.key === 'Backspace') {
        if (typed) setTyped(typed.slice(0, -1));
        else if (s.tool === 'poly') setDraft(draft.slice(0, -1));
        return true;
      }
      if (/^[0-9.'"/ \-+a-z]$/i.test(e.key) && !e.ctrlKey && !e.metaKey) {
        if (!typed && /^[a-z]$/i.test(e.key)) return false; // let tool shortcuts through
        setTyped(typed + e.key);
        return true;
      }
      return false;
    };
    return () => {
      canvasKeys.handler = null;
    };
  });

  /* ---------------- pointer handling ---------------- */
  function startMove(w: Vec, selList: Sel[], selectOnly?: Sel) {
    const s = st();
    const pr = s.project!;
    const orig = new Map<string, unknown>();
    for (const x of selList) {
      const el = findEl(pr, x);
      if (el) orig.set(`${x.kind}:${x.id}`, JSON.parse(JSON.stringify(el)));
    }
    drag.current = { kind: 'move', start: w, moved: false, orig, selectOnly };
  }

  function onPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    const svg = svgRef.current!;
    svg.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const s = st();
    if (pointers.current.size === 2) {
      const [p1, p2] = [...pointers.current.values()];
      drag.current = {
        kind: 'pinch',
        d0: Math.hypot(p1.x - p2.x, p1.y - p2.y),
        s0: s.view.scale,
        mx: (p1.x + p2.x) / 2,
        my: (p1.y + p2.y) / 2,
        vx: s.view.x,
        vy: s.view.y,
      };
      setDraft((d) => (s.tool === 'poly' && d.length ? d.slice(0, -1) : d));
      return;
    }
    const w = toWorld(e);
    if (e.button === 1 || e.button === 2 || s.tool === 'pan' || space.current) {
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: s.view.x, vy: s.view.y };
      return;
    }
    const target = (e.target as Element).closest('[data-handle],[data-kind]') as SVGElement | null;
    const pr = s.project!;

    switch (s.tool) {
      case 'select': {
        const h = target?.getAttribute('data-handle');
        if (h) {
          const id = target!.getAttribute('data-id')!;
          const idx = Number(target!.getAttribute('data-index') ?? 0);
          if (h === 'vertex') {
            const r = pr.rooms.find((x) => x.id === id)!;
            s.set({ vertex: { roomId: id, index: idx } });
            drag.current = { kind: 'vertex', roomId: id, index: idx, orig: r.points.map((p) => ({ ...p })), moved: false, ortho: isOrthogonal(r.points) };
          } else if (h === 'edge') {
            const r = pr.rooms.find((x) => x.id === id)!;
            if (e.altKey) {
              // insert a vertex at the midpoint and drag it
              const a = r.points[idx];
              const b = r.points[(idx + 1) % r.points.length];
              const m = mul(add(a, b), 0.5);
              s.mutate((d) => {
                const room = d.rooms.find((x) => x.id === id)!;
                room.points.splice(idx + 1, 0, m);
                shiftOpeningsAfterInsert(d, id, idx);
              });
              const nr = st().project!.rooms.find((x) => x.id === id)!;
              drag.current = { kind: 'vertex', roomId: id, index: idx + 1, orig: nr.points.map((p) => ({ ...p })), moved: true, ortho: false };
              s.set({ vertex: { roomId: id, index: idx + 1 } });
            } else {
              const a = r.points[idx];
              const b = r.points[(idx + 1) % r.points.length];
              const sign = signedArea(r.points) > 0 ? 1 : -1;
              const n = mul(perp(norm(sub(b, a))), -sign); // outward
              drag.current = { kind: 'edge', roomId: id, index: idx, start: w, orig: r.points.map((p) => ({ ...p })), n, moved: false };
            }
          } else if (h === 'resize') {
            const it = pr.items.find((x) => x.id === id)!;
            drag.current = {
              kind: 'resize',
              id,
              hx: Number(target!.getAttribute('data-hx')),
              hy: Number(target!.getAttribute('data-hy')),
              orig: { ...it },
              moved: false,
            };
          } else if (h === 'rotate') {
            const it = pr.items.find((x) => x.id === id)!;
            drag.current = { kind: 'rotate', id, orig: { ...it }, moved: false };
          } else if (h === 'opening-end') {
            const o = pr.openings.find((x) => x.id === id)!;
            drag.current = { kind: 'opening-end', id, end: idx as 0 | 1, orig: { ...o }, moved: false };
          } else if (h === 'wall-end') {
            drag.current = { kind: 'wall-end', id, end: idx === 0 ? 'a' : 'b', moved: false };
          } else if (h === 'dim-end') {
            drag.current = { kind: 'dim-end', id, end: idx === 0 ? 'a' : 'b', moved: false };
          } else if (h === 'dim-offset') {
            drag.current = { kind: 'dim-offset', id, moved: false };
          }
          return;
        }
        const kind = target?.getAttribute('data-kind') as Sel['kind'] | null;
        const id = target?.getAttribute('data-id');
        if (kind && id) {
          const hit: Sel = { kind, id };
          const already = s.sel.some((x) => x.kind === kind && x.id === id);
          if (e.shiftKey) {
            s.select(hit, true);
            return;
          }
          if (!already) s.select(hit);
          const list = already ? s.sel : [hit];
          if (list.some((x) => isLocked(pr, x))) {
            // Locked: selectable, but a drag pans the view instead of moving it.
            drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: s.view.x, vy: s.view.y };
            return;
          }
          if (kind === 'opening' && list.length === 1) {
            const o = pr.openings.find((x) => x.id === id)!;
            const g = hostGeom(pr, o.host);
            const t = g ? dot(sub(w, g.a), g.dir) : o.t;
            drag.current = { kind: 'opening', id, orig: { ...o }, grab: t - o.t, moved: false };
            return;
          }
          startMove(w, list, already && list.length > 1 ? hit : undefined);
          return;
        }
        if (e.shiftKey) {
          drag.current = { kind: 'marquee', a: w };
          setMarquee({ a: w, b: w });
        } else {
          s.select(null);
          drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: s.view.x, vy: s.view.y };
        }
        return;
      }
      case 'rect': {
        const p = snapPoint(w, { alt: e.altKey }).p;
        drag.current = { kind: 'rect', a: p };
        setRectDraft({ a: p, b: p });
        return;
      }
      case 'poly':
      case 'wall':
      case 'dim': {
        const last = draft[draft.length - 1] ?? null;
        const p = snapPoint(w, { alt: e.altKey, shift: e.shiftKey, from: last }).p;
        placeDraftPoint(p);
        return;
      }
      case 'door':
      case 'window': {
        const h = nearestHost(w);
        if (!h) return;
        const g = hostGeom(pr, h.host);
        if (!g) return;
        const o = newOpening(s.tool === 'window' ? 'window' : s.openingPreset, h.host, h.t, g.length);
        if (!o) return;
        s.mutate((d) => {
          d.openings.push(o);
        });
        s.select({ kind: 'opening', id: o.id });
        if (!e.shiftKey) s.setTool('select');
        return;
      }
      case 'furniture': {
        if (!s.furnitureKey) return;
        const it = makeItem(s.furnitureKey, w.x, w.y);
        const pos = snapItem(it, new Set(), e.altKey);
        const placed = { ...it, ...pos };
        s.mutate((d) => {
          // rugs go under everything else
          if (placed.type.startsWith('rug')) d.items.unshift(placed);
          else d.items.push(placed);
        });
        s.select({ kind: 'item', id: placed.id });
        if (!e.shiftKey) s.setTool('select');
        return;
      }
      case 'note': {
        const id = uid();
        s.mutate((d) => {
          d.notes.push({ id, x: w.x, y: w.y, text: '' });
        });
        s.select({ kind: 'note', id });
        s.setTool('select');
        return;
      }
    }
  }

  function onPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const s = st();
    const w = toWorld(e);
    setHover(w);
    usePlan.setState({ cursor: w });
    const dr = drag.current;
    if (!dr) {
      // cursor feedback
      const target = (e.target as Element).closest('[data-handle],[data-kind]') as SVGElement | null;
      const h = target?.getAttribute('data-handle');
      let c = 'default';
      if (s.tool === 'pan' || space.current) c = 'grab';
      else if (s.tool !== 'select') c = 'crosshair';
      else if (h === 'rotate') c = 'grab';
      else if (h === 'resize' || h === 'vertex' || h === 'edge' || h?.endsWith('-end') || h === 'dim-offset') c = 'pointer';
      else if (target) {
        const kind = target.getAttribute('data-kind') as Sel['kind'];
        const id = target.getAttribute('data-id')!;
        c = isLocked(s.project!, { kind, id }) ? 'default' : 'move';
      }
      if (c !== cursor) setCursor(c);
      if (s.tool === 'poly' || s.tool === 'wall' || s.tool === 'dim') {
        const last = draft[draft.length - 1] ?? null;
        setGuides(snapPoint(w, { alt: e.altKey, shift: e.shiftKey, from: last }).g);
      } else if (guides.pt || guides.x !== undefined || guides.y !== undefined) setGuides({});
      return;
    }
    const pr = s.project!;
    switch (dr.kind) {
      case 'pan':
        s.set({ view: { ...s.view, x: dr.vx + e.clientX - dr.sx, y: dr.vy + e.clientY - dr.sy } });
        return;
      case 'pinch': {
        const ps = [...pointers.current.values()];
        if (ps.length < 2) return;
        const d = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
        const mx = (ps[0].x + ps[1].x) / 2;
        const my = (ps[0].y + ps[1].y) / 2;
        const scale = Math.max(0.05, Math.min(60, (dr.s0 * d) / dr.d0));
        const r = svgRef.current!.getBoundingClientRect();
        // keep the world point under the initial midpoint under the current midpoint
        const wx = (dr.mx - r.left - dr.vx) / dr.s0;
        const wy = (dr.my - r.top - dr.vy) / dr.s0;
        s.set({ view: { scale, x: mx - r.left - wx * scale, y: my - r.top - wy * scale } });
        return;
      }
      case 'move': {
        let delta = sub(w, dr.start);
        if (!dr.moved && Math.hypot(delta.x, delta.y) * s.view.scale < 3) return;
        if (!dr.moved) {
          s.checkpoint();
          dr.moved = true;
        }
        // snapping
        const keys = [...dr.orig.keys()];
        const rooms = keys.filter((k) => k.startsWith('room:')).map((k) => dr.orig.get(k) as Room);
        const items = keys.filter((k) => k.startsWith('item:')).map((k) => dr.orig.get(k) as Item);
        if (!e.altKey) {
          if (rooms.length) {
            const moving = new Set(rooms.map((r) => r.id));
            const th = 10 / s.view.scale;
            let best: Vec | null = null;
            let bd = th;
            for (const r of rooms)
              for (const v of r.points) {
                const q = add(v, delta);
                for (const o of pr.rooms) {
                  if (moving.has(o.id) || o.hidden) continue;
                  for (const t of o.points) {
                    const dd = dist(q, t);
                    if (dd < bd) {
                      bd = dd;
                      best = sub(t, v);
                    }
                  }
                  const n = o.points.length;
                  for (let i = 0; i < n; i++) {
                    const c = closestOnSegment(q, o.points[i], o.points[(i + 1) % n]);
                    if (c.d < bd * 0.7) {
                      bd = c.d / 0.7;
                      best = sub(c.point, v);
                    }
                  }
                }
              }
            if (best) delta = best;
            else if (pr.settings.snap) {
              const gs = pr.settings.gridSize;
              const v0 = rooms[0].points[0];
              delta = { x: roundTo(v0.x + delta.x, gs) - v0.x, y: roundTo(v0.y + delta.y, gs) - v0.y };
            }
          } else if (items.length === 1 && keys.length === 1) {
            const it = items[0];
            const pos = snapItem({ ...it, x: it.x + delta.x, y: it.y + delta.y }, new Set([it.id]), false);
            delta = sub(pos, { x: it.x, y: it.y });
          } else if (pr.settings.snap) {
            delta = { x: roundTo(delta.x, 0.5), y: roundTo(delta.y, 0.5) };
          }
        }
        s.mutate((d) => {
          for (const [key, o] of dr.orig) {
            const [kind, id] = key.split(':') as [Sel['kind'], string];
            const el = collection(d, kind).find((x) => x.id === id);
            if (!el) continue;
            applyDelta(kind, el, o, delta);
          }
        }, false);
        return;
      }
      case 'vertex': {
        const r0 = dr.orig;
        const { p, g } = snapPoint(w, { alt: e.altKey, excludeRoom: dr.roomId, excludeVertex: dr.index });
        if (!dr.moved) {
          s.checkpoint();
          dr.moved = true;
        }
        setGuides(g);
        s.mutate((d) => {
          const room = d.rooms.find((x) => x.id === dr.roomId)!;
          const n = r0.length;
          const i = dr.index;
          room.points[i] = p;
          if (dr.ortho && !e.altKey) {
            const prev = (i - 1 + n) % n;
            const next = (i + 1) % n;
            // keep walls square: neighbours follow the moved corner
            if (Math.abs(r0[prev].y - r0[i].y) < 1e-6) room.points[prev] = { x: r0[prev].x, y: p.y };
            else room.points[prev] = { x: p.x, y: r0[prev].y };
            if (Math.abs(r0[next].y - r0[i].y) < 1e-6) room.points[next] = { x: r0[next].x, y: p.y };
            else room.points[next] = { x: p.x, y: r0[next].y };
          }
        }, false);
        return;
      }
      case 'edge': {
        const a0 = dr.orig[dr.index];
        let off = dot(sub(w, dr.start), dr.n);
        if (!e.altKey) {
          const target = add(a0, mul(dr.n, off));
          const sp = snapPoint(target, { noEdges: true, excludeRoom: dr.roomId, excludeVertex: dr.index });
          const along = Math.abs(dr.n.x) > Math.abs(dr.n.y) ? 'x' : 'y';
          if (Math.abs(dr.n.x) < 1e-6 || Math.abs(dr.n.y) < 1e-6) off = (sp.p[along] - a0[along]) / dr.n[along];
          setGuides(sp.g);
        }
        if (!dr.moved) {
          if (Math.abs(off) * s.view.scale < 2) return;
          s.checkpoint();
          dr.moved = true;
        }
        s.mutate((d) => {
          const room = d.rooms.find((x) => x.id === dr.roomId)!;
          const n = dr.orig.length;
          const i = dr.index;
          const j = (i + 1) % n;
          room.points[i] = add(dr.orig[i], mul(dr.n, off));
          room.points[j] = add(dr.orig[j], mul(dr.n, off));
        }, false);
        return;
      }
      case 'resize': {
        const o = dr.orig;
        const local = rotate(sub(w, { x: o.x, y: o.y }), -o.rotation);
        let left = -o.w / 2;
        let right = o.w / 2;
        let top = -o.d / 2;
        let bottom = o.d / 2;
        const q = e.altKey ? 0.0625 : 0.5;
        if (dr.hx === 1) right = Math.max(left + 1, roundTo(local.x - left, q) + left);
        if (dr.hx === -1) left = Math.min(right - 1, right - roundTo(right - local.x, q));
        if (dr.hy === 1) bottom = Math.max(top + 1, roundTo(local.y - top, q) + top);
        if (dr.hy === -1) top = Math.min(bottom - 1, bottom - roundTo(bottom - local.y, q));
        let nw = right - left;
        let nd = bottom - top;
        if (e.shiftKey && dr.hx && dr.hy) {
          const k = Math.max(nw / o.w, nd / o.d);
          nw = o.w * k;
          nd = o.d * k;
          if (dr.hx === 1) right = left + nw;
          else left = right - nw;
          if (dr.hy === 1) bottom = top + nd;
          else top = bottom - nd;
        }
        const c = add({ x: o.x, y: o.y }, rotate({ x: (left + right) / 2, y: (top + bottom) / 2 }, o.rotation));
        if (!dr.moved) {
          s.checkpoint();
          dr.moved = true;
        }
        s.mutate((d) => {
          const it = d.items.find((x) => x.id === dr.id)!;
          it.w = nw;
          it.d = nd;
          it.x = c.x;
          it.y = c.y;
        }, false);
        return;
      }
      case 'rotate': {
        const o = dr.orig;
        let ang = (Math.atan2(w.y - o.y, w.x - o.x) * 180) / Math.PI + 90;
        if (!e.altKey) {
          const r90 = Math.round(ang / 90) * 90;
          ang = Math.abs(ang - r90) < 5 ? r90 : Math.round(ang / 15) * 15;
        }
        ang = ((ang % 360) + 360) % 360;
        if (!dr.moved) {
          s.checkpoint();
          dr.moved = true;
        }
        s.mutate((d) => {
          d.items.find((x) => x.id === dr.id)!.rotation = ang;
        }, false);
        return;
      }
      case 'opening': {
        const o = dr.orig;
        let host = o.host;
        let t: number;
        const g0 = hostGeom(pr, o.host);
        const near = nearestHost(w, 30);
        if (near && (near.host.id !== o.host.id || near.host.edge !== o.host.edge) && (!g0 || closestOnSegment(w, g0.a, g0.b).d * s.view.scale > 30)) {
          host = near.host;
          t = near.t;
        } else if (g0) {
          t = dot(sub(w, g0.a), g0.dir) - dr.grab;
        } else return;
        const g = hostGeom(pr, host);
        if (!g || g.length < o.width) return;
        const nt = clampT(t, o.width, g.length, s.view.scale);
        if (!dr.moved) {
          s.checkpoint();
          dr.moved = true;
        }
        s.mutate((d) => {
          const x = d.openings.find((q) => q.id === dr.id)!;
          x.host = host;
          x.t = nt;
        }, false);
        return;
      }
      case 'opening-end': {
        const o = dr.orig;
        const g = hostGeom(pr, o.host);
        if (!g) return;
        const along = Math.max(0, Math.min(g.length, roundTo(dot(sub(w, g.a), g.dir), e.altKey ? 0.0625 : 0.5)));
        let s0 = o.t - o.width / 2;
        let e0 = o.t + o.width / 2;
        if (dr.end === 0) s0 = Math.min(along, e0 - 6);
        else e0 = Math.max(along, s0 + 6);
        if (!dr.moved) {
          s.checkpoint();
          dr.moved = true;
        }
        s.mutate((d) => {
          const x = d.openings.find((q) => q.id === dr.id)!;
          x.width = e0 - s0;
          x.t = (s0 + e0) / 2;
        }, false);
        return;
      }
      case 'wall-end': {
        const wl = pr.walls.find((x) => x.id === dr.id)!;
        const other = dr.end === 'a' ? wl.b : wl.a;
        const { p, g } = snapPoint(w, { alt: e.altKey, shift: e.shiftKey, from: other });
        setGuides(g);
        if (!dr.moved) {
          s.checkpoint();
          dr.moved = true;
        }
        s.mutate((d) => {
          d.walls.find((x) => x.id === dr.id)![dr.end] = p;
        }, false);
        return;
      }
      case 'dim-end': {
        const dm = pr.dimensions.find((x) => x.id === dr.id)!;
        const other = dr.end === 'a' ? dm.b : dm.a;
        const { p, g } = snapPoint(w, { alt: e.altKey, shift: e.shiftKey, from: other });
        setGuides(g);
        if (!dr.moved) {
          s.checkpoint();
          dr.moved = true;
        }
        s.mutate((d) => {
          d.dimensions.find((x) => x.id === dr.id)![dr.end] = p;
        }, false);
        return;
      }
      case 'dim-offset': {
        const dm = pr.dimensions.find((x) => x.id === dr.id)!;
        const n = perp(norm(sub(dm.b, dm.a)));
        const off = roundTo(dot(sub(w, dm.a), n), 1);
        if (!dr.moved) {
          s.checkpoint();
          dr.moved = true;
        }
        s.mutate((d) => {
          d.dimensions.find((x) => x.id === dr.id)!.offset = off;
        }, false);
        return;
      }
      case 'rect': {
        const p = snapPoint(w, { alt: e.altKey }).p;
        setRectDraft({ a: dr.a, b: p });
        return;
      }
      case 'marquee':
        setMarquee({ a: dr.a, b: w });
        return;
    }
  }

  function onPointerUp(e: React.PointerEvent<SVGSVGElement>) {
    pointers.current.delete(e.pointerId);
    const dr = drag.current;
    drag.current = null;
    setGuides({});
    if (!dr) return;
    const s = st();
    if (dr.kind === 'pinch') return;
    if (dr.kind === 'move' && !dr.moved && dr.selectOnly) s.select(dr.selectOnly);
    if (dr.kind === 'rect') {
      setRectDraft(null);
      const b = snapPoint(toWorld(e), { alt: e.altKey }).p;
      const x0 = Math.min(dr.a.x, b.x);
      const y0 = Math.min(dr.a.y, b.y);
      const w = Math.abs(b.x - dr.a.x);
      const h = Math.abs(b.y - dr.a.y);
      if (w < 6 || h < 6) {
        s.set({ modal: { kind: 'addroom', at: dr.a } });
        return;
      }
      const id = uid();
      const n = s.project!.rooms.length + 1;
      s.mutate((d) => {
        d.rooms.push({
          id,
          name: `Room ${n}`,
          points: [
            { x: x0, y: y0 },
            { x: x0 + w, y: y0 },
            { x: x0 + w, y: y0 + h },
            { x: x0, y: y0 + h },
          ],
          trims: [],
          flooring: null,
          paint: null,
        });
      });
      s.select({ kind: 'room', id });
      s.setTool('select');
    }
    if (dr.kind === 'marquee') {
      setMarquee(null);
      const b = toWorld(e);
      const x0 = Math.min(dr.a.x, b.x);
      const x1 = Math.max(dr.a.x, b.x);
      const y0 = Math.min(dr.a.y, b.y);
      const y1 = Math.max(dr.a.y, b.y);
      const inside = (p: Vec) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
      const pr = s.project!;
      const out: Sel[] = [];
      for (const r of pr.rooms) if (!r.hidden && r.points.every(inside)) out.push({ kind: 'room', id: r.id });
      for (const w of pr.walls) if (!w.hidden && inside(w.a) && inside(w.b)) out.push({ kind: 'wall', id: w.id });
      for (const it of pr.items) if (!it.hidden && inside(it)) out.push({ kind: 'item', id: it.id });
      for (const n of pr.notes) if (!n.hidden && inside(n)) out.push({ kind: 'note', id: n.id });
      for (const d of pr.dimensions) if (!d.hidden && inside(d.a) && inside(d.b)) out.push({ kind: 'dim', id: d.id });
      for (const o of pr.openings) {
        const g = hostGeom(pr, o.host);
        if (g && !o.hidden && inside(add(g.a, mul(g.dir, o.t)))) out.push({ kind: 'opening', id: o.id });
      }
      s.select(out, e.ctrlKey || e.metaKey);
    }
  }

  function onDoubleClick(e: React.MouseEvent<SVGSVGElement>) {
    const s = st();
    if (s.tool === 'poly' && draft.length >= 3) return finishPoly(draft);
    if (s.tool === 'wall') {
      setDraft([]);
      s.setTool('select');
      return;
    }
    const target = (e.target as Element).closest('[data-handle]') as SVGElement | null;
    const h = target?.getAttribute('data-handle');
    if (!h) return;
    const id = target!.getAttribute('data-id')!;
    const idx = Number(target!.getAttribute('data-index') ?? 0);
    if (h === 'edge') {
      s.mutate((d) => {
        const r = d.rooms.find((x) => x.id === id)!;
        const a = r.points[idx];
        const b = r.points[(idx + 1) % r.points.length];
        r.points.splice(idx + 1, 0, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        shiftOpeningsAfterInsert(d, id, idx);
      });
      s.set({ vertex: { roomId: id, index: idx + 1 } });
    } else if (h === 'vertex') {
      deleteVertex(id, idx);
    }
  }

  function onWheel(e: React.WheelEvent<SVGSVGElement>) {
    const s = st();
    const r = svgRef.current!.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    if (e.shiftKey && !e.ctrlKey) {
      s.set({ view: { ...s.view, x: s.view.x - e.deltaY - e.deltaX } });
      return;
    }
    const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
    const scale = Math.max(0.05, Math.min(60, s.view.scale * k));
    const wx = (mx - s.view.x) / s.view.scale;
    const wy = (my - s.view.y) / s.view.scale;
    s.set({ view: { scale, x: mx - wx * scale, y: my - wy * scale } });
  }

  // Block the browser's page zoom on ctrl+wheel / pinch over the canvas.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const prevent = (e: WheelEvent) => e.preventDefault();
    el.addEventListener('wheel', prevent, { passive: false });
    return () => el.removeEventListener('wheel', prevent);
  }, []);

  /* ---------------- drawing ---------------- */
  const drawing = useMemo(
    () => <PlanDrawing project={project} theme={theme} scale={sc} sel={sel} />,
    [project, theme, sc, sel],
  );

  const grid = useMemo(() => {
    if (!project.settings.show.grid) return null;
    const step = niceGridStep(sc, units, 12);
    const major = units === 'imperial' ? (step < 12 ? 12 : step * 5) : step * 10;
    const x0 = Math.floor(-view.x / sc / step) * step;
    const x1 = (size.w - view.x) / sc;
    const y0 = Math.floor(-view.y / sc / step) * step;
    const y1 = (size.h - view.y) / sc;
    let minor = '';
    let maj = '';
    const isMajor = (v: number) => Math.abs(v / major - Math.round(v / major)) < 1e-6;
    let count = 0;
    for (let x = x0; x <= x1 && count < 2000; x += step, count++) (isMajor(x) ? (maj += `M${x},${y0}V${y1}`) : (minor += `M${x},${y0}V${y1}`));
    for (let y = y0; y <= y1 && count < 4000; y += step, count++) (isMajor(y) ? (maj += `M${x0},${y}H${x1}`) : (minor += `M${x0},${y}H${x1}`));
    return (
      <g pointerEvents="none">
        <path d={minor} stroke={theme.grid} strokeWidth={1} vectorEffect="non-scaling-stroke" />
        <path d={maj} stroke={theme.gridMajor} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      </g>
    );
  }, [project.settings.show.grid, sc, units, view.x, view.y, size.w, size.h, theme]);

  const overlays = renderOverlays();

  function renderOverlays() {
    const pr = project;
    const out: React.ReactNode[] = [];
    const hs = 8 / sc; // handle size in world units
    const selColor = theme.sel;
    const lockedColor = '#f97316';
    for (const s of sel) {
      const locked = isLocked(pr, s);
      const c = locked ? lockedColor : selColor;
      if (s.kind === 'room') {
        const r = pr.rooms.find((x) => x.id === s.id);
        if (!r) continue;
        out.push(
          <path
            key={`sr${r.id}`}
            d={polygonPath(r.points)}
            fill={c}
            fillOpacity={0.06}
            stroke={c}
            strokeWidth={2}
            strokeDasharray={locked ? '6 4' : undefined}
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />,
        );
        // edge numbers (used by trim "skip wall")
        const sign = signedArea(r.points) > 0 ? 1 : -1;
        r.points.forEach((p, i) => {
          const q = r.points[(i + 1) % r.points.length];
          const m = mul(add(p, q), 0.5);
          const nOut = mul(perp(norm(sub(q, p))), -sign);
          const lp = add(m, mul(nOut, (pr.settings.wallThickness || 0) + 10 / sc));
          out.push(
            <g key={`en${r.id}${i}`} transform={`translate(${lp.x},${lp.y}) scale(${1 / sc})`} pointerEvents="none">
              <circle r={8} fill={c} />
              <text fontSize={10} fill="#fff" textAnchor="middle" dominantBaseline="central" fontWeight={700}>
                {i + 1}
              </text>
            </g>,
          );
        });
        if (!locked && sel.length === 1) {
          r.points.forEach((p, i) => {
            const q = r.points[(i + 1) % r.points.length];
            const m = mul(add(p, q), 0.5);
            out.push(
              <circle
                key={`em${r.id}${i}`}
                cx={m.x}
                cy={m.y}
                r={5 / sc}
                fill="#fff"
                stroke={c}
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
                data-handle="edge"
                data-id={r.id}
                data-index={i}
              >
                <title>Drag to move this wall · Alt+drag or double-click to add a corner</title>
              </circle>,
            );
          });
          r.points.forEach((p, i) => {
            const active = vertexSel?.roomId === r.id && vertexSel.index === i;
            out.push(
              <rect
                key={`v${r.id}${i}`}
                x={p.x - hs / 2}
                y={p.y - hs / 2}
                width={hs}
                height={hs}
                fill={active ? c : '#fff'}
                stroke={c}
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
                data-handle="vertex"
                data-id={r.id}
                data-index={i}
              >
                <title>Drag corner · double-click to delete · Alt to move freely</title>
              </rect>,
            );
          });
        }
      } else if (s.kind === 'item') {
        const it = pr.items.find((x) => x.id === s.id);
        if (!it) continue;
        const cs = rectCorners(it.x, it.y, it.w, it.d, it.rotation);
        out.push(
          <path
            key={`si${it.id}`}
            d={polygonPath(cs)}
            fill="none"
            stroke={c}
            strokeWidth={1.5}
            strokeDasharray={locked ? '6 4' : undefined}
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />,
        );
        // size labels
        const top = mul(add(cs[0], cs[1]), 0.5);
        const right = mul(add(cs[1], cs[2]), 0.5);
        out.push(
          <g key={`sl${it.id}`} pointerEvents="none">
            <DimensionLine a={cs[0]} b={cs[1]} offset={-(14 / sc)} theme={theme} scale={sc} units={units} color={c} />
            <DimensionLine a={cs[1]} b={cs[2]} offset={-(14 / sc)} theme={theme} scale={sc} units={units} color={c} />
          </g>,
        );
        void top;
        void right;
        if (sel.length === 1) {
          for (const cl of clearances(it, pr)) {
            const L = dist(cl.a, cl.b);
            if (L * sc < 16) continue;
            const m = mul(add(cl.a, cl.b), 0.5);
            out.push(
              <g key={`cl${it.id}${cl.b.x},${cl.b.y}`} pointerEvents="none">
                <line x1={cl.a.x} y1={cl.a.y} x2={cl.b.x} y2={cl.b.y} stroke="#0d9488" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
                <text
                  x={m.x}
                  y={m.y}
                  fontSize={10 / sc}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#0f766e"
                  fontFamily="ui-monospace, monospace"
                  style={{ paintOrder: 'stroke', stroke: theme.bg, strokeWidth: 3 / sc }}
                >
                  {formatLength(L, units)}
                </text>
              </g>,
            );
          }
        }
        if (!locked && sel.length === 1) {
          for (const hx of [-1, 0, 1])
            for (const hy of [-1, 0, 1]) {
              if (!hx && !hy) continue;
              const p = add({ x: it.x, y: it.y }, rotate({ x: (hx * it.w) / 2, y: (hy * it.d) / 2 }, it.rotation));
              out.push(
                <rect
                  key={`h${hx}${hy}`}
                  x={p.x - hs / 2}
                  y={p.y - hs / 2}
                  width={hs}
                  height={hs}
                  fill="#fff"
                  stroke={c}
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                  transform={`rotate(${it.rotation},${p.x},${p.y})`}
                  data-handle="resize"
                  data-id={it.id}
                  data-hx={hx}
                  data-hy={hy}
                >
                  <title>Drag to stretch · Shift keeps proportions</title>
                </rect>,
              );
            }
          const topMid = add({ x: it.x, y: it.y }, rotate({ x: 0, y: -it.d / 2 }, it.rotation));
          const rh = add({ x: it.x, y: it.y }, rotate({ x: 0, y: -it.d / 2 - ROT_HANDLE_PX / sc }, it.rotation));
          out.push(
            <g key="rot">
              <line x1={topMid.x} y1={topMid.y} x2={rh.x} y2={rh.y} stroke={c} strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />
              <circle cx={rh.x} cy={rh.y} r={6 / sc} fill="#fff" stroke={c} strokeWidth={1.5} vectorEffect="non-scaling-stroke" data-handle="rotate" data-id={it.id}>
                <title>Drag to rotate (snaps to 15°, Alt for free)</title>
              </circle>
            </g>,
          );
        }
      } else if (s.kind === 'opening') {
        const o = pr.openings.find((x) => x.id === s.id);
        if (!o) continue;
        const g = hostGeom(pr, o.host);
        if (!g) continue;
        const A = add(g.a, mul(g.dir, o.t - o.width / 2));
        const B = add(g.a, mul(g.dir, o.t + o.width / 2));
        out.push(
          <line key={`so${o.id}`} x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke={c} strokeWidth={4} strokeOpacity={0.6} vectorEffect="non-scaling-stroke" pointerEvents="none" />,
          <DimensionLine key={`sod${o.id}`} a={A} b={B} offset={(g.inward.x * 0 + 1) * (-(g.thickness + 14 / sc))} theme={theme} scale={sc} units={units} color={c} />,
        );
        if (!locked && sel.length === 1)
          [A, B].forEach((p, i) =>
            out.push(
              <rect
                key={`oe${i}`}
                x={p.x - hs / 2}
                y={p.y - hs / 2}
                width={hs}
                height={hs}
                fill="#fff"
                stroke={c}
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
                data-handle="opening-end"
                data-id={o.id}
                data-index={i}
              />,
            ),
          );
      } else if (s.kind === 'wall') {
        const w = pr.walls.find((x) => x.id === s.id);
        if (!w) continue;
        out.push(
          <line key={`sw${w.id}`} x1={w.a.x} y1={w.a.y} x2={w.b.x} y2={w.b.y} stroke={c} strokeWidth={2} vectorEffect="non-scaling-stroke" pointerEvents="none" />,
          <DimensionLine key={`swd${w.id}`} a={w.a} b={w.b} offset={w.thickness / 2 + 12 / sc} theme={theme} scale={sc} units={units} color={c} />,
        );
        if (!locked && sel.length === 1)
          [w.a, w.b].forEach((p, i) =>
            out.push(
              <rect
                key={`we${i}`}
                x={p.x - hs / 2}
                y={p.y - hs / 2}
                width={hs}
                height={hs}
                fill="#fff"
                stroke={c}
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
                data-handle="wall-end"
                data-id={w.id}
                data-index={i}
              />,
            ),
          );
      } else if (s.kind === 'dim') {
        const d = pr.dimensions.find((x) => x.id === s.id);
        if (!d) continue;
        const n = perp(norm(sub(d.b, d.a)));
        const A = add(d.a, mul(n, d.offset));
        const B = add(d.b, mul(n, d.offset));
        const M = mul(add(A, B), 0.5);
        out.push(<line key={`sd${d.id}`} x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke={c} strokeWidth={3} strokeOpacity={0.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />);
        if (!locked && sel.length === 1) {
          [d.a, d.b].forEach((p, i) =>
            out.push(
              <rect
                key={`de${i}`}
                x={p.x - hs / 2}
                y={p.y - hs / 2}
                width={hs}
                height={hs}
                fill="#fff"
                stroke={c}
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
                data-handle="dim-end"
                data-id={d.id}
                data-index={i}
              />,
            ),
          );
          out.push(<circle key="do" cx={M.x} cy={M.y} r={5 / sc} fill="#fff" stroke={c} strokeWidth={1.5} vectorEffect="non-scaling-stroke" data-handle="dim-offset" data-id={d.id} />);
        }
      }
    }

    // live edge lengths while dragging a room corner / wall
    const dr = drag.current;
    if (dr && (dr.kind === 'vertex' || dr.kind === 'edge')) {
      const r = pr.rooms.find((x) => x.id === dr.roomId);
      if (r) {
        const n = r.points.length;
        const idx = dr.kind === 'vertex' ? [(dr.index - 1 + n) % n, dr.index] : [(dr.index - 1 + n) % n, dr.index, (dr.index + 1) % n];
        for (const i of idx) {
          const a = r.points[i];
          const b = r.points[(i + 1) % n];
          const sign = signedArea(r.points) > 0 ? 1 : -1;
          out.push(
            <DimensionLine
              key={`live${i}`}
              a={a}
              b={b}
              offset={-sign * (pr.settings.wallThickness + 16 / sc)}
              theme={theme}
              scale={sc}
              units={units}
              color={theme.sel}
            />,
          );
        }
      }
    }

    // guides
    if (guides.pt) out.push(<circle key="gp" cx={guides.pt.x} cy={guides.pt.y} r={6 / sc} fill="none" stroke="#db2777" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />);
    const vb = { x0: -view.x / sc, y0: -view.y / sc, x1: (size.w - view.x) / sc, y1: (size.h - view.y) / sc };
    if (guides.x !== undefined)
      out.push(<line key="gx" x1={guides.x} y1={vb.y0} x2={guides.x} y2={vb.y1} stroke="#db2777" strokeWidth={0.8} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />);
    if (guides.y !== undefined)
      out.push(<line key="gy" x1={vb.x0} y1={guides.y} x2={vb.x1} y2={guides.y} stroke="#db2777" strokeWidth={0.8} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />);

    // tool previews
    if (rectDraft) {
      const x0 = Math.min(rectDraft.a.x, rectDraft.b.x);
      const y0 = Math.min(rectDraft.a.y, rectDraft.b.y);
      const w = Math.abs(rectDraft.b.x - rectDraft.a.x);
      const h = Math.abs(rectDraft.b.y - rectDraft.a.y);
      const pts = [
        { x: x0, y: y0 },
        { x: x0 + w, y: y0 },
        { x: x0 + w, y: y0 + h },
        { x: x0, y: y0 + h },
      ];
      out.push(
        <g key="rd" pointerEvents="none">
          <path d={polygonPath(pts)} fill={theme.sel} fillOpacity={0.08} stroke={theme.sel} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          <DimensionLine a={pts[0]} b={pts[1]} offset={-16 / sc} theme={theme} scale={sc} units={units} color={theme.sel} />
          <DimensionLine a={pts[1]} b={pts[2]} offset={-16 / sc} theme={theme} scale={sc} units={units} color={theme.sel} />
        </g>,
      );
    }
    if ((tool === 'poly' || tool === 'wall' || tool === 'dim') && hover) {
      const last = draft[draft.length - 1];
      const cur = last ? snapPreview(last) : null;
      out.push(
        <g key="pd" pointerEvents="none">
          {draft.length > 1 && tool === 'poly' && (
            <path d={`M${draft.map((p) => `${p.x},${p.y}`).join('L')}`} fill="none" stroke={theme.sel} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          )}
          {draft.map((p, i) => (
            <rect key={i} x={p.x - hs / 2} y={p.y - hs / 2} width={hs} height={hs} fill={i === 0 ? theme.sel : '#fff'} stroke={theme.sel} vectorEffect="non-scaling-stroke" />
          ))}
          {last && cur && (
            <>
              <line x1={last.x} y1={last.y} x2={cur.x} y2={cur.y} stroke={theme.sel} strokeWidth={tool === 'wall' ? 3 : 1.5} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
              <DimensionLine a={last} b={cur} offset={-14 / sc} theme={theme} scale={sc} units={units} color={theme.sel} />
            </>
          )}
        </g>,
      );
    }
    if ((tool === 'door' || tool === 'window') && hover) {
      const h = nearestHost(hover);
      if (h) {
        const g = hostGeom(pr, h.host);
        const o = g && newOpening(tool === 'window' ? 'window' : openingPreset, h.host, h.t, g.length);
        if (o)
          out.push(
            <g key="op" opacity={0.6} pointerEvents="none">
              <OpeningShape o={o} project={pr} theme={theme} scale={sc} />
            </g>,
          );
      }
    }
    if (tool === 'furniture' && hover && furnitureKey && FURNITURE_BY_KEY[furnitureKey]) {
      const it = makeItem(furnitureKey, hover.x, hover.y);
      const pos = snapItem(it, new Set(), false);
      out.push(
        <g key="fg" opacity={0.6} pointerEvents="none">
          <ItemShape it={{ ...it, ...pos }} theme={theme} scale={sc} showLabel />
        </g>,
      );
    }
    if (marquee) {
      const x0 = Math.min(marquee.a.x, marquee.b.x);
      const y0 = Math.min(marquee.a.y, marquee.b.y);
      out.push(
        <rect
          key="mq"
          x={x0}
          y={y0}
          width={Math.abs(marquee.b.x - marquee.a.x)}
          height={Math.abs(marquee.b.y - marquee.a.y)}
          fill={theme.sel}
          fillOpacity={0.08}
          stroke={theme.sel}
          strokeDasharray="4 3"
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
        />,
      );
    }
    return out;
  }

  function snapPreview(last: Vec): Vec | null {
    if (!hover) return null;
    if (typed) {
      const L = parseLength(typed, defaultUnitFor(units, 'large'));
      let dir = norm(sub(hover, last));
      const ang = Math.round((Math.atan2(dir.y, dir.x) * 180) / Math.PI / 15) * 15;
      dir = { x: Math.cos((ang * Math.PI) / 180), y: Math.sin((ang * Math.PI) / 180) };
      if (L) return add(last, mul(dir, L));
    }
    return snapPoint(hover, { from: last }).p;
  }

  const hint = toolHint(tool, draft.length, typed);

  return (
    <div className="relative h-full w-full overflow-hidden" style={{ background: theme.bg }}>
      <svg
        ref={svgRef}
        className="block h-full w-full touch-none select-none"
        style={{ cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={onDoubleClick}
        onWheel={onWheel}
        onContextMenu={(e) => e.preventDefault()}
      >
        <g transform={`translate(${view.x},${view.y}) scale(${sc})`}>
          {grid}
          {drawing}
          {overlays}
        </g>
      </svg>
      {(hint || typed) && (
        <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 rounded bg-zinc-900/85 px-2 py-1 text-[12px] text-white shadow">
          {typed ? (
            <span>
              Length: <span className="font-mono">{typed}</span> <span className="text-zinc-400">↵ to place</span>
            </span>
          ) : (
            hint
          )}
        </div>
      )}
    </div>
  );
}

function toolHint(tool: string, n: number, typed: string): string {
  if (typed) return '';
  switch (tool) {
    case 'rect':
      return 'Drag to draw a room · click to type its size';
    case 'poly':
      return n === 0
        ? 'Click to place corners · type a length + Enter for exact walls'
        : n < 3
          ? 'Next corner (Shift = 45° steps, Alt = no snap) · type a length + Enter'
          : 'Click the first corner, double-click or Enter to finish';
    case 'wall':
      return n === 0 ? 'Click to start a wall' : 'Click to continue · type a length + Enter · double-click / Enter to stop';
    case 'door':
      return 'Click a wall to place · Shift+click to place several';
    case 'window':
      return 'Click a wall to place a window · Shift+click to place several';
    case 'furniture':
      return 'Pick an item on the right, then click to place · it snaps to walls';
    case 'note':
      return 'Click to drop a note';
    case 'dim':
      return n === 0 ? 'Click the start of the measurement' : 'Click the end point';
    case 'pan':
      return 'Drag to pan · scroll to zoom';
    default:
      return '';
  }
}

/* ------------------------------------------------------------------ */
/* Mutation helpers                                                    */
/* ------------------------------------------------------------------ */

function applyDelta(kind: Sel['kind'], el: unknown, o: unknown, d: Vec) {
  switch (kind) {
    case 'room': {
      const r = el as Draft<Room>;
      const src = o as Room;
      src.points.forEach((p, i) => (r.points[i] = { x: p.x + d.x, y: p.y + d.y }));
      return;
    }
    case 'wall': {
      const w = el as Draft<Wall>;
      const src = o as Wall;
      w.a = add(src.a, d);
      w.b = add(src.b, d);
      return;
    }
    case 'item':
    case 'note': {
      const it = el as Draft<Item | Note>;
      const src = o as Item | Note;
      it.x = src.x + d.x;
      it.y = src.y + d.y;
      return;
    }
    case 'dim': {
      const dm = el as Draft<Dimension>;
      const src = o as Dimension;
      dm.a = add(src.a, d);
      dm.b = add(src.b, d);
      return;
    }
    case 'opening':
      return; // openings follow their wall
  }
}

/** Keep openings on the right walls after a corner is inserted into edge idx. */
export function shiftOpeningsAfterInsert(d: Draft<FloorPlanProject>, roomId: string, idx: number) {
  const r = d.rooms.find((x) => x.id === roomId)!;
  const a = r.points[idx];
  const m = r.points[idx + 1];
  const firstLen = dist(a, m);
  for (const o of d.openings) {
    if (o.host.kind !== 'room' || o.host.id !== roomId) continue;
    if (o.host.edge > idx) o.host.edge++;
    else if (o.host.edge === idx && o.t > firstLen) {
      o.host.edge = idx + 1;
      o.t -= firstLen;
    }
  }
}

export function deleteVertex(roomId: string, idx: number) {
  const s = usePlan.getState();
  const r = s.project!.rooms.find((x) => x.id === roomId);
  if (!r || r.points.length <= 3) return;
  s.mutate((d) => {
    const room = d.rooms.find((x) => x.id === roomId)!;
    const n = room.points.length;
    room.points.splice(idx, 1);
    // openings on the two edges that merge are dropped onto the merged edge (or removed)
    d.openings = d.openings.filter((o) => {
      if (o.host.kind !== 'room' || o.host.id !== roomId) return true;
      const prev = (idx - 1 + n) % n;
      if (o.host.edge === prev || o.host.edge === idx) return false;
      if (o.host.edge > idx) o.host.edge--;
      return true;
    });
  });
  s.set({ vertex: null });
}

/** Fit the view to the project's contents. */
export function fitView() {
  const s = usePlan.getState();
  const p = s.project;
  const size = s.canvasSize;
  if (!p) return;
  const pts: Vec[] = [];
  for (const r of p.rooms) if (!r.hidden) pts.push(...r.points);
  for (const w of p.walls) pts.push(w.a, w.b);
  for (const it of p.items) pts.push(...rectCorners(it.x, it.y, it.w, it.d, it.rotation));
  if (!pts.length) {
    s.set({ view: { scale: 2, x: size.w / 2 - 120 * 2, y: size.h / 2 - 120 * 2 } });
    return;
  }
  const b = bbox(pts);
  const pad = 60;
  const w = Math.max(b.maxX - b.minX, 24);
  const h = Math.max(b.maxY - b.minY, 24);
  const scale = Math.max(0.05, Math.min(30, Math.min((size.w - 2 * pad) / w, (size.h - 2 * pad) / h)));
  s.set({
    view: {
      scale,
      x: (size.w - w * scale) / 2 - b.minX * scale,
      y: (size.h - h * scale) / 2 - b.minY * scale,
    },
  });
}
