import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import type { Vec3, WoodPart } from './model';
import { partCenter } from './wood';

/** Part rotation (degrees, applied x then y then z) as a quaternion. Matches `partCorners`. */
export function partQuat(rot: Vec3): Quaternion {
  return new Quaternion().setFromEuler(new Euler(MathUtils.degToRad(rot.x), MathUtils.degToRad(rot.y), MathUtils.degToRad(rot.z), 'ZYX'));
}

/** Rounds to 1/10000° and keeps angles in (-180, 180], so the Tilt fields show tidy numbers. */
function tidy(deg: number): number {
  let d = ((((deg + 180) % 360) + 360) % 360) - 180;
  d = Math.round(d * 1e4) / 1e4;
  if (d === -180) d = 180;
  return d === 0 ? 0 : d; // no -0
}

export function quatToRot(q: Quaternion): Vec3 {
  const e = new Euler().setFromQuaternion(q, 'ZYX');
  return { x: tidy(MathUtils.radToDeg(e.x)), y: tidy(MathUtils.radToDeg(e.y)), z: tidy(MathUtils.radToDeg(e.z)) };
}

/** Rotation of `deg` degrees about a world axis (right-hand rule). */
export function axisQuat(axis: Vec3, deg: number): Quaternion {
  return new Quaternion().setFromAxisAngle(new Vector3(axis.x, axis.y, axis.z).normalize(), MathUtils.degToRad(deg));
}

/**
 * Turns parts by `q` about a world-space pivot. Each part's own rotation and its
 * position both change, so a group turns together as one piece.
 */
export function rotateParts(orig: WoodPart[], q: Quaternion, pivot: Vec3): Map<string, { pos: Vec3; rot: Vec3 }> {
  const out = new Map<string, { pos: Vec3; rot: Vec3 }>();
  const pv = new Vector3(pivot.x, pivot.y, pivot.z);
  for (const p of orig) {
    const c0 = partCenter(p);
    const c1 = new Vector3(c0.x, c0.y, c0.z).sub(pv).applyQuaternion(q).add(pv);
    const rot = quatToRot(q.clone().multiply(partQuat(p.rot)));
    const r6 = (n: number) => Math.round(n * 1e6) / 1e6 || 0; // drop float noise (and -0)
    out.set(p.id, { pos: { x: r6(c1.x - p.size.x / 2), y: r6(c1.y - p.size.y / 2), z: r6(c1.z - p.size.z / 2) }, rot });
  }
  return out;
}
