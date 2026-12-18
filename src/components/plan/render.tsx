'use client';

import { memo } from 'react';
import type { Dimension, FloorPlanProject, Item, Note, Opening, Room, TrimKind, Units, Vec, Wall } from '@/lib/model';
import {
  add,
  dist,
  labelPoint,
  mul,
  norm,
  offsetPolygon,
  perp,
  polygonArea,
  polygonPath,
  signedArea,
  sub,
} from '@/lib/geometry';
import { formatArea, formatLength } from '@/lib/units';
import { FURNITURE_BY_KEY } from '@/lib/catalog';
import { FurnitureSymbol } from './symbols';
import { roomLayoutCached } from './store';

export interface Theme {
  name: 'paper' | 'blueprint' | 'dark';
  bg: string;
  grid: string;
  gridMajor: string;
  floor: string;
  wall: string;
  outline: string;
  text: string;
  subtext: string;
  dim: string;
  itemStroke: string;
  itemFill: string;
  sel: string;
  note: string;
  noteText: string;
}

export const THEMES: Record<'paper' | 'blueprint', Theme> = {
  paper: {
    name: 'paper',
    bg: '#ffffff',
    grid: '#eef0f3',
    gridMajor: '#dde1e7',
    floor: '#f7f7f5',
    wall: '#3f3f46',
    outline: '#27272a',
    text: '#18181b',
    subtext: '#52525b',
    dim: '#3f3f46',
    itemStroke: '#3f3f46',
    itemFill: '#ffffff',
    sel: '#2563eb',
    note: '#fef3c7',
    noteText: '#78350f',
  },
  blueprint: {
    name: 'blueprint',
    bg: '#16335f',
    grid: '#1f4174',
    gridMajor: '#284e88',
    floor: '#1b3b6c',
    wall: '#dbe7fb',
    outline: '#e8f0ff',
    text: '#f4f8ff',
    subtext: '#bcd0f2',
    dim: '#d6e4ff',
    itemStroke: '#e8f0ff',
    itemFill: '#1b3b6c',
    sel: '#fbbf24',
    note: '#24497f',
    noteText: '#fff7d6',
  },
};

/** On-screen version of the paper theme while dark mode is on. Exports and prints stay on paper. */
export const DARK_THEME: Theme = {
  name: 'dark',
  bg: '#17171a',
  grid: '#222226',
  gridMajor: '#2e2e34',
  floor: '#202024',
  wall: '#d4d4d8',
  outline: '#e4e4e7',
  text: '#f4f4f5',
  subtext: '#a1a1aa',
  dim: '#d4d4d8',
  itemStroke: '#d4d4d8',
  itemFill: '#27272a',
  sel: '#60a5fa',
  note: '#3b2f12',
  noteText: '#fde68a',
};

export const TRIM_COLORS: Record<TrimKind, string> = {
  baseboard: '#d97706',
  shoe: '#059669',
  'quarter-round': '#059669',
  crown: '#7c3aed',
  'chair-rail': '#db2777',
  casing: '#0891b2',
  other: '#64748b',
};

/* ---------------- geometry helpers ---------------- */

export interface HostGeom {
  a: Vec;
  b: Vec;
  dir: Vec;
  inward: Vec; // into the room (or left of a free wall)
  length: number;
  thickness: number;
  /** wall band lies on the outside (rooms) or centred (free walls) */
  centred: boolean;
}

export function hostGeom(p: FloorPlanProject, host: Opening['host']): HostGeom | null {
  if (host.kind === 'room') {
    const r = p.rooms.find((x) => x.id === host.id);
    if (!r || r.points.length < 3 || host.edge >= r.points.length) return null;
    const a = r.points[host.edge];
    const b = r.points[(host.edge + 1) % r.points.length];
    const dir = norm(sub(b, a));
    const sign = signedArea(r.points) > 0 ? 1 : -1;
    return { a, b, dir, inward: mul(perp(dir), sign), length: dist(a, b), thickness: p.settings.wallThickness, centred: false };
  }
  const w = p.walls.find((x) => x.id === host.id);
  if (!w) return null;
  const dir = norm(sub(w.b, w.a));
  return { a: w.a, b: w.b, dir, inward: perp(dir), length: dist(w.a, w.b), thickness: w.thickness, centred: true };
}

function shade(hex: string, amt: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v + (amt > 0 ? (255 - v) * amt : v * amt))));
  const r = ch((n >> 16) & 255);
  const g = ch((n >> 8) & 255);
  const b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

const pathOf = (pts: Vec[]) => polygonPath(pts);

/* ---------------- layers ---------------- */

export const RoomWalls = memo(function RoomWalls({ rooms, thickness, theme }: { rooms: Room[]; thickness: number; theme: Theme }) {
  return (
    <g>
      {rooms.map((r) =>
        r.hidden || r.points.length < 3 ? null : (
          <path
            key={r.id}
            d={`${pathOf(offsetPolygon(r.points, -thickness))}${pathOf(r.points.slice().reverse())}`}
            fill={theme.wall}
            fillRule="evenodd"
          />
        ),
      )}
    </g>
  );
});

function FlooringPieces({ room, project, theme, highlightCuts, scale }: { room: Room; project: FloorPlanProject; theme: Theme; highlightCuts: boolean; scale: number }) {
  const layout = roomLayoutCached(room, project);
  if (!layout || !room.flooring) return null;
  const mat = project.materials.find((m) => m.id === room.flooring!.materialId)!;
  const base = theme.name === 'blueprint' ? shade(mat.color, -0.35) : mat.color;
  const tints = [-0.06, 0.04, -0.02, 0.07, 0, -0.04, 0.02].map((t) => shade(base, t));
  const cut = highlightCuts ? shade(base, 0.45) : null;
  const clipId = `fc-${room.id}`;
  const showNums = room.flooring.showNumbers;
  const fs = 9 / scale;
  return (
    <g>
      <clipPath id={clipId}>
        <path d={pathOf(layout.clip)} />
      </clipPath>
      <g clipPath={`url(#${clipId})`}>
        <path d={pathOf(room.points)} fill={mat.grout > 0 ? shade(base, -0.25) : shade(base, -0.15)} />
        <g transform={`rotate(${layout.angle})`}>
          {layout.pieces.map((p, i) => (
            <rect
              key={i}
              x={p.u0}
              y={p.v0}
              width={p.u1 - p.u0}
              height={p.v1 - p.v0}
              fill={p.kind === 'cut' && cut ? cut : tints[(p.n * 3 + p.row) % tints.length]}
              stroke={mat.grout > 0 ? 'none' : shade(base, -0.3)}
              strokeWidth={0.5}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {showNums &&
            layout.pieces.map((p, i) => (
              <text
                key={`t${i}`}
                x={(p.u0 + p.u1) / 2}
                y={(p.v0 + p.v1) / 2}
                fontSize={fs}
                textAnchor="middle"
                dominantBaseline="central"
                fill="#000"
                fillOpacity={0.7}
              >
                {p.row ? `${p.row}.${p.n}` : p.n}
              </text>
            ))}
        </g>
      </g>
    </g>
  );
}

export const RoomFloors = memo(function RoomFloors({
  project,
  theme,
  showFlooring,
  highlightCuts,
  scale,
}: {
  project: FloorPlanProject;
  theme: Theme;
  showFlooring: boolean;
  highlightCuts: boolean;
  scale: number;
}) {
  return (
    <g>
      {project.rooms.map((r) =>
        r.hidden || r.points.length < 3 ? null : (
          <g key={r.id}>
            <path d={pathOf(r.points)} fill={r.color || theme.floor} data-kind="room" data-id={r.id} />
            {showFlooring && r.flooring && (
              <g pointerEvents="none">
                <FlooringPieces room={r} project={project} theme={theme} highlightCuts={highlightCuts} scale={scale} />
              </g>
            )}
          </g>
        ),
      )}
    </g>
  );
});

export function RoomOutlines({ rooms, theme }: { rooms: Room[]; theme: Theme }) {
  return (
    <g pointerEvents="none">
      {rooms.map((r) =>
        r.hidden || r.points.length < 3 ? null : (
          <path key={r.id} d={pathOf(r.points)} fill="none" stroke={theme.outline} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        ),
      )}
    </g>
  );
}

export function FreeWalls({ walls, theme }: { walls: Wall[]; theme: Theme }) {
  return (
    <g>
      {walls.map((w) => {
        if (w.hidden) return null;
        const d = norm(sub(w.b, w.a));
        const n = mul(perp(d), w.thickness / 2);
        const pts = [add(w.a, n), add(w.b, n), sub(w.b, n), sub(w.a, n)];
        return <path key={w.id} d={pathOf(pts)} fill={theme.wall} data-kind="wall" data-id={w.id} />;
      })}
    </g>
  );
}

export function TrimLayer({ project, scale }: { project: FloorPlanProject; scale: number }) {
  const byId = new Map(project.trims.map((t) => [t.id, t]));
  return (
    <g pointerEvents="none">
      {project.rooms.map((r) => {
        if (r.hidden || r.points.length < 3) return null;
        return r.trims.map((rt, k) => {
          const t = byId.get(rt.trimId);
          if (!t) return null;
          const inset = (2.5 + k * 3) / scale;
          const pts = offsetPolygon(r.points, inset);
          const color = TRIM_COLORS[t.kind];
          return pts.map((p, i) => {
            if (rt.excludeEdges.includes(i)) return null;
            const q = pts[(i + 1) % pts.length];
            return (
              <line
                key={`${r.id}-${k}-${i}`}
                x1={p.x}
                y1={p.y}
                x2={q.x}
                y2={q.y}
                stroke={color}
                strokeWidth={2}
                strokeDasharray={t.kind === 'crown' ? '6 3' : t.kind === 'chair-rail' ? '2 2' : undefined}
                vectorEffect="non-scaling-stroke"
              />
            );
          });
        });
      })}
    </g>
  );
}

export function OpeningShape({ o, project, theme, scale }: { o: Opening; project: FloorPlanProject; theme: Theme; scale: number }) {
  const g = hostGeom(project, o.host);
  if (!g) return null;
  const s = Math.max(0, o.t - o.width / 2);
  const e = Math.min(g.length, o.t + o.width / 2);
  const w = e - s;
  const A = add(g.a, mul(g.dir, s));
  const B = add(g.a, mul(g.dir, e));
  const out = mul(g.inward, -1);
  const t = g.thickness;
  const px = 1.5 / scale;
  // cut through the wall band (and the room outline)
  const cut = g.centred
    ? [add(A, mul(g.inward, t / 2 + px)), add(B, mul(g.inward, t / 2 + px)), add(B, mul(out, t / 2 + px)), add(A, mul(out, t / 2 + px))]
    : [add(A, mul(g.inward, px)), add(B, mul(g.inward, px)), add(B, mul(out, t + px)), add(A, mul(out, t + px))];
  const st = { stroke: theme.outline, strokeWidth: 1.2, vectorEffect: 'non-scaling-stroke' as const, fill: 'none' };
  const side = o.flipSide ? out : g.inward;
  const hingeAtEnd = !!o.flipHinge;
  const parts: React.ReactNode[] = [];
  const jambs = (
    <>
      <line x1={A.x} y1={A.y} x2={add(A, mul(out, g.centred ? t / 2 : t)).x} y2={add(A, mul(out, g.centred ? t / 2 : t)).y} {...st} />
      <line x1={B.x} y1={B.y} x2={add(B, mul(out, g.centred ? t / 2 : t)).x} y2={add(B, mul(out, g.centred ? t / 2 : t)).y} {...st} />
      {g.centred && (
        <>
          <line x1={A.x} y1={A.y} x2={add(A, mul(g.inward, t / 2)).x} y2={add(A, mul(g.inward, t / 2)).y} {...st} />
          <line x1={B.x} y1={B.y} x2={add(B, mul(g.inward, t / 2)).x} y2={add(B, mul(g.inward, t / 2)).y} {...st} />
        </>
      )}
    </>
  );
  const leaf = (H: Vec, toward: Vec, len: number, key: string) => {
    const tip = add(H, mul(side, len));
    const end = add(H, mul(toward, len));
    const sweep = signedTurn(side, toward) > 0 ? 1 : 0;
    return (
      <g key={key}>
        <line x1={H.x} y1={H.y} x2={tip.x} y2={tip.y} {...st} strokeWidth={1.8} />
        <path d={`M${tip.x},${tip.y}A${len},${len} 0 0 ${sweep} ${end.x},${end.y}`} {...st} strokeWidth={0.8} strokeDasharray="3 2" />
      </g>
    );
  };
  if (o.type === 'door') {
    const H = hingeAtEnd ? B : A;
    parts.push(leaf(H, hingeAtEnd ? mul(g.dir, -1) : g.dir, w, 'l'));
  } else if (o.type === 'double-door') {
    parts.push(leaf(A, g.dir, w / 2, 'l1'), leaf(B, mul(g.dir, -1), w / 2, 'l2'));
  } else if (o.type === 'slider' || o.type === 'pocket') {
    const off = (t * 0.25) as number;
    const o1 = g.centred ? 0 : -t / 2;
    const p1a = add(A, mul(g.inward, o1 + off));
    const p1b = add(A, add(mul(g.dir, w * 0.55), mul(g.inward, o1 + off)));
    const p2a = add(B, mul(g.inward, o1 - off));
    const p2b = add(B, add(mul(g.dir, -w * 0.55), mul(g.inward, o1 - off)));
    parts.push(
      <line key="p1" x1={p1a.x} y1={p1a.y} x2={p1b.x} y2={p1b.y} {...st} strokeWidth={2.2} strokeDasharray={o.type === 'pocket' ? '4 2' : undefined} />,
      <line key="p2" x1={p2a.x} y1={p2a.y} x2={p2b.x} y2={p2b.y} {...st} strokeWidth={2.2} />,
    );
  } else if (o.type === 'window') {
    const mid = g.centred ? 0 : -t / 2;
    const l1a = add(A, mul(g.inward, mid + t * 0.18));
    const l1b = add(B, mul(g.inward, mid + t * 0.18));
    const l2a = add(A, mul(g.inward, mid - t * 0.18));
    const l2b = add(B, mul(g.inward, mid - t * 0.18));
    parts.push(
      <line key="g1" x1={l1a.x} y1={l1a.y} x2={l1b.x} y2={l1b.y} {...st} />,
      <line key="g2" x1={l2a.x} y1={l2a.y} x2={l2b.x} y2={l2b.y} {...st} />,
    );
  }
  const win = o.type === 'window';
  return (
    <g data-kind="opening" data-id={o.id}>
      <path d={pathOf(cut)} fill={win ? theme.bg : theme.floor} />
      {win && (
        <path
          d={pathOf(
            g.centred
              ? [add(A, mul(g.inward, t / 2)), add(B, mul(g.inward, t / 2)), add(B, mul(out, t / 2)), add(A, mul(out, t / 2))]
              : [A, B, add(B, mul(out, t)), add(A, mul(out, t))],
          )}
          {...st}
          fill={theme.name === 'paper' ? '#e0f2fe' : theme.name === 'dark' ? '#1e3a5f' : '#2b5a9a'}
        />
      )}
      {jambs}
      {parts}
      {/* fat invisible hit target */}
      <path d={pathOf(cut)} fill="transparent" stroke="transparent" strokeWidth={10} vectorEffect="non-scaling-stroke" />
    </g>
  );
}

function signedTurn(a: Vec, b: Vec) {
  return a.x * b.y - a.y * b.x;
}

export function OpeningsLayer({ project, theme, scale }: { project: FloorPlanProject; theme: Theme; scale: number }) {
  return (
    <g>
      {project.openings.map((o) => (o.hidden ? null : <OpeningShape key={o.id} o={o} project={project} theme={theme} scale={scale} />))}
    </g>
  );
}

export function ItemShape({ it, theme, scale, showLabel }: { it: Item; theme: Theme; scale: number; showLabel: boolean }) {
  const f = FURNITURE_BY_KEY[it.type];
  const kind = f?.symbol ?? 'box';
  const fill = it.color || theme.itemFill;
  const fs = 10 / scale;
  const labelFits = Math.min(it.w, it.d) * scale > 26 && it.w * scale > it.name.length * 5.5;
  return (
    <g transform={`translate(${it.x},${it.y}) rotate(${it.rotation})`} data-kind="item" data-id={it.id}>
      <g transform={it.mirror ? 'scale(-1,1)' : undefined}>
        <FurnitureSymbol kind={kind} w={it.w} d={it.d} stroke={theme.itemStroke} fill={fill} />
      </g>
      {/* hit target */}
      <rect x={-it.w / 2} y={-it.d / 2} width={it.w} height={it.d} fill="transparent" />
      {showLabel && labelFits && (
        <text
          x={0}
          y={0}
          fontSize={fs}
          textAnchor="middle"
          dominantBaseline="central"
          fill={theme.subtext}
          transform={Math.abs(((it.rotation % 360) + 360) % 360 - 180) < 90 ? 'rotate(180)' : undefined}
          pointerEvents="none"
          style={{ paintOrder: 'stroke', stroke: fill === 'none' ? theme.bg : fill, strokeWidth: 3 / scale }}
        >
          {it.name}
        </text>
      )}
    </g>
  );
}

export function ItemsLayer({ items, theme, scale }: { items: Item[]; theme: Theme; scale: number }) {
  return (
    <g>
      {items.map((it) => (it.hidden ? null : <ItemShape key={it.id} it={it} theme={theme} scale={scale} showLabel />))}
    </g>
  );
}

export function RoomLabels({ project, theme, scale, units }: { project: FloorPlanProject; theme: Theme; scale: number; units: Units }) {
  const fs = 12 / scale;
  return (
    <g pointerEvents="none">
      {project.rooms.map((r) => {
        if (r.hidden || r.points.length < 3) return null;
        const c = labelPoint(r.points);
        const area = polygonArea(r.points);
        return (
          <g key={r.id} transform={`translate(${c.x},${c.y})`}>
            <text
              y={-fs * 0.2}
              fontSize={fs}
              fontWeight={600}
              textAnchor="middle"
              fill={theme.text}
              style={{ paintOrder: 'stroke', stroke: theme.bg, strokeWidth: 3 / scale, strokeOpacity: 0.85 }}
            >
              {r.name}
            </text>
            {project.settings.show.areas && (
              <text
                y={fs * 1.05}
                fontSize={fs * 0.85}
                textAnchor="middle"
                fill={theme.subtext}
                style={{ paintOrder: 'stroke', stroke: theme.bg, strokeWidth: 3 / scale, strokeOpacity: 0.85 }}
              >
                {formatArea(area, units)}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

/** Lengths written along the inside of every room edge. */
export function EdgeDims({ project, theme, scale, units }: { project: FloorPlanProject; theme: Theme; scale: number; units: Units }) {
  const fs = 10 / scale;
  return (
    <g pointerEvents="none">
      {project.rooms.map((r) => {
        if (r.hidden || r.points.length < 3) return null;
        const sign = signedArea(r.points) > 0 ? 1 : -1;
        return r.points.map((p, i) => {
          const q = r.points[(i + 1) % r.points.length];
          const L = dist(p, q);
          if (L * scale < 44) return null;
          const d = norm(sub(q, p));
          const inward = mul(perp(d), sign);
          const m = add(mul(add(p, q), 0.5), mul(inward, 9 / scale));
          let ang = (Math.atan2(d.y, d.x) * 180) / Math.PI;
          if (ang > 90.01 || ang < -89.99) ang += 180;
          return (
            <text
              key={`${r.id}-${i}`}
              transform={`translate(${m.x},${m.y}) rotate(${ang})`}
              fontSize={fs}
              textAnchor="middle"
              dominantBaseline="central"
              fill={theme.dim}
              style={{ paintOrder: 'stroke', stroke: theme.bg, strokeWidth: 3 / scale, strokeOpacity: 0.8 }}
              fontFamily="ui-monospace, monospace"
            >
              {formatLength(L, units)}
            </text>
          );
        });
      })}
    </g>
  );
}

export function DimensionLine({
  a,
  b,
  offset,
  theme,
  scale,
  units,
  id,
  color,
}: {
  a: Vec;
  b: Vec;
  offset: number;
  theme: Theme;
  scale: number;
  units: Units;
  id?: string;
  color?: string;
}) {
  const L = dist(a, b);
  if (L < 1e-6) return null;
  const d = norm(sub(b, a));
  const n = perp(d);
  const A = add(a, mul(n, offset));
  const B = add(b, mul(n, offset));
  const ext = mul(n, Math.sign(offset || 1) * (4 / scale));
  const tick = mul(add(d, n), 4 / scale);
  const c = color ?? theme.dim;
  const st = { stroke: c, strokeWidth: 1, vectorEffect: 'non-scaling-stroke' as const };
  let ang = (Math.atan2(d.y, d.x) * 180) / Math.PI;
  if (ang > 90.01 || ang < -89.99) ang += 180;
  const mid = mul(add(A, B), 0.5);
  const fs = 11 / scale;
  return (
    <g data-kind={id ? 'dim' : undefined} data-id={id}>
      <line x1={a.x} y1={a.y} x2={add(A, ext).x} y2={add(A, ext).y} {...st} strokeOpacity={0.6} />
      <line x1={b.x} y1={b.y} x2={add(B, ext).x} y2={add(B, ext).y} {...st} strokeOpacity={0.6} />
      <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} {...st} />
      <line x1={A.x - tick.x} y1={A.y - tick.y} x2={A.x + tick.x} y2={A.y + tick.y} {...st} strokeWidth={1.4} />
      <line x1={B.x - tick.x} y1={B.y - tick.y} x2={B.x + tick.x} y2={B.y + tick.y} {...st} strokeWidth={1.4} />
      <text
        transform={`translate(${mid.x},${mid.y}) rotate(${ang})`}
        y={-3 / scale}
        fontSize={fs}
        textAnchor="middle"
        fill={c}
        fontFamily="ui-monospace, monospace"
        style={{ paintOrder: 'stroke', stroke: theme.bg, strokeWidth: 3 / scale }}
      >
        {formatLength(L, units)}
      </text>
      {id && <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke="transparent" strokeWidth={10} vectorEffect="non-scaling-stroke" />}
    </g>
  );
}

export function DimsLayer({ dims, theme, scale, units }: { dims: Dimension[]; theme: Theme; scale: number; units: Units }) {
  return (
    <g>
      {dims.map((d) => (d.hidden ? null : <DimensionLine key={d.id} id={d.id} a={d.a} b={d.b} offset={d.offset} theme={theme} scale={scale} units={units} />))}
    </g>
  );
}

export function wrapText(text: string, maxChars: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      if (!word) continue;
      if ((line + ' ' + word).trim().length > maxChars && line) {
        out.push(line);
        line = word;
      } else line = (line + ' ' + word).trim();
    }
    out.push(line);
  }
  return out.slice(0, 8);
}

/** Notes keep a constant on-screen size. */
export function NoteShape({ n, theme, scale, sel }: { n: Note; theme: Theme; scale: number; sel?: boolean }) {
  const lines = wrapText(n.text || 'Note', 28);
  const lh = 13;
  const w = Math.max(...lines.map((l) => l.length), 4) * 6.3 + 12;
  const h = lines.length * lh + 8;
  return (
    <g transform={`translate(${n.x},${n.y}) scale(${1 / scale})`} data-kind="note" data-id={n.id}>
      <circle r={4} fill={n.color || '#f59e0b'} stroke={theme.outline} strokeWidth={1} />
      <line x1={0} y1={0} x2={10} y2={-10} stroke={theme.outline} strokeWidth={1} />
      <rect x={10} y={-10 - h} width={w} height={h} rx={3} fill={theme.note} stroke={sel ? theme.sel : n.color || '#d97706'} strokeWidth={sel ? 2 : 1} />
      {lines.map((l, i) => (
        <text key={i} x={16} y={-10 - h + 4 + (i + 1) * lh - 3} fontSize={11.5} fill={theme.noteText}>
          {l}
        </text>
      ))}
    </g>
  );
}

export function ItemNotes({ items, theme, scale }: { items: Item[]; theme: Theme; scale: number }) {
  return (
    <g pointerEvents="none">
      {items.map((it) =>
        it.showNote && it.notes && !it.hidden ? (
          <NoteShape key={it.id} n={{ id: it.id, x: it.x, y: it.y, text: it.notes }} theme={theme} scale={scale} />
        ) : null,
      )}
    </g>
  );
}

/** Everything except the grid and interactive overlays. */
export function PlanDrawing({
  project,
  theme,
  scale,
  highlightCuts = true,
  sel,
}: {
  project: FloorPlanProject;
  theme: Theme;
  scale: number;
  highlightCuts?: boolean;
  sel?: { kind: string; id: string }[];
}) {
  const sh = project.settings.show;
  const units = project.settings.units;
  const noteSel = new Set((sel ?? []).filter((s) => s.kind === 'note').map((s) => s.id));
  return (
    <g>
      <RoomWalls rooms={project.rooms} thickness={project.settings.wallThickness} theme={theme} />
      <RoomFloors project={project} theme={theme} showFlooring={sh.flooring} highlightCuts={highlightCuts} scale={scale} />
      <RoomOutlines rooms={project.rooms} theme={theme} />
      <FreeWalls walls={project.walls} theme={theme} />
      {sh.trim && <TrimLayer project={project} scale={scale} />}
      {sh.openings && <OpeningsLayer project={project} theme={theme} scale={scale} />}
      {sh.items && <ItemsLayer items={project.items} theme={theme} scale={scale} />}
      {sh.dims && <EdgeDims project={project} theme={theme} scale={scale} units={units} />}
      <RoomLabels project={project} theme={theme} scale={scale} units={units} />
      {sh.dims && <DimsLayer dims={project.dimensions} theme={theme} scale={scale} units={units} />}
      {sh.notes && (
        <g>
          {sh.items && <ItemNotes items={project.items} theme={theme} scale={scale} />}
          {project.notes.map((n) => (n.hidden ? null : <NoteShape key={n.id} n={n} theme={theme} scale={scale} sel={noteSel.has(n.id)} />))}
        </g>
      )}
    </g>
  );
}
