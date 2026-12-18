'use client';

import { useMemo, useState } from 'react';
import { Eye, EyeOff, Lock, LockOpen } from 'lucide-react';
import type { FloorPlanProject, PlanSettings } from '@/lib/model';
import { polygonArea } from '@/lib/geometry';
import { formatArea, formatLength } from '@/lib/units';
import { FURNITURE, FURNITURE_BY_KEY } from '@/lib/catalog';
import { cx } from '@/components/ui';
import { FurnitureSymbol } from './symbols';
import { hostGeom } from './render';
import { collection, usePlan, type Sel, type SelKind } from './store';

/* ------------------------------------------------------------------ */
/* Furniture picker                                                    */
/* ------------------------------------------------------------------ */

export function FurniturePanel() {
  const key = usePlan((s) => s.furnitureKey);
  const tool = usePlan((s) => s.tool);
  const units = usePlan((s) => s.project!.settings.units);
  const [q, setQ] = useState('');
  const cats = useMemo(() => {
    const m = new Map<string, typeof FURNITURE>();
    const qq = q.trim().toLowerCase();
    for (const f of FURNITURE) {
      if (qq && !f.name.toLowerCase().includes(qq) && !f.category.toLowerCase().includes(qq)) continue;
      if (!m.has(f.category)) m.set(f.category, []);
      m.get(f.category)!.push(f);
    }
    return [...m.entries()];
  }, [q]);
  const pick = (k: string) => {
    usePlan.getState().set({ furnitureKey: k });
    usePlan.getState().setTool('furniture');
  };
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-zinc-200 p-2">
        <input className="inp" placeholder="Search furniture & fixtures…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        <p className="pt-1 text-[11px] text-zinc-500">
          {tool === 'furniture' && key ? (
            <>
              Click on the plan to place <b>{FURNITURE_BY_KEY[key]?.name}</b>. Shift+click to place several. <span className="kbd">Esc</span> to stop.
            </>
          ) : (
            'Pick an item, then click on the plan. Sizes are standard; stretch them after placing.'
          )}
        </p>
      </div>
      <div className="flex-1 overflow-y-auto">
        {cats.map(([cat, list]) => (
          <div key={cat}>
            <div className="sticky top-0 z-10 border-b border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">{cat}</div>
            <div className="grid grid-cols-3 gap-1 p-1">
              {list.map((f) => {
                const s = Math.max(f.w, f.d);
                return (
                  <button
                    key={f.key}
                    className={cx(
                      'flex flex-col items-center rounded border p-1 text-center hover:border-blue-400 hover:bg-blue-50',
                      key === f.key && tool === 'furniture' ? 'border-blue-500 bg-blue-50' : 'border-zinc-200 bg-white',
                    )}
                    onClick={() => pick(f.key)}
                    title={`${f.name}: ${formatLength(f.w, units)} × ${formatLength(f.d, units)}`}
                  >
                    <svg viewBox={`${-s / 2 - 2} ${-s / 2 - 2} ${s + 4} ${s + 4}`} className="h-12 w-12">
                      <FurnitureSymbol kind={f.symbol} w={f.w} d={f.d} stroke="#3f3f46" fill="#fff" />
                    </svg>
                    <span className="line-clamp-2 text-[11px] leading-tight">{f.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {!cats.length && <p className="p-2 text-[12px] text-zinc-500">Nothing matches. Use &quot;Custom box&quot; and resize it.</p>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Layers                                                              */
/* ------------------------------------------------------------------ */

type LockKey = keyof PlanSettings['lock'];
type ShowKey = keyof PlanSettings['show'];

const LAYERS: { label: string; show?: ShowKey; lock?: LockKey; hint: string }[] = [
  { label: 'Rooms & walls', lock: 'rooms', hint: 'Also locks dimensions' },
  { label: 'Doors & windows', show: 'openings', lock: 'openings', hint: '' },
  { label: 'Furniture & fixtures', show: 'items', lock: 'items', hint: '' },
  { label: 'Notes', show: 'notes', lock: 'notes', hint: '' },
  { label: 'Flooring layout', show: 'flooring', hint: '' },
  { label: 'Trim lines', show: 'trim', hint: '' },
  { label: 'Dimensions', show: 'dims', hint: '' },
  { label: 'Room areas', show: 'areas', hint: '' },
  { label: 'Grid', show: 'grid', hint: '' },
];

export function LayersPanel() {
  const p = usePlan((s) => s.project)!;
  const sel = usePlan((s) => s.sel);
  const mutate = usePlan((s) => s.mutate);
  const select = usePlan((s) => s.select);
  const units = p.settings.units;
  const isSel = (kind: SelKind, id: string) => sel.some((x) => x.kind === kind && x.id === id);
  const toggleEl = (s: Sel, key: 'locked' | 'hidden') =>
    mutate((d) => {
      const el = collection(d, s.kind).find((x) => x.id === s.id) as { locked?: boolean; hidden?: boolean } | undefined;
      if (el) el[key] = !el[key];
    });

  const groups: { title: string; kind: SelKind; rows: { id: string; name: string; detail: string; locked?: boolean; hidden?: boolean }[] }[] = [
    {
      title: 'Rooms',
      kind: 'room',
      rows: p.rooms.map((r) => ({ id: r.id, name: r.name, detail: formatArea(polygonArea(r.points), units, 0), locked: r.locked, hidden: r.hidden })),
    },
    {
      title: 'Furniture & fixtures',
      kind: 'item',
      rows: p.items.map((i) => ({ id: i.id, name: i.name, detail: `${formatLength(i.w, units)} × ${formatLength(i.d, units)}`, locked: i.locked, hidden: i.hidden })),
    },
    {
      title: 'Doors & windows',
      kind: 'opening',
      rows: p.openings.map((o) => {
        const host = o.host.kind === 'room' ? p.rooms.find((r) => r.id === o.host.id)?.name : 'wall';
        return { id: o.id, name: `${o.type === 'window' ? 'Window' : o.type === 'opening' ? 'Opening' : 'Door'} ${formatLength(o.width, units)}`, detail: host ?? '', locked: o.locked, hidden: o.hidden };
      }),
    },
    { title: 'Walls', kind: 'wall', rows: p.walls.map((w, i) => ({ id: w.id, name: `Wall ${i + 1}`, detail: '', locked: w.locked, hidden: w.hidden })) },
    { title: 'Notes', kind: 'note', rows: p.notes.map((n) => ({ id: n.id, name: n.text.split('\n')[0] || 'Note', detail: '', locked: n.locked, hidden: n.hidden })) },
    { title: 'Dimensions', kind: 'dim', rows: p.dimensions.map((d, i) => ({ id: d.id, name: `Dimension ${i + 1}`, detail: '', locked: d.locked, hidden: d.hidden })) },
  ];

  return (
    <div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Layer</th>
            <th className="w-12 text-center">Show</th>
            <th className="w-12 text-center">Lock</th>
          </tr>
        </thead>
        <tbody>
          {LAYERS.map((l) => (
            <tr key={l.label}>
              <td title={l.hint}>{l.label}</td>
              <td className="text-center">
                {l.show && (
                  <button
                    className={cx('btn btn-ghost h-6 px-1', !p.settings.show[l.show] && 'text-zinc-400')}
                    onClick={() => mutate((d) => void (d.settings.show[l.show!] = !d.settings.show[l.show!]), false)}
                    title={p.settings.show[l.show] ? 'Hide' : 'Show'}
                  >
                    {p.settings.show[l.show] ? <Eye size={14} /> : <EyeOff size={14} />}
                  </button>
                )}
              </td>
              <td className="text-center">
                {l.lock && (
                  <button
                    className={cx('btn btn-ghost h-6 px-1', p.settings.lock[l.lock] ? 'text-orange-600' : 'text-zinc-400')}
                    onClick={() => mutate((d) => void (d.settings.lock[l.lock!] = !d.settings.lock[l.lock!]))}
                    title={p.settings.lock[l.lock] ? 'Unlock layer' : 'Lock layer'}
                  >
                    {p.settings.lock[l.lock] ? <Lock size={14} /> : <LockOpen size={14} />}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-2 py-1.5 text-[11px] text-zinc-500">Locked things can still be selected and inspected, but not dragged, stretched or deleted.</p>
      {groups.map((g) =>
        g.rows.length ? (
          <div key={g.kind}>
            <div className="panel-h">
              {g.title} <span className="font-normal text-zinc-400">{g.rows.length}</span>
            </div>
            <ul>
              {g.rows.map((r) => (
                <li
                  key={r.id}
                  className={cx('flex cursor-pointer items-center gap-1 border-b border-zinc-100 px-2 py-0.5 text-[12px] hover:bg-zinc-50', isSel(g.kind, r.id) && 'bg-blue-50')}
                  onClick={(e) => {
                    select({ kind: g.kind, id: r.id }, e.shiftKey);
                    focusOn(p, { kind: g.kind, id: r.id });
                  }}
                >
                  <span className={cx('flex-1 truncate', r.hidden && 'text-zinc-400 line-through')}>{r.name}</span>
                  <span className="font-mono text-[11px] text-zinc-500">{r.detail}</span>
                  <button
                    className={cx('btn btn-ghost h-5 px-0.5', r.hidden ? 'text-zinc-400' : 'text-zinc-600')}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleEl({ kind: g.kind, id: r.id }, 'hidden');
                    }}
                    title={r.hidden ? 'Show' : 'Hide'}
                  >
                    {r.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                  </button>
                  <button
                    className={cx('btn btn-ghost h-5 px-0.5', r.locked ? 'text-orange-600' : 'text-zinc-300')}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleEl({ kind: g.kind, id: r.id }, 'locked');
                    }}
                    title={r.locked ? 'Unlock' : 'Lock'}
                  >
                    {r.locked ? <Lock size={12} /> : <LockOpen size={12} />}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null,
      )}
    </div>
  );
}

/** Pan the view so the element is on screen (keeps the zoom). */
function focusOn(p: FloorPlanProject, s: Sel) {
  const st = usePlan.getState();
  let c: { x: number; y: number } | null = null;
  if (s.kind === 'room') {
    const r = p.rooms.find((x) => x.id === s.id);
    if (r) {
      const xs = r.points.map((q) => q.x);
      const ys = r.points.map((q) => q.y);
      c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    }
  } else if (s.kind === 'item' || s.kind === 'note') {
    const e = (s.kind === 'item' ? p.items : p.notes).find((x) => x.id === s.id);
    if (e) c = { x: e.x, y: e.y };
  } else if (s.kind === 'opening') {
    const o = p.openings.find((x) => x.id === s.id);
    const g = o && hostGeom(p, o.host);
    if (o && g) c = { x: g.a.x + g.dir.x * o.t, y: g.a.y + g.dir.y * o.t };
  } else {
    const e = (s.kind === 'wall' ? p.walls : p.dimensions).find((x) => x.id === s.id);
    if (e) c = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
  }
  if (!c) return;
  const { w, h } = st.canvasSize;
  const sx = c.x * st.view.scale + st.view.x;
  const sy = c.y * st.view.scale + st.view.y;
  if (sx > 40 && sx < w - 40 && sy > 40 && sy < h - 40) return;
  st.set({ view: { ...st.view, x: w / 2 - c.x * st.view.scale, y: h / 2 - c.y * st.view.scale } });
}
