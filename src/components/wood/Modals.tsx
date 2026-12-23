'use client';

import { useMemo, useRef } from 'react';
import { Download, Printer } from 'lucide-react';
import { boardFeet, formatMoney, formatSmall } from '@/lib/units';
import { cutList, stockPlans, woodShoppingList, type StockPlan } from '@/lib/wood';
import { downloadFile, safeFileName } from '@/lib/client/storage';
import { Modal } from '@/components/ui';
import { ShoppingList } from '@/components/shopping';
import type { Units } from '@/lib/model';
import { useWood } from './store';

export function WoodModals() {
  const modal = useWood((s) => s.modal);
  const close = () => useWood.getState().set({ modal: null });
  if (modal === 'cutlist') return <CutListModal onClose={close} />;
  if (modal === 'shopping') return <ShoppingModal onClose={close} />;
  if (modal === 'help') return <HelpModal onClose={close} />;
  return null;
}

function ShoppingModal({ onClose }: { onClose: () => void }) {
  const p = useWood((s) => s.project)!;
  const mutate = useWood((s) => s.mutate);
  const lines = useMemo(() => woodShoppingList(p), [p]);
  return (
    <Modal title="Shopping list" onClose={onClose} wide="xl">
      <ShoppingList
        title={p.name}
        lines={lines}
        purchased={p.purchased}
        currency={p.settings.currency}
        taxPct={p.settings.taxPct}
        note="Counts come from the cutting diagrams (kerf included). Prices are estimates you can edit in the Stock tab; check the store before buying."
        onToggle={(k, v) => mutate((d) => void (v ? (d.purchased[k] = true) : delete d.purchased[k]))}
      />
    </Modal>
  );
}

const PALETTE = ['#fde68a', '#bfdbfe', '#bbf7d0', '#fecaca', '#ddd6fe', '#fed7aa', '#a5f3fc', '#fbcfe8', '#d9f99d', '#e5e7eb'];

function CutListModal({ onClose }: { onClose: () => void }) {
  const p = useWood((s) => s.project)!;
  const units = p.settings.units;
  const rows = useMemo(() => cutList(p), [p]);
  const plans = useMemo(() => stockPlans(p), [p]);
  const ref = useRef<HTMLDivElement>(null);
  const totalBf = rows.reduce((s, r) => s + r.boardFeet, 0);
  const cost = plans.reduce((s, x) => s + x.cost, 0);
  const csv = () => {
    const esc = (s: string | number) => (/[",\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
    const lines = [['Qty', 'Part', 'Material', 'Thickness', 'Width', 'Length', 'Board feet', 'Notes']];
    for (const r of rows) lines.push([String(r.qty), r.names.join(' / '), r.stock?.name ?? '', formatSmall(r.t, units), formatSmall(r.w, units), formatSmall(r.l, units), r.boardFeet.toFixed(2), r.notes.join('; ')]);
    downloadFile(`${safeFileName(p.name)}-cut-list.csv`, lines.map((l) => l.map(esc).join(',')).join('\n'), 'text/csv');
  };
  const print = () => {
    const w = window.open('', '_blank');
    if (!w || !ref.current) return;
    w.document.write(
      `<!doctype html><title>${p.name} – cut list</title><style>body{font:12px system-ui,sans-serif;margin:20px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:3px 6px;text-align:left}svg{max-width:100%;height:auto}h3{margin:14px 0 4px}</style>${ref.current.innerHTML}<script>setTimeout(()=>print(),200)</script>`,
    );
    w.document.close();
  };
  return (
    <Modal
      title="Cut list & cutting diagrams"
      onClose={onClose}
      wide="xl"
      footer={
        <>
          <button className="btn" onClick={csv}>
            <Download size={13} /> CSV
          </button>
          <button className="btn btn-primary" onClick={print}>
            <Printer size={13} /> Print
          </button>
        </>
      }
    >
      <div ref={ref} className="space-y-4 text-[13px]">
        <div>
          <h3 className="font-semibold">{p.name}: cut list</h3>
          <p className="text-[12px] text-zinc-600">
            {rows.reduce((s, r) => s + r.qty, 0)} parts · {totalBf.toFixed(1)} board feet · stock ≈ {formatMoney(cost, p.settings.currency)} · kerf {formatSmall(p.settings.kerf, units)}
          </p>
        </div>
        {rows.length === 0 ? (
          <p className="text-zinc-500">No parts yet.</p>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Qty</th>
                <th>Part</th>
                <th>Material</th>
                <th className="text-right">T</th>
                <th className="text-right">W</th>
                <th className="text-right">L</th>
                <th className="text-right">Bd ft</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="font-mono">{r.qty}</td>
                  <td>{r.names.join(' / ')}</td>
                  <td>{r.stock?.name ?? '?'}</td>
                  <td className="text-right font-mono whitespace-nowrap">{formatSmall(r.t, units)}</td>
                  <td className="text-right font-mono whitespace-nowrap">{formatSmall(r.w, units)}</td>
                  <td className="text-right font-mono whitespace-nowrap">{formatSmall(r.l, units)}</td>
                  <td className="text-right font-mono">{r.boardFeet.toFixed(2)}</td>
                  <td className="text-[11px] text-amber-700">{r.notes.join('; ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {plans.map((plan) => (
          <PlanDiagram key={plan.stock.id} plan={plan} units={units} currency={p.settings.currency} />
        ))}
        <p className="text-[11px] text-zinc-500">
          Diagrams are a good starting layout, not the only one. Check for defects, grain and knots before cutting. Parts wider than a board are cut as several strips and glued up.
        </p>
      </div>
    </Modal>
  );
}

function PlanDiagram({ plan, units, currency }: { plan: StockPlan; units: Units; currency: string }) {
  const s = plan.stock;
  const names = [...new Set([...(plan.boards ?? []).flatMap((b) => b.cuts.map((c) => c.ref.name)), ...(plan.sheets ?? []).flatMap((sh) => sh.placed.map((c) => c.ref.name))])];
  const color = (n: string) => PALETTE[names.indexOf(n) % PALETTE.length];
  return (
    <div>
      <h3 className="font-semibold">
        {s.name}: {plan.count} {s.kind === 'board' ? `board${plan.count === 1 ? '' : 's'} (${formatSmall(s.length, units)})` : `sheet${plan.count === 1 ? '' : 's'} (${formatSmall(s.width, units)} × ${formatSmall(s.length, units)})`} ·{' '}
        <span className="font-normal text-zinc-600">
          {formatMoney(plan.cost, currency)} · {plan.usedPct.toFixed(0)}% used
          {s.kind === 'board' && ` · ${(boardFeet(s.thickness, s.width, s.length) * plan.count).toFixed(1)} bd ft`}
        </span>
      </h3>
      {plan.oversize.length > 0 && (
        <p className="text-[12px] text-red-700">Too big for this stock: {plan.oversize.map((o) => o.name).join(', ')}. Use longer stock or join pieces.</p>
      )}
      {plan.boards && (
        <div className="space-y-1">
          {plan.boards.map((b, i) => {
            const H = 28;
            const W = 900;
            const k = W / b.stockLength;
            return (
              <svg key={i} viewBox={`0 0 ${W + 40} ${H + 2}`} className="block h-auto w-full max-w-4xl" fontFamily="ui-sans-serif, system-ui, sans-serif">
                <text x={0} y={H / 2 + 4} fontSize={11} fill="#52525b">
                  #{i + 1}
                </text>
                <g transform="translate(28,1)">
                  <rect width={W} height={H} fill="#f4f4f5" stroke="#71717a" />
                  {b.cuts.map((c, j) => (
                    <g key={j} transform={`translate(${c.offset * k},0)`}>
                      <rect width={c.length * k} height={H} fill={color(c.ref.name)} stroke="#3f3f46" />
                      {c.length * k > 30 && (
                        <text x={(c.length * k) / 2} y={H / 2 + 4} fontSize={10.5} textAnchor="middle" fill="#18181b">
                          {c.length * k > 110 ? `${c.ref.name} · ` : ''}
                          {formatSmall(c.length, units)}
                          {c.ref.w < s.width - 1e-3 ? ` (rip ${formatSmall(c.ref.w, units)})` : ''}
                        </text>
                      )}
                    </g>
                  ))}
                  {b.waste > 0.5 && (
                    <text x={W - 4} y={H / 2 + 4} fontSize={10} textAnchor="end" fill="#a1a1aa">
                      offcut {formatSmall(b.waste, units)}
                    </text>
                  )}
                </g>
              </svg>
            );
          })}
        </div>
      )}
      {plan.sheets && (
        <div className="flex flex-wrap gap-3">
          {plan.sheets.map((sh, i) => {
            const k = 420 / sh.length; // draw the sheet's long side vertically
            const W = sh.width * k;
            const H = sh.length * k;
            return (
              <div key={i}>
                <div className="text-[11px] text-zinc-600">
                  Sheet {i + 1} · {((sh.usedArea / (sh.width * sh.length)) * 100).toFixed(0)}% used
                </div>
                <svg width={W + 2} height={H + 2} viewBox={`-1 -1 ${W + 2} ${H + 2}`} fontFamily="ui-sans-serif, system-ui, sans-serif">
                  <rect width={W} height={H} fill="#f4f4f5" stroke="#71717a" />
                  {sh.placed.map((pl, j) => (
                    <g key={j}>
                      <rect x={pl.x * k} y={pl.y * k} width={pl.w * k} height={pl.h * k} fill={color(pl.ref.name)} stroke="#3f3f46" />
                      {pl.w * k > 26 && pl.h * k > 14 && (
                        <text
                          x={(pl.x + pl.w / 2) * k}
                          y={(pl.y + pl.h / 2) * k}
                          fontSize={9}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#18181b"
                          transform={pl.h > pl.w * 1.6 && pl.w * k < 60 ? `rotate(-90,${(pl.x + pl.w / 2) * k},${(pl.y + pl.h / 2) * k})` : undefined}
                        >
                          <tspan x={(pl.x + pl.w / 2) * k} dy="-0.5em">
                            {pl.ref.name}
                          </tspan>
                          <tspan x={(pl.x + pl.w / 2) * k} dy="1.1em">
                            {formatSmall(pl.w, units)} × {formatSmall(pl.h, units)}
                          </tspan>
                        </text>
                      )}
                    </g>
                  ))}
                </svg>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const KEYS: [string, string][] = [
  ['Click / Ctrl+click', 'Select / add or remove (Shift+click too)'],
  ['Drag a part (2D view)', 'Move it (snaps to other parts)'],
  ['Drag a square handle', 'Change its size'],
  ['Drag the round handle', 'Rotate in that view (15° steps)'],
  ['Drag empty space', 'Pan the view'],
  ['Scroll', 'Zoom'],
  ['Double-click a 2D view', 'Fit that view'],
  ['3D: drag / right-drag', 'Orbit / pan'],
  ['3D: drag a ring', 'Rotate the selection (15° steps)'],
  ['B', 'Add a board'],
  ['Del', 'Delete'],
  ['Ctrl+C / Ctrl+V', 'Copy / paste parts (also between projects)'],
  ['Ctrl+X', 'Cut'],
  ['Ctrl+D', 'Duplicate'],
  ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'],
  ['Arrows', 'Nudge in the active view (Shift: ×8)'],
  ['L', 'Lock / unlock'],
  ['0', 'Fit all views'],
  ['Alt while dragging', 'No snapping (1/32", 1°)'],
];

function HelpModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Woodworking designer: keys & mouse" onClose={onClose} wide>
      <div className="grid gap-x-6 sm:grid-cols-2">
        {KEYS.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2 border-b border-zinc-100 py-1 text-[13px]">
            <span className="font-mono text-[12px] text-zinc-700">{k}</span>
            <span className="text-right text-zinc-600">{v}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 space-y-1 text-[12px] text-zinc-600">
        <p>X runs left–right, Y runs front–back, Z is up. Every part is a box: set its size and position, or drag it in the Top, Front and Side views.</p>
        <p>
          Rotating turns the selection about its middle. Several selected parts turn together as one piece. Locked parts can&apos;t be rotated.
        </p>
        <p>
          In the four-view layout, the 5th-view button adds a view of the other side of the project: 3D from behind, Back, Left side or Bottom. You can select, move and rotate parts there
          too. In one-view layout, pick those views from the list.
        </p>
        <p>On a Mac, use Cmd in place of Ctrl.</p>
        <p>Lumber uses actual sizes (a 2x4 is 1-1/2&quot; × 3-1/2&quot;). Change prices and sizes in the Stock tab.</p>
      </div>
    </Modal>
  );
}
