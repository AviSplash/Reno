import type { Opening, PaintMaterial, Room, RoomPaint, RoomTrim, TrimMaterial } from './model';
import { cornerTypes, dist, polygonArea } from './geometry';
import { pack1D, type Pack1DResult } from './packing';
import { SQIN_PER_SQFT } from './units';

export const TRIM_KERF = 0.125;

export const DOOR_TYPES: Opening['type'][] = ['door', 'double-door', 'slider', 'pocket', 'opening'];

export interface TrimSegment {
  roomId: string;
  roomName: string;
  edge: number;
  length: number;
}

export interface RoomTrimResult {
  trimId: string;
  segments: TrimSegment[];
  totalLength: number;
  insideCorners: number;
  outsideCorners: number;
}

/** Openings that sit on a given room edge. */
export function openingsOnEdge(openings: Opening[], roomId: string, edge: number) {
  return openings.filter((o) => o.host.kind === 'room' && o.host.id === roomId && o.host.edge === edge && !o.hidden);
}

export function roomTrimSegments(room: Room, rt: RoomTrim, openings: Opening[]): RoomTrimResult {
  const pts = room.points;
  const n = pts.length;
  const segments: TrimSegment[] = [];
  for (let i = 0; i < n; i++) {
    if (rt.excludeEdges.includes(i)) continue;
    const L = dist(pts[i], pts[(i + 1) % n]);
    if (L < 0.5) continue;
    let ranges: [number, number][] = [[0, L]];
    if (rt.skipDoors) {
      for (const o of openingsOnEdge(openings, room.id, i)) {
        if (!DOOR_TYPES.includes(o.type)) continue;
        const s = o.t - o.width / 2;
        const e = o.t + o.width / 2;
        ranges = ranges.flatMap(([a, b]) => {
          if (e <= a || s >= b) return [[a, b] as [number, number]];
          const out: [number, number][] = [];
          if (s > a) out.push([a, s]);
          if (e < b) out.push([e, b]);
          return out;
        });
      }
    }
    for (const [a, b] of ranges) if (b - a >= 0.5) segments.push({ roomId: room.id, roomName: room.name, edge: i, length: b - a });
  }
  // Corners where both neighbouring edges carry trim.
  const types = cornerTypes(pts);
  let inside = 0;
  let outside = 0;
  for (let i = 0; i < n; i++) {
    const prevEdge = (i - 1 + n) % n;
    if (rt.excludeEdges.includes(i) || rt.excludeEdges.includes(prevEdge)) continue;
    if (types[i] === 'inside') inside++;
    else if (types[i] === 'outside') outside++;
  }
  return {
    trimId: rt.trimId,
    segments,
    totalLength: segments.reduce((s, x) => s + x.length, 0),
    insideCorners: inside,
    outsideCorners: outside,
  };
}

/** Pieces of casing for one opening (one side). */
export function casingPieces(o: Opening, casingWidth: number): number[] {
  const cw = casingWidth;
  if (o.type === 'window') {
    // picture-frame: 2 legs + head + bottom
    return [o.height + 2 * cw, o.height + 2 * cw, o.width + 2 * cw, o.width + 2 * cw];
  }
  // doors: two legs + head
  return [o.height + cw, o.height + cw, o.width + 2 * cw];
}

export interface TrimTotal {
  trim: TrimMaterial;
  segments: TrimSegment[];
  pieces: { length: number; label: string }[];
  totalLength: number;
  pack: Pack1DResult<string>;
  sticks: number;
  orderSticks: number;
  cost: number;
  insideCorners: number;
  outsideCorners: number;
}

/** Combine all rooms and openings that use the trim and work out the sticks to buy. */
export function trimTotal(
  trim: TrimMaterial,
  rooms: Room[],
  openings: Opening[],
): TrimTotal {
  const segments: TrimSegment[] = [];
  const pieces: { length: number; label: string }[] = [];
  let inside = 0;
  let outside = 0;
  for (const room of rooms) {
    if (room.hidden) continue;
    for (const rt of room.trims) {
      if (rt.trimId !== trim.id) continue;
      const r = roomTrimSegments(room, rt, openings);
      segments.push(...r.segments);
      inside += r.insideCorners;
      outside += r.outsideCorners;
      for (const s of r.segments) pieces.push({ length: s.length, label: `${room.name} · wall ${s.edge + 1}` });
    }
  }
  for (const o of openings) {
    if (o.hidden || o.casingId !== trim.id) continue;
    const sides = o.casingSides ?? 2;
    for (let s = 0; s < sides; s++)
      for (const p of casingPieces(o, trim.height)) pieces.push({ length: p, label: `${o.type} casing` });
  }
  const pack = pack1D(
    pieces.map((p) => ({ length: p.length, ref: p.label })),
    trim.stickLength,
    TRIM_KERF,
    true,
  );
  const sticks = pack.bins.length;
  const orderSticks = sticks ? Math.ceil(sticks * (1 + Math.max(0, trim.overagePct) / 100) - 1e-9) : 0;
  return {
    trim,
    segments,
    pieces,
    totalLength: pieces.reduce((s, p) => s + p.length, 0),
    pack,
    sticks,
    orderSticks,
    cost: orderSticks * trim.price,
    insideCorners: inside,
    outsideCorners: outside,
  };
}

/* ------------------------------------------------------------------ */
/* Paint                                                               */
/* ------------------------------------------------------------------ */

export interface PaintAreas {
  wallSqft: number;
  ceilingSqft: number;
}

export function roomPaintAreas(room: Room, openings: Opening[], defaultCeiling: number): PaintAreas {
  const h = room.ceilingHeight ?? defaultCeiling;
  const pts = room.points;
  let per = 0;
  for (let i = 0; i < pts.length; i++) per += dist(pts[i], pts[(i + 1) % pts.length]);
  let openArea = 0;
  for (const o of openings) {
    if (o.host.kind !== 'room' || o.host.id !== room.id || o.hidden) continue;
    openArea += o.width * Math.min(o.height, h);
  }
  return {
    wallSqft: Math.max(0, per * h - openArea) / SQIN_PER_SQFT,
    ceilingSqft: polygonArea(pts) / SQIN_PER_SQFT,
  };
}

export interface PaintTotal {
  paint: PaintMaterial;
  sqft: number;
  gallons: number;
  buyGallons: number;
  cost: number;
  rooms: string[];
}

export function paintTotals(
  paints: PaintMaterial[],
  rooms: Room[],
  openings: Opening[],
  defaultCeiling: number,
): PaintTotal[] {
  const acc = new Map<string, { sqft: number; rooms: Set<string> }>();
  const addTo = (id: string | undefined, sqft: number, room: string) => {
    if (!id || sqft <= 0) return;
    const e = acc.get(id) ?? { sqft: 0, rooms: new Set<string>() };
    e.sqft += sqft;
    e.rooms.add(room);
    acc.set(id, e);
  };
  for (const room of rooms) {
    const p: RoomPaint | null | undefined = room.paint;
    if (!p || room.hidden) continue;
    const a = roomPaintAreas(room, openings, defaultCeiling);
    const coats = Math.max(1, p.coats || 1);
    if (p.walls) addTo(p.paintId, a.wallSqft * coats, room.name);
    if (p.ceiling) addTo(p.ceilingPaintId || p.paintId, a.ceilingSqft * coats, room.name);
  }
  const out: PaintTotal[] = [];
  for (const paint of paints) {
    const e = acc.get(paint.id);
    if (!e) continue;
    const gallons = e.sqft / Math.max(1, paint.coverage);
    const buyGallons = Math.max(1, Math.ceil(gallons - 1e-9));
    out.push({ paint, sqft: e.sqft, gallons, buyGallons, cost: buyGallons * paint.price, rooms: [...e.rooms] });
  }
  return out;
}
