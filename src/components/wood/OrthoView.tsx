'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Units, Vec, Vec3, WoodPart, WoodProject } from '@/lib/model';
import { convexHull, polygonPath } from '@/lib/geometry';
import { formatSmall, niceGridStep } from '@/lib/units';
import { partBounds, partCorners, projectBounds } from '@/lib/wood';
import { axisQuat, rotateParts } from '@/lib/woodRotate';
import { cx } from '@/components/ui';
import { isRot0, project2, useWood, VIEW_AXES, viewNormal, type Axis, type OrthoView } from './store';

type Drag =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { kind: 'move'; su: number; sv: number; orig: Map<string, Vec3>; moved: boolean; selectOnly?: string }
  | { kind: 'resize'; id: string; axis: Axis; side: 'min' | 'max'; orig: WoodPart; moved: boolean }
  | { kind: 'rotate'; orig: WoodPart[]; pivot: Vec3; c: Vec; a0: number; moved: boolean };

/** Shown while turning parts with the round handle: pivot, pointer and the angle so far. */
type RotGuide = { c: Vec; p: Vec; deg: number };

/** Ctrl (Cmd on a Mac) or Shift adds to / removes from the selection. */
export const isAdditive = (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => e.shiftKey || e.ctrlKey || e.metaKey;

const roundTo = (v: number, s: number) => Math.round(v / s) * s;

export function partColor(p: WoodProject, part: WoodPart) {
  return part.color || p.stock.find((s) => s.id === part.stockId)?.color || '#d9b98a';
}

/** 2D outline of a part in a view (works for rotated parts too). */
function outline(view: OrthoView, part: WoodPart): Vec[] {
  const pts = partCorners(part).map((c) => project2(view, c));
  return convexHull(pts);
}

export function fitOrtho(view: OrthoView) {
  const s = useWood.getState();
  const p = s.project;
  if (!p) return;
  const size = s.sizes[view];
  const b = projectBounds(p.parts);
  const a = VIEW_AXES[view];
  let x0 = 0;
  let x1 = 48;
  let y0 = -36;
  let y1 = 0;
  if (b) {
    const xs = [a.su * b.min[a.u], a.su * b.max[a.u]];
    const ys = [a.sv * b.min[a.v], a.sv * b.max[a.v]];
    x0 = Math.min(...xs);
    x1 = Math.max(...xs);
    y0 = Math.min(...ys);
    y1 = Math.max(...ys);
  }
  const pad = 46;
  const w = Math.max(x1 - x0, 6);
  const h = Math.max(y1 - y0, 6);
  const scale = Math.max(0.2, Math.min(80, Math.min((size.w - 2 * pad) / w, (size.h - 2 * pad) / h)));
  s.set({ views: { ...s.views, [view]: { scale, x: (size.w - w * scale) / 2 - x0 * scale, y: (size.h - h * scale) / 2 - y0 * scale } } });
}

export function OrthoViewPane({ view, compact }: { view: OrthoView; compact?: boolean }) {
  const p = useWood((s) => s.project)!;
  const sel = useWood((s) => s.sel);
  const v = useWood((s) => s.views[view]);
  const size = useWood((s) => s.sizes[view]);
  const fitToken = useWood((s) => s.fitToken);
  const active = useWood((s) => s.activeView === view);
  const ref = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const [guide, setGuide] = useState<{ u?: number; v?: number }>({});
  const [rotGuide, setRotGuide] = useState<RotGuide | null>(null);
  const units: Units = p.settings.units;
  const a = VIEW_AXES[view];

  useEffect(() => {
    const el = ref.current!;
    let first = true; // fit when this pane first gets its size (new layout, first load)
    let refit = useWood.getState().refitOnResize;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const s = useWood.getState();
      s.set({ sizes: { ...s.sizes, [view]: { w: r.width, h: r.height } } });
      if (first || s.refitOnResize !== refit) fitOrtho(view); // e.g. the 5th view was turned on or off
      first = false;
      refit = s.refitOnResize;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [view]);

  useEffect(() => {
    if (fitToken) fitOrtho(view);
  }, [fitToken, view]);

  useEffect(() => {
    const el = svgRef.current!;
    const prevent = (e: WheelEvent) => e.preventDefault();
    el.addEventListener('wheel', prevent, { passive: false });
    return () => el.removeEventListener('wheel', prevent);
  }, []);

  const toLocal = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect();
    const vv = useWood.getState().views[view];
    return { x: (e.clientX - r.left - vv.x) / vv.scale, y: (e.clientY - r.top - vv.y) / vv.scale };
  };

  /* ---------------- snapping helpers ---------------- */
  function targets(axis: Axis, exclude: Set<string>): number[] {
    const out = [0];
    for (const q of useWood.getState().project!.parts) {
      if (q.hidden || exclude.has(q.id)) continue;
      const b = partBounds(q);
      out.push(b.min[axis], b.max[axis]);
    }
    return out;
  }

  function snapDelta(axis: Axis, lo: number, hi: number, delta: number, exclude: Set<string>, scale: number, alt: boolean): { d: number; at?: number } {
    if (alt) return { d: roundTo(delta, 1 / 32) };
    const th = 8 / scale;
    let best: { d: number; at: number } | null = null;
    let bd = th;
    for (const t of targets(axis, exclude))
      for (const edge of [lo, hi]) {
        const diff = t - (edge + delta);
        if (Math.abs(diff) < bd) {
          bd = Math.abs(diff);
          best = { d: delta + diff, at: t };
        }
      }
    if (best) return best;
    const s = useWood.getState().project!.settings;
    const step = s.snap ? s.grid : 1 / 32;
    return { d: roundTo(lo + delta, step) - lo };
  }

  function snapValue(axis: Axis, w: number, exclude: Set<string>, scale: number, alt: boolean): { w: number; at?: number } {
    if (alt) return { w: roundTo(w, 1 / 32) };
    const th = 8 / scale;
    let best: number | null = null;
    let bd = th;
    for (const t of targets(axis, exclude))
      if (Math.abs(t - w) < bd) {
        bd = Math.abs(t - w);
        best = t;
      }
    if (best !== null) return { w: best, at: best };
    const s = useWood.getState().project!.settings;
    return { w: roundTo(w, s.snap ? s.grid : 1 / 32) };
  }

  /* ---------------- pointer ---------------- */
  function onDown(e: React.PointerEvent) {
    svgRef.current!.setPointerCapture(e.pointerId);
    const s = useWood.getState();
    if (s.activeView !== view) s.set({ activeView: view });
    const vv = s.views[view];
    if (e.button !== 0) {
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: vv.x, vy: vv.y };
      return;
    }
    const t = (e.target as Element).closest('[data-handle],[data-id]') as SVGElement | null;
    const local = toLocal(e);
    const handle = t?.getAttribute('data-handle');
    if (handle === 'rot') {
      const parts = s.project!.parts.filter((q) => s.sel.includes(q.id) && !q.hidden);
      if (!parts.length || parts.some((q) => q.locked)) return;
      const bb = projectBounds(parts)!;
      const pivot = { x: (bb.min.x + bb.max.x) / 2, y: (bb.min.y + bb.max.y) / 2, z: (bb.min.z + bb.max.z) / 2 };
      const c = project2(view, pivot);
      drag.current = { kind: 'rotate', orig: JSON.parse(JSON.stringify(parts)), pivot, c, a0: Math.atan2(-(local.y - c.y), local.x - c.x), moved: false };
      return;
    }
    if (handle) {
      const id = t!.getAttribute('data-id')!;
      const part = s.project!.parts.find((q) => q.id === id)!;
      const which = handle[0] as 'u' | 'v';
      const dir = handle[1] === '+' ? 1 : -1;
      const axis = which === 'u' ? a.u : a.v;
      const sign = which === 'u' ? a.su : a.sv;
      drag.current = { kind: 'resize', id, axis, side: sign * dir > 0 ? 'max' : 'min', orig: JSON.parse(JSON.stringify(part)), moved: false };
      return;
    }
    const id = t?.getAttribute('data-id');
    const additive = isAdditive(e);
    if (id) {
      if (additive) {
        s.select(id, true);
        return;
      }
      const already = s.sel.includes(id);
      if (!already) s.select(id);
      const ids = already ? s.sel : [id];
      const parts = s.project!.parts.filter((q) => ids.includes(q.id));
      if (parts.some((q) => q.locked)) {
        drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: vv.x, vy: vv.y };
        return;
      }
      drag.current = {
        kind: 'move',
        su: local.x / a.su,
        sv: local.y / a.sv,
        orig: new Map(parts.map((q) => [q.id, { ...q.pos }])),
        moved: false,
        selectOnly: already && ids.length > 1 ? id : undefined,
      };
      return;
    }
    if (!additive) s.select(null); // Ctrl/Shift+click on empty space keeps the selection
    drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: vv.x, vy: vv.y };
  }

  function onMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const s = useWood.getState();
    const vv = s.views[view];
    if (d.kind === 'pan') {
      s.set({ views: { ...s.views, [view]: { ...vv, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy } } });
      return;
    }
    const local = toLocal(e);
    if (d.kind === 'rotate') {
      // screen angle measured counter-clockwise (screen y points down)
      const ang = Math.atan2(-(local.y - d.c.y), local.x - d.c.x);
      let deg = ((ang - d.a0) * 180) / Math.PI;
      deg = ((deg + 540) % 360) - 180;
      const step = e.altKey || !s.project!.settings.snap ? 1 : 15;
      deg = Math.round(deg / step) * step;
      if (deg === -180) deg = 180;
      if (!d.moved && deg === 0) return;
      if (!d.moved) {
        s.checkpoint();
        d.moved = true;
      }
      // counter-clockwise on screen = right-hand turn about the axis pointing at the viewer
      const next = rotateParts(d.orig, axisQuat(viewNormal(view), deg), d.pivot);
      s.mutate((dr) => {
        for (const q of dr.parts) {
          const n = next.get(q.id);
          if (!n) continue;
          q.pos = n.pos;
          q.rot = n.rot;
        }
      }, false);
      setRotGuide({ c: d.c, p: local, deg });
      return;
    }
    if (d.kind === 'move') {
      const du = local.x / a.su - d.su;
      const dv = local.y / a.sv - d.sv;
      if (!d.moved && Math.hypot(du, dv) * vv.scale < 3) return;
      if (!d.moved) {
        s.checkpoint();
        d.moved = true;
      }
      const ids = new Set(d.orig.keys());
      const moving = s.project!.parts.filter((q) => ids.has(q.id));
      // bounds of the moving group at their original positions
      const origParts = moving.map((q) => ({ ...q, pos: d.orig.get(q.id)! }));
      const ob = projectBounds(origParts)!;
      const su = snapDelta(a.u, ob.min[a.u], ob.max[a.u], du, ids, vv.scale, e.altKey);
      const sv = snapDelta(a.v, ob.min[a.v], ob.max[a.v], dv, ids, vv.scale, e.altKey);
      setGuide({ u: su.at, v: sv.at });
      s.mutate((dr) => {
        for (const q of dr.parts) {
          const o = d.orig.get(q.id);
          if (!o) continue;
          q.pos[a.u] = o[a.u] + su.d;
          q.pos[a.v] = o[a.v] + sv.d;
        }
      }, false);
      return;
    }
    if (d.kind === 'resize') {
      const sign = d.axis === a.u ? a.su : a.sv;
      const raw = (d.axis === a.u ? local.x : local.y) / sign;
      const sn = snapValue(d.axis, raw, new Set([d.id]), vv.scale, e.altKey);
      setGuide(d.axis === a.u ? { u: sn.at } : { v: sn.at });
      if (!d.moved) {
        s.checkpoint();
        d.moved = true;
      }
      const o = d.orig;
      const minSize = 1 / 16;
      s.mutate((dr) => {
        const q = dr.parts.find((x) => x.id === d.id)!;
        if (d.side === 'max') q.size[d.axis] = Math.max(minSize, sn.w - o.pos[d.axis]);
        else {
          const end = o.pos[d.axis] + o.size[d.axis];
          const np = Math.min(sn.w, end - minSize);
          q.pos[d.axis] = np;
          q.size[d.axis] = end - np;
        }
      }, false);
    }
  }

  function onUp() {
    const d = drag.current;
    drag.current = null;
    setGuide({});
    setRotGuide(null);
    if (d?.kind === 'move' && !d.moved && d.selectOnly) useWood.getState().select(d.selectOnly);
  }

  function onWheel(e: React.WheelEvent) {
    const s = useWood.getState();
    const vv = s.views[view];
    const r = svgRef.current!.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
    const scale = Math.max(0.2, Math.min(200, vv.scale * k));
    const wx = (mx - vv.x) / vv.scale;
    const wy = (my - vv.y) / vv.scale;
    s.set({ views: { ...s.views, [view]: { scale, x: mx - wx * scale, y: my - wy * scale } } });
  }

  /* ---------------- drawing ---------------- */
  const sc = v.scale;
  const sorted = useMemo(() => {
    const depthOf = (q: WoodPart) => {
      const b = partBounds(q);
      return a.depthSign > 0 ? b.max[a.depth] : -b.min[a.depth];
    };
    return p.parts.filter((q) => !q.hidden).sort((x, y) => depthOf(x) - depthOf(y));
  }, [p.parts, a]);
  const labelBoxes = sorted.map((q) => {
    const pts = outline(view, q);
    const xs = pts.map((t) => t.x);
    const ys = pts.map((t) => t.y);
    return { q, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  });

  const grid = useMemo(() => {
    const step = niceGridStep(sc, units, 12);
    const major = units === 'imperial' ? 12 : step * 10;
    const x0 = Math.floor(-v.x / sc / step) * step;
    const x1 = (size.w - v.x) / sc;
    const y0 = Math.floor(-v.y / sc / step) * step;
    const y1 = (size.h - v.y) / sc;
    let minor = '';
    let maj = '';
    let n = 0;
    const isMaj = (q: number) => Math.abs(q / major - Math.round(q / major)) < 1e-6;
    for (let x = x0; x <= x1 && n < 1500; x += step, n++) (isMaj(x) ? (maj += `M${x},${y0}V${y1}`) : (minor += `M${x},${y0}V${y1}`));
    for (let y = y0; y <= y1 && n < 3000; y += step, n++) (isMaj(y) ? (maj += `M${x0},${y}H${x1}`) : (minor += `M${x0},${y}H${x1}`));
    return (
      <g pointerEvents="none">
        <path d={minor} style={{ stroke: 'var(--cad-grid)' }} strokeWidth={1} vectorEffect="non-scaling-stroke" />
        <path d={maj} style={{ stroke: 'var(--cad-grid-major)' }} strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {a.v === 'z' && <line x1={x0} x2={x1} y1={0} y2={0} style={{ stroke: 'var(--cad-ground)' }} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
      </g>
    );
  }, [sc, units, v.x, v.y, size.w, size.h, a.v]);

  const b = projectBounds(p.parts);
  const one = sel.length === 1 ? p.parts.find((q) => q.id === sel[0]) : undefined;
  const selShown = p.parts.filter((q) => sel.includes(q.id) && !q.hidden);

  return (
    <div ref={ref} className={cx('relative h-full w-full overflow-hidden bg-white', active && 'ring-2 ring-blue-500 ring-inset')}>
      <div className="pointer-events-none absolute top-1 left-1.5 z-10 rounded bg-white/80 px-1 text-[11px] font-semibold text-zinc-600">{a.label}</div>
      <svg
        ref={svgRef}
        className="block h-full w-full touch-none select-none"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={onWheel}
        onContextMenu={(e) => e.preventDefault()}
        onDoubleClick={() => fitOrtho(view)}
      >
        <g transform={`translate(${v.x},${v.y}) scale(${sc})`}>
          {grid}
          {sorted.map((q) => {
            const pts = outline(view, q);
            const isSel = sel.includes(q.id);
            return (
              <path
                key={q.id}
                d={polygonPath(pts)}
                data-id={q.id}
                fill={partColor(p, q)}
                fillOpacity={isSel ? 0.95 : 0.85}
                stroke={isSel ? (q.locked ? '#f97316' : '#2563eb') : '#3f3f46'}
                strokeWidth={isSel ? 2 : 1}
                strokeDasharray={q.locked && isSel ? '5 3' : undefined}
                vectorEffect="non-scaling-stroke"
                style={{ cursor: q.locked ? 'default' : 'move' }}
              >
                <title>{q.name}</title>
              </path>
            );
          })}
          {!compact &&
            sc > 2 &&
            labelBoxes.map(({ q, x0, x1, y0, y1 }, i) => {
              const w = (x1 - x0) * sc;
              const h = (y1 - y0) * sc;
              if (Math.max(w, h) < 50 || Math.min(w, h) < 11) return null;
              const vertical = h > w * 1.4;
              const cxp = (x0 + x1) / 2;
              const cyp = (y0 + y1) / 2;
              // hidden behind a part that is drawn on top of it: no label
              if (labelBoxes.slice(i + 1).some((o) => cxp > o.x0 && cxp < o.x1 && cyp > o.y0 && cyp < o.y1)) return null;
              return (
                <text
                  key={`l${q.id}`}
                  x={cxp}
                  y={cyp}
                  fontSize={10 / sc}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#27272a"
                  pointerEvents="none"
                  transform={vertical ? `rotate(-90,${cxp},${cyp})` : undefined}
                >
                  {q.name}
                </text>
              );
            })}
          {/* overall dimensions */}
          {b && p.settings.showDims && (
            <g pointerEvents="none">
              <WDim a={{ x: a.su * b.min[a.u], y: Math.max(a.sv * b.min[a.v], a.sv * b.max[a.v]) }} b={{ x: a.su * b.max[a.u], y: Math.max(a.sv * b.min[a.v], a.sv * b.max[a.v]) }} off={22 / sc} sc={sc} units={units} />
              <WDim a={{ x: Math.max(a.su * b.min[a.u], a.su * b.max[a.u]), y: a.sv * b.max[a.v] }} b={{ x: Math.max(a.su * b.min[a.u], a.su * b.max[a.u]), y: a.sv * b.min[a.v] }} off={22 / sc} sc={sc} units={units} vertical />
            </g>
          )}
          {/* selected part: size + handles */}
          {one && !one.hidden && (
            <SelectedOverlay view={view} part={one} sc={sc} units={units} showHandles={!one.locked && isRot0(one) && !rotGuide} />
          )}
          {selShown.length > 0 && <SelectionFrame view={view} parts={selShown} sc={sc} canRotate={!rotGuide && selShown.every((q) => !q.locked)} />}
          {rotGuide && <RotateGuide g={rotGuide} sc={sc} />}
          {guide.u !== undefined && (
            <line x1={a.su * guide.u} x2={a.su * guide.u} y1={-v.y / sc} y2={(size.h - v.y) / sc} stroke="#db2777" strokeDasharray="4 3" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />
          )}
          {guide.v !== undefined && (
            <line y1={a.sv * guide.v} y2={a.sv * guide.v} x1={-v.x / sc} x2={(size.w - v.x) / sc} stroke="#db2777" strokeDasharray="4 3" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />
          )}
        </g>
      </svg>
    </div>
  );
}

function SelectedOverlay({ view, part, sc, units, showHandles }: { view: OrthoView; part: WoodPart; sc: number; units: Units; showHandles: boolean }) {
  const a = VIEW_AXES[view];
  const pts = outline(view, part);
  const xs = pts.map((t) => t.x);
  const ys = pts.map((t) => t.y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const hs = 8 / sc;
  const handles: { h: string; x: number; y: number }[] = [
    { h: 'u-', x: x0, y: (y0 + y1) / 2 },
    { h: 'u+', x: x1, y: (y0 + y1) / 2 },
    { h: 'v-', x: (x0 + x1) / 2, y: y0 },
    { h: 'v+', x: (x0 + x1) / 2, y: y1 },
  ];
  return (
    <g>
      <g pointerEvents="none">
        <WDim a={{ x: x0, y: y0 }} b={{ x: x1, y: y0 }} off={-12 / sc} sc={sc} units={units} color="var(--cad-sel)" />
        <WDim a={{ x: x0, y: y1 }} b={{ x: x0, y: y0 }} off={-12 / sc} sc={sc} units={units} color="var(--cad-sel)" vertical />
      </g>
      {showHandles &&
        handles.map((h) => (
          <rect
            key={h.h}
            data-handle={h.h}
            data-id={part.id}
            x={h.x - hs / 2}
            y={h.y - hs / 2}
            width={hs}
            height={hs}
            fill="#fff"
            stroke="#2563eb"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            style={{ cursor: h.h[0] === 'u' ? 'ew-resize' : 'ns-resize' }}
          >
            <title>Drag to change the {(h.h[0] === 'u' ? a.u : a.v) === 'z' ? 'height' : (h.h[0] === 'u' ? a.u : a.v) === 'x' ? 'width' : 'depth'}</title>
          </rect>
        ))}
    </g>
  );
}

/** Box around a multi-selection, and the round handle that turns the selection in this view. */
function SelectionFrame({ view, parts, sc, canRotate }: { view: OrthoView; parts: WoodPart[]; sc: number; canRotate: boolean }) {
  const pts = parts.flatMap((q) => outline(view, q));
  const xs = pts.map((t) => t.x);
  const ys = pts.map((t) => t.y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const pad = parts.length > 1 ? 4 / sc : 0;
  const off = 18 / sc; // handle sits off the top-right corner, clear of the size labels
  const hx = x1 + pad + off;
  const hy = y0 - pad - off;
  return (
    <g>
      {parts.length > 1 && (
        <rect
          x={x0 - pad}
          y={y0 - pad}
          width={x1 - x0 + 2 * pad}
          height={y1 - y0 + 2 * pad}
          fill="none"
          stroke="#2563eb"
          strokeDasharray="4 3"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
        />
      )}
      {canRotate && (
        <>
          <line x1={x1 + pad} y1={y0 - pad} x2={hx} y2={hy} stroke="#2563eb" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />
          <circle data-handle="rot" cx={hx} cy={hy} r={6 / sc} fill="#fff" stroke="#2563eb" strokeWidth={1.5} vectorEffect="non-scaling-stroke" style={{ cursor: 'grab' }}>
            <title>Drag to rotate in this view (15° steps; hold Alt for 1°)</title>
          </circle>
          <path
            d={`M${hx - 2.6 / sc},${hy - 1.2 / sc} A${2.8 / sc},${2.8 / sc} 0 1 1 ${hx + 0.4 / sc},${hy + 2.8 / sc}`}
            fill="none"
            stroke="#2563eb"
            strokeWidth={1.2}
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />
        </>
      )}
    </g>
  );
}

function RotateGuide({ g, sc }: { g: RotGuide; sc: number }) {
  const st = { stroke: '#db2777', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' as const };
  return (
    <g pointerEvents="none">
      <circle cx={g.c.x} cy={g.c.y} r={3 / sc} fill="#db2777" />
      <line x1={g.c.x} y1={g.c.y} x2={g.p.x} y2={g.p.y} {...st} strokeDasharray="4 3" />
      <circle cx={g.p.x} cy={g.p.y} r={6 / sc} fill="#fff" {...st} strokeWidth={1.5} />
      <text
        x={g.p.x + 10 / sc}
        y={g.p.y - 10 / sc}
        fontSize={12 / sc}
        fontFamily="ui-monospace, monospace"
        style={{ fill: '#db2777', paintOrder: 'stroke', stroke: 'var(--cad-halo)', strokeWidth: 3 / sc }}
      >
        {g.deg > 0 ? '+' : ''}
        {g.deg}°
      </text>
    </g>
  );
}

/** Dimension line in view space. For horizontal dims `off` moves it down (+) / up (-). */
function WDim({ a, b, off, sc, units, color = 'var(--cad-dim)', vertical }: { a: Vec; b: Vec; off: number; sc: number; units: Units; color?: string; vertical?: boolean }) {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (L < 1e-6) return null;
  const A = vertical ? { x: a.x + off, y: a.y } : { x: a.x, y: a.y + off };
  const B = vertical ? { x: b.x + off, y: b.y } : { x: b.x, y: b.y + off };
  const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
  const t = 4 / sc;
  const st = { style: { stroke: color }, strokeWidth: 1, vectorEffect: 'non-scaling-stroke' as const };
  return (
    <g>
      <line x1={a.x} y1={a.y} x2={A.x} y2={A.y} {...st} strokeOpacity={0.5} />
      <line x1={b.x} y1={b.y} x2={B.x} y2={B.y} {...st} strokeOpacity={0.5} />
      <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} {...st} />
      <line x1={A.x - t} y1={A.y + t} x2={A.x + t} y2={A.y - t} {...st} />
      <line x1={B.x - t} y1={B.y + t} x2={B.x + t} y2={B.y - t} {...st} />
      <text
        x={mid.x}
        y={mid.y}
        fontSize={11 / sc}
        textAnchor="middle"
        dy={vertical ? undefined : -3 / sc}
        fontFamily="ui-monospace, monospace"
        transform={vertical ? `rotate(-90,${mid.x},${mid.y}) translate(0,${-3 / sc})` : undefined}
        style={{ fill: color, paintOrder: 'stroke', stroke: 'var(--cad-halo)', strokeWidth: 3 / sc }}
      >
        {formatSmall(L, units)}
      </text>
    </g>
  );
}
