'use client';

import { useDark } from '@/components/theme';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { WoodProject } from '@/lib/model';
import { partCenter, projectBounds } from '@/lib/wood';
import { cx } from '@/components/ui';
import { partColor } from './OrthoView';
import { useWood } from './store';

interface Ctx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  group: THREE.Group;
  grid: THREE.GridHelper;
  render: () => void;
}

/** 3D preview. World axes: x right, y back, z up (inches). */
export function Wood3D() {
  const p = useWood((s) => s.project)!;
  const sel = useWood((s) => s.sel);
  const explode = useWood((s) => s.explode);
  const fitToken = useWood((s) => s.fitToken);
  const active = useWood((s) => s.activeView === '3d');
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
    ctx.current = { renderer, scene, camera, controls, group, grid, render };

    let userMoved = false;
    controls.addEventListener('start', () => (userMoved = true));
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      renderer.setSize(r.width, r.height);
      camera.aspect = r.width / r.height;
      camera.updateProjectionMatrix();
      // keep the model framed until the user takes over the camera
      if (!userMoved && useWood.getState().project) fitCamera(ctx.current!, useWood.getState().project!);
      render();
    });
    ro.observe(el);

    // click to select (ignore drags)
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY };
      if (useWood.getState().activeView !== '3d') useWood.getState().set({ activeView: '3d' });
    };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || e.button !== 0) return;
      const r = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      const hits = ray.intersectObjects(group.children.filter((c) => c.userData.partId), false);
      const id = hits[0]?.object.userData.partId as string | undefined;
      const s = useWood.getState();
      if (id) s.select(id, e.shiftKey);
      else if (!e.shiftKey) s.select(null);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    return () => {
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      controls.dispose();
      clearGroup(group);
      renderer.dispose();
      renderer.domElement.remove();
      ctx.current = null;
    };
  }, []);

  // rebuild meshes when the project, selection, explode amount or light/dark mode changes
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    buildMeshes(c, p, sel, explode);
    if (!fitted.current) {
      fitCamera(c, p);
      fitted.current = true;
    }
    c.render();
  }, [p, sel, explode, dark]);

  useEffect(() => {
    const c = ctx.current;
    if (c && fitToken) {
      fitCamera(c, p);
      c.render();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitToken]);

  return (
    <div className={cx('relative h-full w-full overflow-hidden', active && 'ring-2 ring-blue-500 ring-inset')}>
      <div className="pointer-events-none absolute top-1 left-1.5 z-10 rounded bg-white/80 px-1 text-[11px] font-semibold text-zinc-600">3D (drag to orbit, right-drag to pan)</div>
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
              fitCamera(c, useWood.getState().project!);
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
            a.download = `${useWood.getState().project!.name || 'project'}-3d.png`;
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

function scenePalette() {
  return document.documentElement.classList.contains('dark')
    ? { bg: 0x1b1b1f, grid: 0x45454d, gridMinor: 0x2c2c32 }
    : { bg: 0xf4f4f5, grid: 0xc4c4cc, gridMinor: 0xe0e0e6 };
}

function fitCamera(c: Ctx, p: WoodProject) {
  const b = projectBounds(p.parts);
  const min = b ? new THREE.Vector3(b.min.x, b.min.y, b.min.z) : new THREE.Vector3(0, 0, 0);
  const max = b ? new THREE.Vector3(b.max.x, b.max.y, b.max.z) : new THREE.Vector3(24, 24, 24);
  const center = min.clone().add(max).multiplyScalar(0.5);
  const radius = Math.max(max.clone().sub(min).length() / 2, 6);
  const vHalf = (c.camera.fov * Math.PI) / 360;
  const hHalf = Math.atan(Math.tan(vHalf) * c.camera.aspect);
  const dist = (radius / Math.sin(Math.min(vHalf, hHalf))) * 1.08;
  const dir = new THREE.Vector3(0.55, -0.75, 0.45).normalize();
  c.camera.position.copy(center.clone().add(dir.multiplyScalar(dist)));
  c.camera.near = Math.max(0.1, dist / 100);
  c.camera.far = dist * 20;
  c.camera.updateProjectionMatrix();
  c.controls.target.copy(center);
  c.controls.update();
}
