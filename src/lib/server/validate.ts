import type { AnyProject } from '@/lib/model';
import { PROJECT_ID_RE } from '@/lib/id';

const MAX_BYTES = 4_000_000;

/** Light structural check: the app is single-owner, so this guards against mistakes, not attackers. */
export function validateProject(p: unknown): AnyProject | null {
  if (!p || typeof p !== 'object') return null;
  const o = p as Record<string, unknown>;
  if (typeof o.id !== 'string' || !PROJECT_ID_RE.test(o.id)) return null;
  if (o.kind !== 'floorplan' && o.kind !== 'wood') return null;
  if (typeof o.name !== 'string' || o.name.length > 200) return null;
  if (o.kind === 'floorplan' && (!Array.isArray(o.rooms) || !Array.isArray(o.items))) return null;
  if (o.kind === 'wood' && (!Array.isArray(o.parts) || !Array.isArray(o.stock))) return null;
  if (JSON.stringify(o).length > MAX_BYTES) return null;
  return o as unknown as AnyProject;
}
