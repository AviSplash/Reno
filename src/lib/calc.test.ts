import { describe, expect, it } from 'vitest';
import { formatImperial, formatMetric, parseLength } from './units';
import { clipToRect, cornerTypes, offsetPolygon, polygonArea, stretchEdge } from './geometry';
import { herringboneRects, layoutFlooring, flooringQuantity, defaultPlan } from './flooring';
import { flooringCatalog, newFloorPlan, newWoodProject, rectRoom, trimCatalog } from './catalog';
import type { FlooringMaterial, Vec } from './model';
import { pack1D, pack2D } from './packing';
import { roomTrimSegments, trimTotal } from './finishes';
import { planEstimate } from './estimate';
import { cutList, partBounds, partCorners, stockPlans } from './wood';
import { axisQuat, rotateParts } from './woodRotate';
import { Vector3 } from 'three';
import { detectKind, normalizeUrl, youtubeId } from './links';

const rect = (w: number, h: number): Vec[] => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: h },
  { x: 0, y: h },
];
const lShape: Vec[] = [
  { x: 0, y: 0 },
  { x: 240, y: 0 },
  { x: 240, y: 96 },
  { x: 120, y: 96 },
  { x: 120, y: 180 },
  { x: 0, y: 180 },
];

const mat = (over: Partial<FlooringMaterial>): FlooringMaterial => ({
  id: 'm',
  name: 'test',
  type: 'plank',
  length: 48,
  width: 7,
  grout: 0,
  piecesPerBox: 10,
  price: 2,
  priceUnit: 'sqft',
  overagePct: 0,
  color: '#000',
  links: [],
  accessories: [],
  ...over,
});

/** Sum of every piece's area inside the clip polygon. Must equal the clip area (no gaps, no overlaps). */
function coveredArea(layout: ReturnType<typeof layoutFlooring>, angle = 0) {
  const poly = layout.clip.map((p) => {
    const r = (-angle * Math.PI) / 180;
    return { x: p.x * Math.cos(r) - p.y * Math.sin(r), y: p.x * Math.sin(r) + p.y * Math.cos(r) };
  });
  let s = 0;
  for (const pc of layout.pieces) s += polygonArea(clipToRect(poly, pc.u0, pc.v0, pc.u1, pc.v1));
  return s;
}

describe('units', () => {
  it('parses imperial lengths', () => {
    expect(parseLength(`10'`)).toBe(120);
    expect(parseLength(`10' 6"`)).toBe(126);
    expect(parseLength(`10'6`)).toBe(126);
    expect(parseLength(`10'-6 1/2"`)).toBe(126.5);
    expect(parseLength(`5 3/8"`)).toBe(5.375);
    expect(parseLength(`3/8`)).toBe(0.375);
    expect(parseLength(`10`, 'ft')).toBe(120);
    expect(parseLength(`10.5 ft`)).toBe(126);
    expect(parseLength(`126in`)).toBe(126);
    expect(parseLength(`10' + 4"`)).toBe(124);
    expect(parseLength(`12' - 6"`)).toBe(138);
    expect(parseLength('abc')).toBeNull();
    expect(parseLength('')).toBeNull();
  });
  it('parses metric lengths', () => {
    expect(parseLength('1m')).toBeCloseTo(39.3701, 3);
    expect(parseLength('254mm')).toBeCloseTo(10, 6);
    expect(parseLength('2.54 cm')).toBeCloseTo(1, 6);
    expect(parseLength('3', 'm')).toBeCloseTo(118.11, 2);
  });
  it('formats imperial lengths with fractions', () => {
    expect(formatImperial(126)).toBe(`10' 6"`);
    expect(formatImperial(120)).toBe(`10'`);
    expect(formatImperial(5.375)).toBe(`5 3/8"`);
    expect(formatImperial(0.5)).toBe(`1/2"`);
    expect(formatImperial(126.5, { style: 'in' })).toBe(`126 1/2"`);
    expect(formatImperial(11.999)).toBe(`1'`);
  });
  it('formats metric lengths', () => {
    expect(formatMetric(39.37007874)).toBe('1 m');
    expect(formatMetric(10)).toBe('25.4 cm');
  });
});

describe('geometry', () => {
  it('offsets polygons inward', () => {
    expect(polygonArea(offsetPolygon(rect(120, 120), 1))).toBeCloseTo(118 * 118, 6);
    expect(polygonArea(offsetPolygon(rect(120, 120), -4))).toBeCloseTo(128 * 128, 6);
    const l = offsetPolygon(lShape, 0.25);
    expect(polygonArea(l)).toBeLessThan(polygonArea(lShape));
  });
  it('finds inside and outside corners', () => {
    const t = cornerTypes(lShape);
    expect(t.filter((x) => x === 'inside').length).toBe(5);
    expect(t.filter((x) => x === 'outside').length).toBe(1);
  });
  it('stretches a room edge and keeps it closed', () => {
    const s = stretchEdge(rect(120, 100), 0, 144);
    expect(s[1]).toEqual({ x: 144, y: 0 });
    expect(s[2]).toEqual({ x: 144, y: 100 });
    expect(polygonArea(s)).toBe(14400);
  });
});

describe('flooring layout', () => {
  it('exact grid of 12x12 tiles in a 10x10 room', () => {
    const m = mat({ type: 'tile', length: 12, width: 12 });
    const l = layoutFlooring(rect(120, 120), m, { ...defaultPlan(m), gap: 0, pattern: 'stack' });
    expect(l.fullCount).toBe(100);
    expect(l.cutCount).toBe(0);
    expect(l.newPieces).toBe(100);
  });

  it('balances first and last rows', () => {
    const m = mat({ type: 'tile', length: 12, width: 12 });
    const l = layoutFlooring(rect(126, 126), m, { ...defaultPlan(m), gap: 0, pattern: 'stack', balanceRows: true });
    expect(l.firstRowWidth).toBeCloseTo(9, 6);
    expect(l.lastRowWidth).toBeCloseTo(9, 6);
  });

  for (const pattern of ['stagger', 'brick', 'third', 'stack', 'herringbone'] as const) {
    it(`${pattern} covers a rectangle and an L-shape exactly`, () => {
      const m = mat({ length: 36, width: 6 });
      for (const room of [rect(120, 120), lShape]) {
        for (const angle of [0, 90, 45, 30]) {
          const plan = { ...defaultPlan(m), pattern, angle, gap: 0.25 };
          const l = layoutFlooring(room, m, plan);
          expect(coveredArea(l, angle)).toBeCloseTo(l.areaSqIn, 0);
        }
      }
    });
  }

  it('staggered planks keep joints apart and reuse offcuts', () => {
    const m = mat({ length: 48, width: 7 });
    const plan = { ...defaultPlan(m), gap: 0.25, minStagger: 6, minPiece: 8 };
    const l = layoutFlooring(rect(120, 120), m, plan);
    // every row: pieces >= minPiece unless the row is shorter than a plank
    for (const r of l.rows) for (const p of r.pieces) expect(p.len).toBeGreaterThanOrEqual(8 - 1e-6);
    expect(l.offcutsUsed).toBeGreaterThan(0);
    // close to area/plank area, with little waste
    const ideal = (119.5 * 119.5) / (48 * 7);
    expect(l.newPieces).toBeGreaterThanOrEqual(Math.ceil(ideal));
    expect(l.newPieces).toBeLessThanOrEqual(Math.ceil(ideal * 1.12));
    // joints of neighbouring rows are at least 6" apart
    const joints = l.rows.map((r) => {
      const js: number[] = [];
      let pos = 0;
      for (const p of r.pieces.slice(0, -1)) {
        pos += p.len;
        js.push(pos);
      }
      return js;
    });
    for (let i = 1; i < joints.length; i++)
      for (const a of joints[i]) for (const b of joints[i - 1]) expect(Math.abs(a - b)).toBeGreaterThanOrEqual(6 - 1e-6);
  });

  it('herringbone lattice has no overlaps', () => {
    const rs = herringboneRects(36, 6, 0, 0, 0, 100, 100, 0, 0);
    let overlap = 0;
    for (let i = 0; i < rs.length; i++)
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i];
        const b = rs[j];
        const w = Math.min(a.u1, b.u1) - Math.max(a.u0, b.u0);
        const h = Math.min(a.v1, b.v1) - Math.max(a.v0, b.v0);
        if (w > 1e-6 && h > 1e-6) overlap += w * h;
      }
    expect(overlap).toBe(0);
  });

  it('sheet goods produce strips of the roll width', () => {
    const m = mat({ type: 'sheet', length: 1200, width: 144, priceUnit: 'sqft', price: 1 });
    const l = layoutFlooring(rect(240, 200), m, { ...defaultPlan(m), gap: 0, balanceRows: false });
    expect(l.rows.length).toBe(2);
    expect(l.sheetLength).toBeCloseTo(2 * (240 + 6), 6);
  });

  it('computes boxes and cost', () => {
    const m = mat({ piecesPerBox: 10, overagePct: 10, price: 2, priceUnit: 'sqft' });
    const q = flooringQuantity(m, 45, 120 * 120);
    expect(q.orderPieces).toBe(50);
    expect(q.boxes).toBe(5);
    expect(q.cost).toBeCloseTo(5 * 10 * ((48 * 7) / 144) * 2, 6);
  });
});

describe('packing', () => {
  it('1D first-fit decreasing with kerf', () => {
    const r = pack1D(
      [47, 47, 30, 30, 20].map((l) => ({ length: l, ref: l })),
      96,
      0.125,
    );
    expect(r.bins.length).toBe(2);
    for (const b of r.bins) expect(b.used).toBeLessThanOrEqual(96);
  });
  it('1D splits oversize trim runs', () => {
    const r = pack1D([{ length: 200, ref: 'wall' }], 96, 0.125);
    expect(r.bins.length).toBe(3);
  });
  it('2D packs plywood parts without overlap', () => {
    const items = [
      { w: 11.25, h: 72, ref: 'a', canRotate: true },
      { w: 11.25, h: 72, ref: 'b', canRotate: true },
      { w: 11.25, h: 34.5, ref: 'c', canRotate: true },
      { w: 11.25, h: 34.5, ref: 'd', canRotate: true },
      { w: 11.25, h: 34.5, ref: 'e', canRotate: true },
      { w: 11.25, h: 34.5, ref: 'f', canRotate: true },
      { w: 11.25, h: 34.5, ref: 'g', canRotate: true },
    ];
    const r = pack2D(items, 48, 96, 0.125);
    expect(r.sheets.length).toBe(1);
    const ps = r.sheets[0].placed;
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i];
      expect(a.x + a.w).toBeLessThanOrEqual(48 + 1e-6);
      expect(a.y + a.h).toBeLessThanOrEqual(96 + 1e-6);
      for (let j = i + 1; j < ps.length; j++) {
        const b = ps[j];
        const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        expect(w > 1e-6 && h > 1e-6).toBe(false);
      }
    }
  });
});

describe('trim', () => {
  it('subtracts doors and counts corners', () => {
    const room = rectRoom('R', 0, 0, 120, 120);
    const openings = [
      { id: 'd', type: 'door' as const, host: { kind: 'room' as const, id: room.id, edge: 0 }, t: 60, width: 32, height: 80 },
    ];
    const r = roomTrimSegments(room, { trimId: 't', excludeEdges: [], skipDoors: true }, openings);
    expect(r.totalLength).toBeCloseTo(480 - 32, 6);
    expect(r.insideCorners).toBe(4);
    const crown = roomTrimSegments(room, { trimId: 't', excludeEdges: [2], skipDoors: false }, openings);
    expect(crown.totalLength).toBe(360);
    expect(crown.insideCorners).toBe(2);
  });
  it('packs sticks across rooms', () => {
    const t = { ...trimCatalog()[0], overagePct: 0 }; // 16 ft sticks
    const room = { ...rectRoom('R', 0, 0, 120, 120), trims: [{ trimId: t.id, excludeEdges: [], skipDoors: false }] };
    const tt = trimTotal(t, [room], []);
    expect(tt.sticks).toBe(4); // 4 × 120" pieces, one per 192" stick
  });
});

describe('estimate', () => {
  it('builds a shopping list for the sample project', () => {
    const p = newFloorPlan('Sample', true);
    const e = planEstimate(p);
    expect(e.flooring.length).toBe(2);
    expect(e.lines.some((l) => l.category === 'Trim & molding')).toBe(true);
    expect(e.lines.some((l) => l.category === 'Paint')).toBe(true);
    expect(e.total).toBeGreaterThan(0);
    for (const l of e.lines) expect(Number.isFinite(l.total)).toBe(true);
  });
  it('catalog materials are usable', () => {
    for (const m of flooringCatalog()) {
      const l = layoutFlooring(rect(144, 120), m, defaultPlan(m));
      expect(l.pieces.length).toBeGreaterThan(0);
    }
  });
});

describe('woodworking', () => {
  it('builds a cut list and packs a bookshelf', () => {
    const p = newWoodProject('Shelf', 'bookshelf');
    const rows = cutList(p);
    const shelf = rows.find((r) => r.names.includes('Shelf 1'))!;
    expect(shelf.qty).toBe(3);
    const plans = stockPlans(p);
    const ply = plans.find((x) => x.stock.name === 'Plywood 3/4"')!;
    expect(ply.count).toBeGreaterThanOrEqual(1);
    expect(ply.count).toBeLessThanOrEqual(2);
    expect(plans.every((x) => x.oversize.length === 0)).toBe(true);
  });
  it('rotated part bounds', () => {
    const p = newWoodProject('W', 'workbench');
    const leg = { ...p.parts[0], rot: { x: 0, y: 0, z: 90 } };
    const b = partBounds(leg);
    expect(b.max.x - b.min.x).toBeCloseTo(leg.size.y, 6);
    expect(b.max.y - b.min.y).toBeCloseTo(leg.size.x, 6);
  });
  it('rotating about a world axis moves every corner the same way', () => {
    const part = { ...newWoodProject('W', 'workbench').parts[0], pos: { x: 3, y: -2, z: 5 }, size: { x: 30, y: 3.5, z: 1.5 }, rot: { x: 20, y: -35, z: 70 } };
    const pivot = { x: 10, y: 4, z: -1 };
    for (const [axis, deg] of [[{ x: 0, y: 0, z: 1 }, 90], [{ x: 0, y: 1, z: 0 }, -45], [{ x: 1, y: 2, z: -0.5 }, 133]] as const) {
      const q = axisQuat(axis, deg);
      const next = { ...part, ...rotateParts([part], q, pivot).get(part.id)! };
      const want = partCorners(part).map((c) => new Vector3(c.x - pivot.x, c.y - pivot.y, c.z - pivot.z).applyQuaternion(q).add(new Vector3(pivot.x, pivot.y, pivot.z)));
      const got = partCorners(next);
      // same box (angles are kept to 1/10000°), though the corner order can differ once they are re-expressed
      for (const w of want) expect(got.some((g) => Math.hypot(g.x - w.x, g.y - w.y, g.z - w.z) < 1e-3)).toBe(true);
    }
  });
  it('turning a flat part in the top view only changes its Z tilt', () => {
    const part = { ...newWoodProject('W', 'workbench').parts[0], pos: { x: 0, y: 0, z: 0 }, size: { x: 24, y: 4, z: 1 }, rot: { x: 0, y: 0, z: 0 } };
    const r = rotateParts([part], axisQuat({ x: 0, y: 0, z: 1 }, 30), { x: 12, y: 2, z: 0.5 }).get(part.id)!;
    expect(r.rot).toEqual({ x: 0, y: 0, z: 30 });
    expect(r.pos.x).toBeCloseTo(0, 9);
    expect(r.pos.y).toBeCloseTo(0, 9);
  });
  it('workbench 2x4s fit 8 ft boards', () => {
    const p = newWoodProject('W', 'workbench');
    const plan = stockPlans(p).find((x) => x.stock.name === '2x4')!;
    expect(plan.oversize.length).toBe(0);
    expect(plan.count).toBeGreaterThanOrEqual(5);
    expect(plan.count).toBeLessThanOrEqual(6);
  });
});

describe('links', () => {
  it('detects link kinds', () => {
    expect(youtubeId('https://www.youtube.com/watch?v=abcdefghijk')).toBe('abcdefghijk');
    expect(youtubeId('https://youtu.be/abcdefghijk?t=30')).toBe('abcdefghijk');
    expect(detectKind('https://www.homedepot.com/p/123')).toBe('store');
    expect(detectKind('https://www.amazon.com/dp/B0')).toBe('store');
    expect(detectKind('https://www.lowes.com/pd/x')).toBe('store');
    expect(detectKind('https://example.com/guide')).toBe('guide');
    expect(normalizeUrl('homedepot.com')).toBe('https://homedepot.com/');
    expect(normalizeUrl('javascript:alert(1)')).toBeNull();
  });
});
