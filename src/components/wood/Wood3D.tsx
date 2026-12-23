'use client';

import { useDark } from '@/components/theme';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import type { Vec3, WoodPart, WoodProject } from '@/lib/model';
import { partCenter, projectBounds, type AABB3 } from '@/lib/wood';
import { rotateParts } from '@/lib/woodRotate';
import { cx } from '@/components/ui';
import { isAdditive, partColor } from './OrthoView';
import { useWood, VIEW_NAMES, type View3D } from './store';

interface Ctx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  group: THREE.Group;
  grid: THREE.GridHelper;
  /** rotate rings around the selection */
  gizmo: TransformControls;
  /** what the rings turn; it sits at the middle of the selection and starts each turn unrotated */
  pivot: THREE.Object3D;
  /** the selection as it was when the current turn began */
  turning: { orig: WoodPart[]; pivot: Vec3; moved: boolean } | null;
  render: () => void;
}

/** Where each 3D view's camera starts from, looking at the middle of the project. */
const CAMERA_DIR: Record<View3D, [number, number, number]> = {
  '3d': [0.55, -0.75, 0.45], // front right, above
  '3d-back': [-0.55, 0.75, 0.45], // back left, above: shows the other side
};

const mid = (b: AABB3): Vec3 => ({ x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 });

/** Selected parts the rings may turn: all visible, none locked. */
function turnable(p: WoodProject, sel: string[]): WoodPart[] {
  const parts = p.parts.filter((q) => sel.includes(q.id) && !q.hidden);
  return parts.some((q) => q.locked) ? [] : parts;
}

/** 3D preview. World axes: x right, y back, z up (inches). */
export function Wood3D({ id = '3d', labelInset }: { id?: View3D; /** leave room top-right for a menu */ labelInset?: boolean }) {
  const p = useWood((s) => s.project)!;
  const sel = useWood((s) => s.sel);
  const explode = useWood((s) => s.explode);
  const fitToken = useWood((s) => s.fitToken);
  const active = useWood((s) => s.activeView === id);
  const canTurn = turnable(p, sel).length > 0;
  const dark = useDark();
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<Ctx | null>(null);
  const fitted = useRef(false);

  // one-time setup
  useEffect(() => {
    const el = host.current!;
    fitted.current = false; // also covers React's dev double-mount
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch {
      el.innerHTML = '<p style="padding:12px;font-size:12px;color:#71717a">3D view needs WebGL, which this browser has turned off.</p>';
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setClearColor(scenePalette().bg);
    el.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.5, 5000);
    camera.up.set(0, 0, 1);
    camera.position.set(80, -110, 70);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(60, -80, 120);
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, 0.5);
    fill.position.set(-80, 60, 40);
    scene.add(fill);
    const grid = new THREE.GridHelper(240, 20, scenePalette().grid, scenePalette().gridMinor);
    grid.rotation.x = Math.PI / 2; // lie in the XY plane (z up)
    scene.add(grid);
    const group = new THREE.Group();
    scene.add(group);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.screenSpacePanning = true;
    const render = () => renderer.render(scene, camera);
    controls.addEventListener('change', render);

    // rotate rings: X / Y / Z, the outer ring turns about the line of sight
    const gizmo = new TransformControls(camera, renderer.domElement);
    gizmo.setMode('rotate');
    gizmo.setSpace('world');
    gizmo.setSize(0.8);
    const pivot = new THREE.Object3D();
    scene.add(pivot);
    scene.add(gizmo.getHelper());
    const c: Ctx = { renderer, scene, camera, controls, group, grid, gizmo, pivot, turning: null, render };
    ctx.current = c;
    let alt = false;
    const applySnap = () => {
      const snap = useWood.getState().project?.settings.snap ?? true;
      gizmo.setRotationSnap(THREE.MathUtils.degToRad(snap && !alt ? 15 : 1));
    };
    applySnap();
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey === alt) return;
      alt = e.altKey;
      applySnap();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    const unsubSnap = useWood.subscribe((s, prev) => {
      if (s.project?.settings.snap !== prev.project?.settings.snap) applySnap();
    });
    let gizmoClick = false; // a press on the rings is not a click on the part behind them
    gizmo.addEventListener('change', render);
    gizmo.addEventListener('dragging-changed', (e) => {
      controls.enabled = !e.value;
      if (e.value) return;
      // turn finished: put the rings back on the selection, unrotated, ready for the next turn
      c.turning = null;
      const s = useWood.getState();
      if (s.project) syncGizmo(c, s.project, s.sel, s.explode);
      render();
    });
    gizmo.addEventListener('mouseDown', () => {
      gizmoClick = true;
      const s = useWood.getState();
      const parts = turnable(s.project!, s.sel);
      c.turning = parts.length ? { orig: JSON.parse(JSON.stringify(parts)), pivot: mid(projectBounds(parts)!), moved: false } : null;
    });
    gizmo.addEventListener('objectChange', () => {
      const t = c.turning;
      if (!t) return;
      const s = useWood.getState();
      if (!t.moved) {
        if (pivot.quaternion.angleTo(new THREE.Quaternion()) < 1e-9) return;
        s.checkpoint();
        t.moved = true;
      }
      const next = rotateParts(t.orig, pivot.quaternion, t.pivot);
      s.mutate((d) => {
        for (const q of d.parts) {
          const n = next.get(q.id);
          if (!n) continue;
          q.pos = n.pos;
          q.rot = n.rot;
        }
      }, false);
    });

    let userMoved = false;
    controls.addEventListener('start', () => (userMoved = true));
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      renderer.setSize(r.width, r.height);
      camera.aspect = r.width / r.height;
      camera.updateProjectionMatrix();
      // keep the model framed until the user takes over the camera
      if (!userMoved && useWood.getState().project) fitCamera(c, useWood.getState().project!, id);
      render();
    });
    ro.observe(el);

    // click to select (ignore drags)
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY };
      if (useWood.getState().activeView !== id) useWood.getState().set({ activeView: id });
    };
    const onUp = (e: PointerEvent) => {
      if (gizmoClick) {
        gizmoClick = false;
        return;
      }
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || e.button !== 0) return;
      const r = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      const hits = ray.intersectObjects(group.children.filter((c) => c.userData.partId), false);
      const hit = hits[0]?.object.userData.partId as string | undefined;
      const s = useWood.getState();
      if (hit) s.select(hit, isAdditive(e)); // Ctrl / Cmd / Shift + click: add or remove
      else if (!isAdditive(e)) s.select(null);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    return () => {
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      unsubSnap();
      gizmo.detach();
      gizmo.dispose();
      controls.dispose();
      clearGroup(group);
      renderer.dispose();
      renderer.domElement.remove();
      ctx.current = null;
    };
  }, [id]);

  // rebuild meshes when the project, selection, explode amount or light/dark mode changes
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    buildMeshes(c, p, sel, explode);
    if (!c.turning) syncGizmo(c, p, sel, explode); // mid-turn the rings stay where the turn began
    if (!fitted.current) {
      fitCamera(c, p, id);
      fitted.current = true;
    }
    c.render();
  }, [p, sel, explode, dark, id]);

  useEffect(() => {
    const c = ctx.current;
    if (c && fitToken) {
      fitCamera(c, p, id);
      c.render();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitToken]);

  return (
    <div className={cx('relative h-full w-full overflow-hidden', active && 'ring-2 ring-blue-500 ring-inset')}>
      <div
        className={cx(
          'pointer-events-none absolute top-1 left-1.5 z-10 truncate rounded bg-white/80 px-1 text-[11px] font-semibold text-zinc-600',
          labelInset ? 'max-w-[calc(100%-10rem)]' : 'max-w-[calc(100%-0.75rem)]',
        )}
      >
        {VIEW_NAMES[id]} (drag to orbit, right-drag to pan{canTurn ? ', drag a ring to rotate' : ''})
      </div>
      <div className="absolute right-1.5 bottom-1.5 z-10 flex items-center gap-1 rounded bg-white/90 px-1.5 py-0.5 text-[11px] text-zinc-600 shadow-sm">
        <label className="flex items-center gap-1" title="Pull the parts apart to see how they go together">
          Explode
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={explode}
            onChange={(e) => useWood.getState().set({ explode: Number(e.target.value) })}
            className="w-20 accent-blue-600"
          />
        </label>
        <button
          className="rounded px-1 hover:bg-zinc-100"
          onClick={() => {
            const c = ctx.current;
            if (c) {
              fitCamera(c, useWood.getState().project!, id);
              c.render();
            }
          }}
        >
          Fit
        </button>
        <button
          className="rounded px-1 hover:bg-zinc-100"
          title="Download a picture of the 3D view"
          onClick={() => {
            const c = ctx.current;
            if (!c) return;
            c.render();
            const a = document.createElement('a');
            a.href = c.renderer.domElement.toDataURL('image/png');
            a.download = `${useWood.getState().project!.name || 'project'}-${id}.png`;
            a.click();
          }}
        >
          PNG
        </button>
      </div>
      <div ref={host} className="h-full w-full" />
    </div>
  );
}

function clearGroup(g: THREE.Group) {
  for (const ch of [...g.children]) {
    g.remove(ch);
    const m = ch as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
  }
}

function buildMeshes(c: Ctx, p: WoodProject, sel: string[], explode: number) {
  clearGroup(c.group);
  const b = projectBounds(p.parts);
  const center = b ? new THREE.Vector3((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2) : new THREE.Vector3();
  for (const part of p.parts) {
    if (part.hidden) continue;
    const isSel = sel.includes(part.id);
    const geo = new THREE.BoxGeometry(part.size.x, part.size.y, part.size.z);
    const color = new THREE.Color(partColor(p, part));
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.85,
      metalness: 0,
      emissive: isSel ? new THREE.Color(0x2563eb) : new THREE.Color(0x000000),
      emissiveIntensity: isSel ? 0.35 : 0,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const pc = partCenter(part);
    const pos = new THREE.Vector3(pc.x, pc.y, pc.z);
    if (explode > 0) pos.add(pos.clone().sub(center).multiplyScalar(explode * 0.8));
    mesh.position.copy(pos);
    mesh.rotation.set((part.rot.x * Math.PI) / 180, (part.rot.y * Math.PI) / 180, (part.rot.z * Math.PI) / 180, 'ZYX');
    mesh.userData.partId = part.id;
    c.group.add(mesh);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: isSel ? 0x1d4ed8 : 0x3f3f46 }));
    edges.position.copy(mesh.position);
    edges.rotation.copy(mesh.rotation);
    c.group.add(edges);
  }
  // grid sized to the project (and coloured for light / dark mode)
  const span = b ? Math.max(b.max.x - b.min.x, b.max.y - b.min.y, 24) : 150;
  const size = Math.ceil((span * 1.6) / 12) * 12;
  const pal = scenePalette();
  c.scene.remove(c.grid);
  c.grid.geometry.dispose();
  (c.grid.material as THREE.Material).dispose();
  c.grid = new THREE.GridHelper(size, Math.max(2, size / 12), pal.grid, pal.gridMinor);
  c.grid.rotation.x = Math.PI / 2;
  c.grid.position.set(center.x, center.y, (b ? Math.min(0, b.min.z) : 0) - 0.01);
  c.scene.add(c.grid);
  c.renderer.setClearColor(pal.bg);
}

/** Puts the rings on the middle of the selection, or hides them if nothing there can turn. */
function syncGizmo(c: Ctx, p: WoodProject, sel: string[], explode: number) {
  const parts = turnable(p, sel);
  if (!parts.length) {
    c.gizmo.detach();
    return;
  }
  const at = mid(projectBounds(parts)!);
  const all = projectBounds(p.parts);
  if (explode > 0 && all) {
    // follow the parts as they are drawn, pulled apart
    const o = mid(all);
    for (const k of ['x', 'y', 'z'] as const) at[k] += (at[k] - o[k]) * explode * 0.8;
  }
  c.pivot.position.set(at.x, at.y, at.z);
  c.pivot.quaternion.identity();
  c.pivot.updateMatrixWorld();
  if (c.gizmo.object !== c.pivot) c.gizmo.attach(c.pivot);
}

function scenePalette() {
  return document.documentElement.classList.contains('dark')
    ? { bg: 0x1b1b1f, grid: 0x45454d, gridMinor: 0x2c2c32 }
    : { bg: 0xf4f4f5, grid: 0xc4c4cc, gridMinor: 0xe0e0e6 };
}

function fitCamera(c: Ctx, p: WoodProject, view: View3D) {
  const b = projectBounds(p.parts);
  const min = b ? new THREE.Vector3(b.min.x, b.min.y, b.min.z) : new THREE.Vector3(0, 0, 0);
  const max = b ? new THREE.Vector3(b.max.x, b.max.y, b.max.z) : new THREE.Vector3(24, 24, 24);
  const center = min.clone().add(max).multiplyScalar(0.5);
  const radius = Math.max(max.clone().sub(min).length() / 2, 6);
  const vHalf = (c.camera.fov * Math.PI) / 360;
  const hHalf = Math.atan(Math.tan(vHalf) * c.camera.aspect);
  const dist = (radius / Math.sin(Math.min(vHalf, hHalf))) * 1.08;
  const dir = new THREE.Vector3(...CAMERA_DIR[view]).normalize();
  c.camera.position.copy(center.clone().add(dir.multiplyScalar(dist)));
  c.camera.near = Math.max(0.1, dist / 100);
  c.camera.far = dist * 20;
  c.camera.updateProjectionMatrix();
  c.controls.target.copy(center);
  c.controls.update();
}
