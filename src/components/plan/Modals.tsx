'use client';

import { useMemo, useRef, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import type { FloorPlanProject, Link } from '@/lib/model';
import { bbox, rectCorners } from '@/lib/geometry';
import { formatArea, formatLength, formatSmall } from '@/lib/units';
import { planEstimate } from '@/lib/estimate';
import { flooringQuantity } from '@/lib/flooring';
import { uid } from '@/lib/id';
import { downloadFile, safeFileName } from '@/lib/client/storage';
import { Check, Field, LengthInput, Modal, TextInput } from '@/components/ui';
import { LinkList, LinkRow } from '@/components/links';
import { ShoppingList } from '@/components/shopping';
import { PlanDrawing, THEMES } from './render';
import { layoutMap, roomLayoutCached, usePlan } from './store';

export function PlanModals() {
  const modal = usePlan((s) => s.modal);
  const close = () => usePlan.getState().set({ modal: null });
  if (!modal) return null;
  if (modal === 'shopping') return <ShoppingModal onClose={close} />;
  if (modal === 'resources') return <ResourcesModal onClose={close} />;
  if (modal === 'help') return <HelpModal onClose={close} />;
  if (modal === 'export') return <ExportModal onClose={close} />;
  if (modal.kind === 'cutlist') return <CutListModal roomId={modal.roomId} onClose={close} />;
  if (modal.kind === 'addroom') return <AddRoomModal at={modal.at} onClose={close} />;
  return null;
}

/* ------------------------------------------------------------------ */

function ShoppingModal({ onClose }: { onClose: () => void }) {
  const p = usePlan((s) => s.project)!;
  const mutate = usePlan((s) => s.mutate);
  const est = useMemo(() => planEstimate(p, layoutMap(p)), [p]);
  return (
    <Modal title="Shopping list" onClose={onClose} wide="xl">
      <ShoppingList
        title={p.name}
        lines={est.lines}
        purchased={p.purchased}
        currency={p.settings.currency}
        taxPct={p.settings.taxPct}
        onToggle={(k, v) => mutate((d) => void (v ? (d.purchased[k] = true) : delete d.purchased[k]))}
      />
    </Modal>
  );
}

/* ------------------------------------------------------------------ */

function CutListModal({ roomId, onClose }: { roomId: string; onClose: () => void }) {
  const p = usePlan((s) => s.project)!;
  const room = p.rooms.find((r) => r.id === roomId);
  const mat = room?.flooring ? p.materials.find((m) => m.id === room.flooring!.materialId) : undefined;
  const layout = room ? roomLayoutCached(room, p) : null;
  const units = p.settings.units;
  const ref = useRef<HTMLDivElement>(null);
  if (!room || !mat || !layout) return null;
  const q = flooringQuantity(mat, layout.newPieces, layout.areaSqIn, layout.sheetLength);
  const fmt = (v: number) => formatSmall(v, units);

  // Grid / herringbone patterns: group the cut pieces by size.
  const groups = new Map<string, { u: number; v: number; n: number }>();
  if (!layout.rows.length)
    for (const pc of layout.pieces) {
      if (pc.kind !== 'cut') continue;
      const u = Math.round(pc.needU * 16) / 16;
      const v = Math.round(pc.needV * 16) / 16;
      const k = `${u}x${v}`;
      const g = groups.get(k) ?? { u, v, n: 0 };
      g.n++;
      groups.set(k, g);
    }

  const print = () => {
    const w = window.open('', '_blank');
    if (!w || !ref.current) return;
    w.document.write(`<!doctype html><title>${room.name} – cut list</title><style>body{font:12px system-ui,sans-serif;margin:20px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:3px 5px;text-align:left;vertical-align:top}.c{color:#b45309}.o{color:#047857}</style>${ref.current.innerHTML}<script>print()</script>`);
    w.document.close();
  };

  return (
    <Modal
      title={`${room.name}: ${mat.name}`}
      onClose={onClose}
      wide
      footer={
        <button className="btn" onClick={print}>
          <Printer size={13} /> Print
        </button>
      }
    >
      <div ref={ref} className="space-y-3 text-[13px]">
        <h3 className="font-semibold">
          {room.name}: {mat.name}
        </h3>
        <p>
          Floor area {formatArea(layout.areaSqIn, units)} · {layout.fullCount} full + {layout.cutCount} cut pieces
          {layout.offcutsUsed ? ` · ${layout.offcutsUsed} offcuts reused` : ''} · buy <b>{mat.type === 'sheet' ? `${formatLength(layout.sheetLength ?? 0, units)} of roll` : `${q.boxes} boxes (${q.orderPieces} pieces)`}</b>
        </p>
        <p className="text-[12px] text-zinc-600">
          Leave a {fmt(room.flooring!.gap)} expansion gap at every wall (hidden by baseboard / shoe). Rows are counted from the
          {room.flooring!.angle % 180 === 0 ? ' top' : ' left'} wall of the plan. Lengths include the saw kerf.
        </p>
        {layout.rows.length > 0 ? (
          <table className="tbl">
            <thead>
              <tr>
                <th>Row</th>
                <th>Row width</th>
                <th>Pieces, in order</th>
              </tr>
            </thead>
            <tbody>
              {layout.rows.map((r) => (
                <tr key={r.row}>
                  <td className="font-mono">{r.row}</td>
                  <td className="font-mono whitespace-nowrap">
                    {fmt(r.width)}
                    {r.ripped && <span className="c text-amber-700"> rip</span>}
                  </td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      {r.pieces.map((pc, i) => (
                        <span
                          key={i}
                          className={pc.fromOffcut ? 'o rounded bg-emerald-50 px-1 font-mono text-emerald-800' : pc.cut ? 'c rounded bg-amber-50 px-1 font-mono text-amber-800' : 'rounded bg-zinc-100 px-1 font-mono'}
                          title={pc.fromOffcut ? 'Cut from an earlier offcut' : pc.cut ? 'Cut piece' : 'Full piece'}
                        >
                          {pc.cut ? fmt(pc.len) : 'full'}
                          {pc.fromOffcut ? ' ♻' : ''}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Cut size</th>
                <th>How many</th>
              </tr>
            </thead>
            <tbody>
              {[...groups.values()]
                .sort((a, b) => b.n - a.n)
                .map((g) => (
                  <tr key={`${g.u}x${g.v}`}>
                    <td className="font-mono">
                      {fmt(g.u)} × {fmt(g.v)}
                    </td>
                    <td className="font-mono">{g.n}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
        <p className="text-[11px] text-zinc-500">
          <span className="rounded bg-amber-50 px-1 text-amber-800">amber</span> = cut piece, <span className="rounded bg-emerald-50 px-1 text-emerald-800">green ♻</span> = cut from an offcut of an earlier row.
          Turn on &quot;Number pieces&quot; to see each piece on the plan.
        </p>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */

function AddRoomModal({ at, onClose }: { at: { x: number; y: number }; onClose: () => void }) {
  const p = usePlan((s) => s.project)!;
  const units = p.settings.units;
  const [name, setName] = useState(`Room ${p.rooms.length + 1}`);
  const [w, setW] = useState(120);
  const [h, setH] = useState(120);
  const create = () => {
    const s = usePlan.getState();
    const id = uid();
    s.mutate((d) => {
      d.rooms.push({
        id,
        name,
        points: [
          { x: at.x, y: at.y },
          { x: at.x + w, y: at.y },
          { x: at.x + w, y: at.y + h },
          { x: at.x, y: at.y + h },
        ],
        trims: [],
        flooring: null,
        paint: null,
      });
    });
    s.select({ kind: 'room', id });
    s.setTool('select');
    onClose();
  };
  const presets: [number, number][] = units === 'imperial' ? [[120, 120], [144, 144], [144, 168], [60, 96], [96, 120]] : [[118.11, 118.11], [157.48, 157.48], [78.74, 118.11]];
  return (
    <Modal
      title="Add a room"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={create}>
            Add room
          </button>
        </>
      }
    >
      <div className="space-y-2">
        <Field label="Name">
          <TextInput value={name} onChange={setName} autoFocus />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Width (left–right)">
            <LengthInput value={w} units={units} min={6} onChange={setW} />
          </Field>
          <Field label="Length (top–bottom)">
            <LengthInput value={h} units={units} min={6} onChange={setH} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-1">
          {presets.map(([a, b]) => (
            <button
              key={`${a}x${b}`}
              className="btn h-6 text-[12px]"
              onClick={() => {
                setW(a);
                setH(b);
              }}
            >
              {formatLength(a, units)} × {formatLength(b, units)}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-zinc-500">
          Inside dimensions, wall to wall. Type <span className="font-mono">10&apos;</span>, <span className="font-mono">10&apos; 6&quot;</span>,{' '}
          <span className="font-mono">126</span> (inches) or <span className="font-mono">3.2m</span>. For L-shaped rooms, add a corner afterwards (double-click a wall) or use the polygon tool.
        </p>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */

function ResourcesModal({ onClose }: { onClose: () => void }) {
  const p = usePlan((s) => s.project)!;
  const mutate = usePlan((s) => s.mutate);
  const all: { where: string; link: Link }[] = [];
  for (const r of p.rooms) for (const l of r.links ?? []) all.push({ where: r.name, link: l });
  for (const i of p.items) for (const l of i.links ?? []) all.push({ where: i.name, link: l });
  const usedMat = new Set(p.rooms.map((r) => r.flooring?.materialId));
  for (const m of p.materials) if (usedMat.has(m.id)) for (const l of m.links) all.push({ where: m.name, link: l });
  const usedTrim = new Set(p.rooms.flatMap((r) => r.trims.map((t) => t.trimId)).concat(p.openings.map((o) => o.casingId ?? '')));
  for (const t of p.trims) if (usedTrim.has(t.id)) for (const l of t.links) all.push({ where: t.name, link: l });
  for (const e of p.extras) for (const l of e.links) all.push({ where: e.name, link: l });

  // How-to searches for what's actually in the plan.
  const topics = new Set<string>();
  for (const m of p.materials)
    if (usedMat.has(m.id))
      topics.add(m.type === 'plank' ? `how to install ${/lvp|vinyl/i.test(m.name) ? 'LVP flooring' : /laminate/i.test(m.name) ? 'laminate flooring' : 'hardwood flooring'}` : m.type === 'tile' ? 'how to tile a floor' : 'how to install sheet vinyl');
  for (const t of p.trims)
    if (usedTrim.has(t.id))
      topics.add(
        t.kind === 'crown' ? 'how to install and cope crown molding' : t.kind === 'casing' ? 'how to install door casing' : t.kind === 'baseboard' ? 'how to install and cope baseboard' : `how to install ${t.kind.replace('-', ' ')}`,
      );
  if (p.rooms.some((r) => r.paint)) topics.add('how to paint a room like a pro');
  if (!topics.size) topics.add('home renovation basics');

  return (
    <Modal title="Videos, guides & stores" onClose={onClose} wide>
      <div className="space-y-4">
        <div>
          <h3 className="lbl pb-1">Project links</h3>
          <LinkList links={p.links} searchQuery={p.name} onChange={(l) => mutate((d) => void (d.links = l))} />
        </div>
        <div>
          <h3 className="lbl pb-1">Suggested how-to searches</h3>
          <div className="flex flex-wrap gap-1">
            {[...topics].map((t) => (
              <a key={t} className="btn h-6 text-[12px]" target="_blank" rel="noreferrer noopener" href={`https://www.youtube.com/results?search_query=${encodeURIComponent(t)}`}>
                ▶ {t}
              </a>
            ))}
          </div>
        </div>
        <div>
          <h3 className="lbl pb-1">Links saved on rooms, items and materials ({all.length})</h3>
          {all.length === 0 && <p className="text-[12px] text-zinc-500">None yet. Add links in any room, furniture item or material.</p>}
          <div className="space-y-0.5">
            {all.map((a, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="w-32 shrink-0 truncate text-[11px] text-zinc-500">{a.where}</span>
                <div className="min-w-0 flex-1">
                  <LinkRow link={a.link} readOnly />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */

const SHORTCUTS: [string, string][] = [
  ['V', 'Select / move'],
  ['H or Space+drag', 'Pan'],
  ['R', 'Rectangle room (drag, or click to type a size)'],
  ['P', 'Polygon room (click corners, type lengths + Enter)'],
  ['W', 'Free wall'],
  ['D / N', 'Door / window (click a wall)'],
  ['F', 'Furniture & fixtures'],
  ['T', 'Note'],
  ['M', 'Measure / dimension line'],
  ['Del / Backspace', 'Delete selection'],
  ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'],
  ['Ctrl+D', 'Duplicate'],
  ['Ctrl+C / Ctrl+V', 'Copy / paste'],
  ['Ctrl+A', 'Select all'],
  ['[ / ]', 'Rotate 90° (Shift: 15°)'],
  ['Arrows', 'Nudge 1" (Shift: 1 ft)'],
  ['L', 'Lock / unlock selection'],
  ['0', 'Zoom to fit'],
  ['Shift+drag', 'Box select'],
  ['Shift (drawing)', 'Constrain to 45°'],
  ['Alt (drag)', 'No snapping'],
  ['Esc', 'Cancel / back to select'],
];

function HelpModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard & mouse" onClose={onClose} wide>
      <div className="grid gap-x-6 sm:grid-cols-2">
        {SHORTCUTS.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2 border-b border-zinc-100 py-1 text-[13px]">
            <span className="font-mono text-[12px] text-zinc-700">{k}</span>
            <span className="text-right text-zinc-600">{v}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 space-y-1 text-[12px] text-zinc-600">
        <p>Scroll to zoom, drag empty space to pan. On a touch screen, pinch to zoom.</p>
        <p>Lengths accept feet and inches (10&apos; 6&quot;, 10-6, 126, 5 3/8) or metric (3.2m, 320cm). You can add: 10&apos; + 4&quot;.</p>
        <p>Locked things show an orange dashed outline. They can be selected and read but not moved.</p>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */

function exportBounds(p: FloorPlanProject) {
  const pts = [
    ...p.rooms.filter((r) => !r.hidden).flatMap((r) => r.points),
    ...p.walls.flatMap((w) => [w.a, w.b]),
    ...p.items.filter((i) => !i.hidden).flatMap((i) => rectCorners(i.x, i.y, i.w, i.d, i.rotation)),
    ...p.dimensions.flatMap((d) => [d.a, d.b]),
    ...p.notes.map((n) => ({ x: n.x, y: n.y })),
  ];
  if (!pts.length) return { minX: 0, minY: 0, maxX: 120, maxY: 120 };
  const b = bbox(pts);
  const pad = p.settings.wallThickness + 30;
  return { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad };
}

function ExportModal({ onClose }: { onClose: () => void }) {
  const p = usePlan((s) => s.project)!;
  const [opts, setOpts] = useState({ flooring: true, items: true, dims: true, notes: true, trim: true, title: true, theme: p.settings.theme });
  const svgRef = useRef<SVGSVGElement>(null);
  const b = exportBounds(p);
  const wIn = b.maxX - b.minX;
  const hIn = b.maxY - b.minY;
  const W = 1600;
  const scale = W / wIn;
  const titleH = opts.title ? 60 / scale : 0;
  const H = Math.round((hIn + titleH) * scale);
  const theme = THEMES[opts.theme];
  const proj: FloorPlanProject = {
    ...p,
    settings: { ...p.settings, show: { ...p.settings.show, flooring: opts.flooring, items: opts.items, dims: opts.dims, notes: opts.notes, trim: opts.trim, grid: false } },
  };
  const units = p.settings.units;
  // Scale bar: a round length about 1/6 of the drawing.
  const barIn = (() => {
    const target = wIn / 6;
    const steps = units === 'imperial' ? [12, 24, 36, 48, 60, 120, 240, 480] : [39.37, 78.74, 196.85, 393.7];
    return steps.reduce((best, s) => (Math.abs(s - target) < Math.abs(best - target) ? s : best), steps[0]);
  })();
  const name = safeFileName(p.name);
  const serialize = () => {
    const el = svgRef.current!;
    const s = new XMLSerializer().serializeToString(el);
    return s.includes('xmlns=') ? s : s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  };
  const png = (k: number) => {
    const src = serialize();
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = W * k;
      c.height = H * k;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = theme.bg;
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((blob) => blob && downloadFile(`${name}.png`, blob, 'image/png'), 'image/png');
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(src)}`;
  };
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    const rooms = p.rooms
      .filter((r) => !r.hidden)
      .map((r) => {
        const mat = r.flooring ? p.materials.find((m) => m.id === r.flooring!.materialId)?.name ?? '' : '';
        return `<tr><td>${r.name}</td><td>${formatArea(Math.abs(r.points.reduce((s, q, i) => s + q.x * r.points[(i + 1) % r.points.length].y - r.points[(i + 1) % r.points.length].x * q.y, 0) / 2), units)}</td><td>${mat}</td></tr>`;
      })
      .join('');
    w.document.write(`<!doctype html><title>${p.name}</title><style>@page{size:landscape;margin:12mm}body{font:12px system-ui,sans-serif;margin:0}svg{width:100%;height:auto;max-height:80vh}table{border-collapse:collapse;margin-top:8px}td,th{border-bottom:1px solid #ddd;padding:2px 8px;text-align:left}</style>${serialize()}<table><tr><th>Room</th><th>Area</th><th>Flooring</th></tr>${rooms}</table><script>setTimeout(()=>print(),200)</script>`);
    w.document.close();
  };
  const toggle = (k: keyof typeof opts) => setOpts({ ...opts, [k]: !opts[k] });
  return (
    <Modal
      title="Export / print the plan"
      onClose={onClose}
      wide="xl"
      footer={
        <>
          <button className="btn" onClick={() => downloadFile(`${name}.reno.json`, JSON.stringify(p, null, 1))} title="Full project file you can import again">
            <Download size={13} /> Project file (.json)
          </button>
          <button className="btn" onClick={() => downloadFile(`${name}.svg`, serialize(), 'image/svg+xml')}>
            <Download size={13} /> SVG
          </button>
          <button className="btn" onClick={() => png(2)}>
            <Download size={13} /> PNG
          </button>
          <button className="btn btn-primary" onClick={print}>
            <Printer size={13} /> Print
          </button>
        </>
      }
    >
      <div className="mb-2 flex flex-wrap gap-3">
        <Check checked={opts.flooring} onChange={() => toggle('flooring')} label="Flooring layout" />
        <Check checked={opts.trim} onChange={() => toggle('trim')} label="Trim" />
        <Check checked={opts.items} onChange={() => toggle('items')} label="Furniture" />
        <Check checked={opts.dims} onChange={() => toggle('dims')} label="Dimensions" />
        <Check checked={opts.notes} onChange={() => toggle('notes')} label="Notes" />
        <Check checked={opts.title} onChange={() => toggle('title')} label="Title & scale bar" />
        <Check checked={opts.theme === 'blueprint'} onChange={(v) => setOpts({ ...opts, theme: v ? 'blueprint' : 'paper' })} label="Blueprint colors" />
      </div>
      <div className="overflow-auto rounded border border-zinc-200 bg-zinc-100 p-2">
        <svg
          ref={svgRef}
          xmlns="http://www.w3.org/2000/svg"
          width={W}
          height={H}
          viewBox={`${b.minX} ${b.minY} ${wIn} ${hIn + titleH}`}
          className="h-auto w-full"
          style={{ background: theme.bg }}
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          <rect x={b.minX} y={b.minY} width={wIn} height={hIn + titleH} fill={theme.bg} />
          <PlanDrawing project={proj} theme={theme} scale={scale} highlightCuts={false} />
          {opts.title && (
            <g transform={`translate(${b.minX + 10 / scale},${b.maxY + titleH - 18 / scale})`}>
              <text fontSize={20 / scale} fontWeight={700} fill={theme.text}>
                {p.name}
              </text>
              <text y={16 / scale} fontSize={11 / scale} fill={theme.subtext}>
                {new Date().toLocaleDateString()} · interior dimensions · {formatArea(p.rooms.filter((r) => !r.hidden).reduce((s, r) => s + Math.abs(r.points.reduce((a, q, i) => a + q.x * r.points[(i + 1) % r.points.length].y - r.points[(i + 1) % r.points.length].x * q.y, 0) / 2), 0), units, 0)} total
              </text>
              <g transform={`translate(${wIn - barIn - 30 / scale},${-6 / scale})`}>
                <rect width={barIn / 2} height={6 / scale} fill={theme.text} />
                <rect x={barIn / 2} width={barIn / 2} height={6 / scale} fill="none" stroke={theme.text} strokeWidth={1} vectorEffect="non-scaling-stroke" />
                <text y={20 / scale} fontSize={11 / scale} fill={theme.text}>
                  0
                </text>
                <text x={barIn} y={20 / scale} fontSize={11 / scale} textAnchor="end" fill={theme.text}>
                  {formatLength(barIn, units)}
                </text>
              </g>
            </g>
          )}
        </svg>
      </div>
    </Modal>
  );
}
