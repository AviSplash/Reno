import type { AnyProject, ProjectMeta } from './model';
import { bbox, polygonArea, unionBBox } from './geometry';
import { partBounds } from './wood';
import { SQIN_PER_SQFT } from './units';

/** Dashboard summary and a tiny outline thumbnail for a project. */
export function projectMeta(p: AnyProject): ProjectMeta {
  const base = { id: p.id, kind: p.kind, name: p.name, updatedAt: p.updatedAt, createdAt: p.createdAt };
  if (p.kind === 'floorplan') {
    const rooms = p.rooms.filter((r) => !r.hidden && r.points.length >= 3);
    const area = rooms.reduce((s, r) => s + polygonArea(r.points), 0) / SQIN_PER_SQFT;
    const box = unionBBox(rooms.map((r) => bbox(r.points)));
    let thumb: string | undefined;
    if (box) {
      const s = 96 / Math.max(box.maxX - box.minX, box.maxY - box.minY, 1);
      const ox = (100 - (box.maxX - box.minX) * s) / 2;
      const oy = (100 - (box.maxY - box.minY) * s) / 2;
      thumb = rooms
        .map(
          (r) =>
            `M${r.points.map((q) => `${((q.x - box.minX) * s + ox).toFixed(1)},${((q.y - box.minY) * s + oy).toFixed(1)}`).join('L')}Z`,
        )
        .join('');
    }
    return { ...base, summary: `${rooms.length} room${rooms.length === 1 ? '' : 's'} · ${area.toFixed(0)} sq ft`, thumb };
  }
  const parts = p.parts.filter((x) => !x.hidden);
  const bs = parts.map(partBounds);
  let thumb: string | undefined;
  if (bs.length) {
    // front view (x, z)
    const minX = Math.min(...bs.map((b) => b.min.x));
    const maxX = Math.max(...bs.map((b) => b.max.x));
    const minZ = Math.min(...bs.map((b) => b.min.z));
    const maxZ = Math.max(...bs.map((b) => b.max.z));
    const s = 96 / Math.max(maxX - minX, maxZ - minZ, 1);
    const ox = (100 - (maxX - minX) * s) / 2;
    const oy = (100 - (maxZ - minZ) * s) / 2;
    thumb = bs
      .map((b) => {
        const x0 = (b.min.x - minX) * s + ox;
        const x1 = (b.max.x - minX) * s + ox;
        const y0 = (maxZ - b.max.z) * s + oy;
        const y1 = (maxZ - b.min.z) * s + oy;
        return `M${x0.toFixed(1)},${y0.toFixed(1)}H${x1.toFixed(1)}V${y1.toFixed(1)}H${x0.toFixed(1)}Z`;
      })
      .join('');
  }
  return { ...base, summary: `${parts.length} part${parts.length === 1 ? '' : 's'}`, thumb };
}
