import type { FloorPlanProject, FlooringMaterial, Link, Room } from './model';
import { flooringQuantity, layoutFlooring, type FlooringLayout, type FlooringQuantity } from './flooring';
import { DOOR_TYPES, paintTotals, trimTotal, type PaintTotal, type TrimTotal } from './finishes';
import { perimeter } from './geometry';
import { SQIN_PER_SQFT } from './units';

export interface LineItem {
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

export interface FlooringTotal {
  material: FlooringMaterial;
  rooms: { room: Room; layout: FlooringLayout }[];
  areaSqIn: number;
  pieces: number;
  quantity: FlooringQuantity;
}

export interface PlanEstimate {
  flooring: FlooringTotal[];
  trims: TrimTotal[];
  paints: PaintTotal[];
  lines: LineItem[];
  subtotal: number;
  tax: number;
  total: number;
}

export type LayoutCache = Map<string, FlooringLayout>;

export function roomLayout(room: Room, project: FloorPlanProject, cache?: LayoutCache): FlooringLayout | null {
  if (!room.flooring) return null;
  const mat = project.materials.find((m) => m.id === room.flooring!.materialId);
  if (!mat) return null;
  const cached = cache?.get(room.id);
  if (cached) return cached;
  const l = layoutFlooring(room.points, mat, room.flooring);
  cache?.set(room.id, l);
  return l;
}

export function planEstimate(project: FloorPlanProject, cache?: LayoutCache): PlanEstimate {
  const lines: LineItem[] = [];
  const rooms = project.rooms.filter((r) => !r.hidden);

  // Flooring, grouped by material so boxes are rounded once for the whole job.
  const flooring: FlooringTotal[] = [];
  for (const mat of project.materials) {
    const using = rooms.filter((r) => r.flooring?.materialId === mat.id);
    if (!using.length) continue;
    const entries = using.map((room) => ({ room, layout: roomLayout(room, project, cache)! })).filter((e) => e.layout);
    const pieces = entries.reduce((s, e) => s + e.layout.newPieces, 0);
    const areaSqIn = entries.reduce((s, e) => s + e.layout.areaSqIn, 0);
    const sheetLen = entries.reduce((s, e) => s + (e.layout.sheetLength ?? 0), 0);
    const quantity = flooringQuantity(mat, pieces, areaSqIn, sheetLen);
    flooring.push({ material: mat, rooms: entries, areaSqIn, pieces, quantity });
    const roomNames = using.map((r) => r.name).join(', ');
    if (mat.type === 'sheet') {
      lines.push({
        key: `floor:${mat.id}`,
        category: 'Flooring',
        name: mat.name,
        qty: Math.ceil(quantity.purchaseSqft),
        unit: 'sq ft',
        unitPrice: mat.priceUnit === 'sqft' ? mat.price : quantity.cost / Math.max(1, quantity.purchaseSqft),
        total: quantity.cost,
        detail: `${(sheetLen / 12).toFixed(1)} linear ft of ${mat.width / 12} ft roll · ${roomNames}`,
        links: mat.links,
      });
    } else {
      const unitPrice = mat.priceUnit === 'box' ? mat.price : mat.priceUnit === 'sqft' ? mat.price * quantity.boxSqft : mat.price * mat.piecesPerBox;
      lines.push({
        key: `floor:${mat.id}`,
        category: 'Flooring',
        name: mat.name,
        qty: quantity.boxes,
        unit: 'box',
        unitPrice,
        total: quantity.cost,
        detail: `${pieces} pieces from layout + ${mat.overagePct}% = ${quantity.orderPieces} · ${quantity.purchaseSqft.toFixed(1)} sq ft · ${roomNames}`,
        links: mat.links,
      });
    }
    // Accessories
    const areaSqft = areaSqIn / SQIN_PER_SQFT;
    const perimFt = using.reduce((s, r) => s + perimeter(r.points), 0) / 12;
    const doors = project.openings.filter(
      (o) => o.host.kind === 'room' && using.some((r) => r.id === o.host.id) && DOOR_TYPES.includes(o.type) && !o.hidden,
    ).length;
    for (const a of mat.accessories) {
      let qty = 0;
      if (a.basis === 'area') qty = Math.ceil(areaSqft / Math.max(a.perUnit, 1e-6) - 1e-9);
      else if (a.basis === 'perimeter') qty = Math.ceil(perimFt / Math.max(a.perUnit, 1e-6) - 1e-9);
      else if (a.basis === 'doorway') qty = doors * a.perUnit;
      else qty = a.perUnit;
      if (qty <= 0) continue;
      lines.push({
        key: `acc:${mat.id}:${a.id}`,
        category: 'Flooring supplies',
        name: a.name,
        qty,
        unit: a.unitName,
        unitPrice: a.price,
        total: qty * a.price,
        detail: `for ${mat.name}`,
        links: a.links,
      });
    }
  }

  // Trim
  const trims: TrimTotal[] = [];
  for (const t of project.trims) {
    const used = rooms.some((r) => r.trims.some((rt) => rt.trimId === t.id)) || project.openings.some((o) => o.casingId === t.id);
    if (!used) continue;
    const tt = trimTotal(t, rooms, project.openings);
    if (!tt.pieces.length) continue;
    trims.push(tt);
    lines.push({
      key: `trim:${t.id}`,
      category: 'Trim & molding',
      name: t.name,
      qty: tt.orderSticks,
      unit: 'stick',
      unitPrice: t.price,
      total: tt.cost,
      detail: `${(tt.totalLength / 12).toFixed(1)} linear ft · ${tt.insideCorners} inside / ${tt.outsideCorners} outside corners`,
      links: t.links,
    });
  }

  // Paint
  const paints = paintTotals(project.paints, rooms, project.openings, project.settings.ceilingHeight);
  for (const p of paints) {
    lines.push({
      key: `paint:${p.paint.id}`,
      category: 'Paint',
      name: p.paint.name,
      qty: p.buyGallons,
      unit: 'gal',
      unitPrice: p.paint.price,
      total: p.cost,
      detail: `${p.sqft.toFixed(0)} sq ft incl. coats ≈ ${p.gallons.toFixed(2)} gal · ${p.rooms.join(', ')}`,
      links: p.paint.links,
    });
  }

  // Furniture & fixtures marked to buy
  for (const it of project.items) {
    if (!it.buy || it.hidden) continue;
    lines.push({
      key: `item:${it.id}`,
      category: 'Furniture & fixtures',
      name: it.name,
      qty: 1,
      unit: 'ea',
      unitPrice: it.price ?? 0,
      total: it.price ?? 0,
      detail: it.notes,
      links: it.links ?? [],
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

  const subtotal = lines.reduce((s, l) => s + l.total, 0);
  const tax = (subtotal * Math.max(0, project.settings.taxPct || 0)) / 100;
  return { flooring, trims, paints, lines, subtotal, tax, total: subtotal + tax };
}

export function linesToCsv(lines: { category: string; name: string; qty: number; unit: string; unitPrice: number; total: number; detail?: string; links: Link[] }[], purchased: Record<string, boolean> = {}, keys?: string[]): string {
  const esc = (s: string | number) => {
    const v = String(s ?? '');
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  const head = ['Category', 'Item', 'Qty', 'Unit', 'Unit price', 'Total', 'Details', 'Purchased', 'Links'];
  const rows = lines.map((l, i) => [
    l.category,
    l.name,
    l.qty,
    l.unit,
    l.unitPrice.toFixed(2),
    l.total.toFixed(2),
    l.detail ?? '',
    keys && purchased[keys[i]] ? 'yes' : '',
    l.links.map((x) => x.url).join(' '),
  ]);
  return [head, ...rows].map((r) => r.map(esc).join(',')).join('\n');
}
