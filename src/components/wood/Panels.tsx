'use client';

import { useState } from 'react';
import type { Draft } from 'immer';
import { Copy, Eye, EyeOff, FlipHorizontal, Lock, LockOpen, Plus, Trash2 } from 'lucide-react';
import type { WoodPart, WoodProject, WoodStock } from '@/lib/model';
import { lumberCatalog } from '@/lib/catalog';
import { boardFeet, formatMoney, formatSmall } from '@/lib/units';
import { partDims, projectBounds } from '@/lib/wood';
import { uid } from '@/lib/id';
import { Check, ColorInput, Empty, Field, LengthInput, NumberInput, Section, Select, TextArea, TextInput, cx } from '@/components/ui';
import { LinkList } from '@/components/links';
import { addPart, arrayPart, deleteSel, duplicateSel, mirrorCopy, orientThickness, toggleLockSel } from './actions';
import { isAdditive, partColor } from './OrthoView';
import { useWood, type Axis } from './store';

const AXIS_NAME: Record<Axis, string> = { x: 'width (X)', y: 'depth (Y)', z: 'height (Z)' };

/* ------------------------------------------------------------------ */

export function PartPanel() {
  const p = useWood((s) => s.project)!;
  const sel = useWood((s) => s.sel);
  if (sel.length === 0)
    return (
      <div className="p-3 text-[12px] text-zinc-500">
        Click a part in any view to select it. Ctrl+click (Cmd+click on a Mac) or Shift+click to select several.
        <AddButtons />
      </div>
    );
  if (sel.length > 1) return <MultiPanel />;
  const part = p.parts.find((x) => x.id === sel[0]);
  if (!part) return null;
  return <OnePart key={part.id} part={part} />;
}

function AddButtons() {
  const p = useWood((s) => s.project)!;
  const boards = p.stock.filter((s) => s.kind === 'board');
  const sheets = p.stock.filter((s) => s.kind === 'sheet');
  return (
    <div className="mt-3 space-y-2">
      <Field label="Add a board">
        <Select value="" options={[{ value: '', label: 'Choose lumber…' }, ...boards.map((b) => ({ value: b.id, label: b.name }))]} onChange={(v) => v && addPart(v)} />
      </Field>
      <Field label="Add a panel">
        <Select value="" options={[{ value: '', label: 'Choose sheet goods…' }, ...sheets.map((b) => ({ value: b.id, label: b.name }))]} onChange={(v) => v && addPart(v)} />
      </Field>
    </div>
  );
}

function MultiPanel() {
  const p = useWood((s) => s.project)!;
  const sel = useWood((s) => s.sel);
  const parts = p.parts.filter((x) => sel.includes(x.id));
  const b = projectBounds(parts)!;
  const units = p.settings.units;
  return (
    <div>
      <div className="flex flex-wrap gap-1 border-b border-zinc-200 p-2">
        <button className="btn" onClick={() => toggleLockSel()}>
          <Lock size={13} /> Lock / unlock
        </button>
        <button className="btn" onClick={() => duplicateSel()}>
          <Copy size={13} /> Duplicate
        </button>
        <button className="btn btn-danger ml-auto" onClick={() => deleteSel()}>
          <Trash2 size={13} />
        </button>
      </div>
      <div className="space-y-1 p-2 text-[12px]">
        <p className="font-medium">{sel.length} parts selected</p>
        <p className="font-mono text-zinc-600">
          {formatSmall(b.max.x - b.min.x, units)} W × {formatSmall(b.max.y - b.min.y, units)} D × {formatSmall(b.max.z - b.min.z, units)} H
        </p>
        <p className="text-zinc-500">
          Drag any of them in a 2D view to move the group. Drag the round handle in a 2D view, or a ring in 3D, to rotate them together. Arrow keys nudge in the active view.
        </p>
      </div>
    </div>
  );
}

function OnePart({ part }: { part: WoodPart }) {
  const p = useWood((s) => s.project)!;
  const mutate = useWood((s) => s.mutate);
  const units = p.settings.units;
  const stock = p.stock.find((s) => s.id === part.stockId);
  const locked = !!part.locked;
  const upd = (fn: (x: Draft<WoodPart>) => void) =>
    mutate((d) => {
      const x = d.parts.find((q) => q.id === part.id);
      if (x) fn(x);
    });
  const [t, w, l] = partDims(part);
  const [arr, setArr] = useState<{ n: number; axis: Axis; gap: number }>({ n: 4, axis: 'x', gap: part.size.x + 2 });
  const tAxis = (['x', 'y', 'z'] as Axis[]).find((a) => Math.abs(part.size[a] - t) < 1e-9)!;

  return (
    <div>
      {locked && (
        <div className="flex items-center justify-between border-b border-amber-200 bg-amber-50 px-2 py-1.5 text-[12px] text-amber-900">
          <span className="flex items-center gap-1">
            <Lock size={12} /> Locked: it cannot be moved or edited
          </span>
          <button className="btn h-6 px-1.5 text-[12px]" onClick={() => upd((x) => void (x.locked = false))}>
            <LockOpen size={12} /> Unlock
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-1 border-b border-zinc-200 p-2">
        <button className={cx('btn', locked && 'btn-on')} onClick={() => toggleLockSel()} title="Lock (L)">
          {locked ? <Lock size={13} /> : <LockOpen size={13} />} {locked ? 'Locked' : 'Lock'}
        </button>
        <button className="btn" onClick={() => duplicateSel()} title="Duplicate (Ctrl+D)">
          <Copy size={13} /> Duplicate
        </button>
        <button className="btn" onClick={() => mirrorCopy(part.id, 'x')} title="Mirror copy to the other side (left ↔ right)">
          <FlipHorizontal size={13} /> Mirror
        </button>
        <button className="btn btn-danger ml-auto" disabled={locked} onClick={() => deleteSel()} title="Delete (Del)">
          <Trash2 size={13} />
        </button>
      </div>
      <Section title="Part">
        <div className="flex gap-2">
          <Field label="Name" className="flex-1">
            <TextInput value={part.name} disabled={locked} onChange={(v) => upd((x) => void (x.name = v))} />
          </Field>
          <Field label="Color">
            <ColorInput value={partColor(p, part)} disabled={locked} onChange={(v) => upd((x) => void (x.color = v))} />
          </Field>
        </div>
        <Field label="Material" hint={stock ? `${formatSmall(stock.thickness, units)} thick${stock.kind === 'board' ? ` × ${formatSmall(stock.width, units)} wide` : ''} × ${formatSmall(stock.length, units)} long` : undefined}>
          <Select
            value={part.stockId}
            disabled={locked}
            options={p.stock.map((s) => ({ value: s.id, label: `${s.name} (${s.kind})` }))}
            onChange={(v) =>
              mutate((d) => {
                const x = d.parts.find((q) => q.id === part.id)!;
                const s = d.stock.find((q) => q.id === v)!;
                x.stockId = v;
                // keep the part the same shape but match the new stock thickness
                const ta = (['x', 'y', 'z'] as Axis[]).reduce((m, a) => (x.size[a] < x.size[m] ? a : m), 'x' as Axis);
                x.size[ta] = s.thickness;
                if (s.kind === 'board') {
                  const rest = (['x', 'y', 'z'] as Axis[]).filter((a) => a !== ta);
                  const wa = x.size[rest[0]] <= x.size[rest[1]] ? rest[0] : rest[1];
                  x.size[wa] = s.width;
                }
              })
            }
          />
        </Field>
        <div className="grid grid-cols-3 gap-1.5">
          {(['x', 'y', 'z'] as Axis[]).map((a) => (
            <Field key={a} label={a === 'x' ? 'Width (X)' : a === 'y' ? 'Depth (Y)' : 'Height (Z)'}>
              <LengthInput scale="small" value={part.size[a]} units={units} min={1 / 32} disabled={locked} onChange={(v) => upd((x) => void (x.size[a] = v))} />
            </Field>
          ))}
          {(['x', 'y', 'z'] as Axis[]).map((a) => (
            <Field key={`p${a}`} label={`${a.toUpperCase()} position`}>
              <LengthInput scale="small" value={part.pos[a]} units={units} disabled={locked} onChange={(v) => upd((x) => void (x.pos[a] = v))} />
            </Field>
          ))}
        </div>
        <div>
          <span className="lbl block pb-0.5">Thickness runs along</span>
          <div className="flex gap-1">
            {(['x', 'y', 'z'] as Axis[]).map((a) => (
              <button key={a} className={cx('btn h-6 flex-1 text-[12px]', tAxis === a && 'btn-on')} disabled={locked} onClick={() => orientThickness(part.id, a)} title={`Turn the part so its thickness is its ${AXIS_NAME[a]}`}>
                {a === 'z' ? 'Lay flat' : a === 'x' ? 'Side (X)' : 'Face front (Y)'}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(['x', 'y', 'z'] as Axis[]).map((a) => (
            <Field key={`r${a}`} label={`Tilt ${a.toUpperCase()}`}>
              <NumberInput value={part.rot[a]} step={15} suffix="°" disabled={locked} onChange={(v) => upd((x) => void (x.rot[a] = v))} />
            </Field>
          ))}
        </div>
        <p className="text-[11px] text-zinc-500">Or rotate with the mouse: drag the round handle in a 2D view, or a ring in 3D.</p>
        <p className="text-[11px] text-zinc-500">
          Cut size: <span className="font-mono">{formatSmall(t, units)} × {formatSmall(w, units)} × {formatSmall(l, units)}</span> · {boardFeet(t, w, l).toFixed(2)} bd ft
        </p>
        {stock && (Math.abs(t - stock.thickness) > 1e-3 || (stock.kind === 'board' && w > stock.width + 1e-3)) && (
          <p className="text-[11px] text-amber-700">
            {Math.abs(t - stock.thickness) > 1e-3 && `Thickness differs from ${stock.name} (${formatSmall(stock.thickness, units)}). `}
            {stock.kind === 'board' && w > stock.width + 1e-3 && `Wider than one ${stock.name}: it will be glued up from several boards.`}
          </p>
        )}
        {stock?.kind === 'sheet' && (
          <Check checked={!!part.grain} disabled={locked} onChange={(v) => upd((x) => void (x.grain = v))} label="Grain must run along the length" title="Stops the cutting diagram from turning this part sideways" />
        )}
        <Check checked={!!part.hidden} onChange={(v) => upd((x) => void (x.hidden = v))} label="Hide (left out of views and cut list)" />
      </Section>
      <Section title="Repeat (slats, shelves, legs)" defaultOpen={false}>
        <div className="grid grid-cols-3 gap-1.5">
          <Field label="Copies">
            <NumberInput value={arr.n} min={2} max={100} onChange={(v) => setArr({ ...arr, n: Math.round(v) })} />
          </Field>
          <Field label="Along">
            <Select
              value={arr.axis}
              options={[
                { value: 'x', label: 'X (width)' },
                { value: 'y', label: 'Y (depth)' },
                { value: 'z', label: 'Z (height)' },
              ]}
              onChange={(v) => setArr({ ...arr, axis: v, gap: part.size[v] + 2 })}
            />
          </Field>
          <Field label="Every">
            <LengthInput scale="small" value={arr.gap} units={units} min={0} onChange={(v) => setArr({ ...arr, gap: v })} />
          </Field>
        </div>
        <p className="text-[11px] text-zinc-500">
          Gap between copies: {formatSmall(Math.max(0, arr.gap - part.size[arr.axis]), units)} (spacing is start to start).
        </p>
        <button className="btn w-full" disabled={locked} onClick={() => arrayPart(part.id, arr.n, arr.axis, arr.gap)}>
          <Plus size={13} /> Make {arr.n} in a row
        </button>
      </Section>
      <Section title="Notes" defaultOpen={!!part.notes}>
        <TextArea value={part.notes || ''} onChange={(v) => upd((x) => void (x.notes = v))} placeholder="Joinery, edge banding, finish…" />
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function PartsList() {
  const p = useWood((s) => s.project)!;
  const sel = useWood((s) => s.sel);
  const mutate = useWood((s) => s.mutate);
  const select = useWood((s) => s.select);
  const units = p.settings.units;
  if (!p.parts.length)
    return (
      <div className="p-3">
        <Empty>No parts yet.</Empty>
        <AddButtons />
      </div>
    );
  return (
    <div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Part</th>
            <th>Size (T × W × L)</th>
            <th className="w-12" />
          </tr>
        </thead>
        <tbody>
          {p.parts.map((q) => {
            const [t, w, l] = partDims(q);
            return (
              <tr key={q.id} className={cx('cursor-pointer hover:bg-zinc-50', sel.includes(q.id) && 'bg-blue-50')} onClick={(e) => select(q.id, isAdditive(e))}>
                <td className={cx(q.hidden && 'text-zinc-400 line-through')}>
                  <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm border border-zinc-300 align-middle" style={{ background: partColor(p, q) }} />
                  {q.name}
                </td>
                <td className="font-mono text-[11px] whitespace-nowrap">
                  {formatSmall(t, units)} × {formatSmall(w, units)} × {formatSmall(l, units)}
                </td>
                <td className="text-right whitespace-nowrap">
                  <button
                    className="text-zinc-500 hover:text-zinc-900"
                    onClick={(e) => {
                      e.stopPropagation();
                      mutate((d) => {
                        const x = d.parts.find((z) => z.id === q.id)!;
                        x.hidden = !x.hidden;
                      });
                    }}
                    title={q.hidden ? 'Show' : 'Hide'}
                  >
                    {q.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                  </button>{' '}
                  <button
                    className={q.locked ? 'text-orange-600' : 'text-zinc-300 hover:text-zinc-700'}
                    onClick={(e) => {
                      e.stopPropagation();
                      mutate((d) => {
                        const x = d.parts.find((z) => z.id === q.id)!;
                        x.locked = !x.locked;
                      });
                    }}
                    title={q.locked ? 'Unlock' : 'Lock'}
                  >
                    {q.locked ? <Lock size={12} /> : <LockOpen size={12} />}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="flex gap-1 p-2">
        <button className="btn flex-1" onClick={() => mutate((d) => void d.parts.forEach((q) => (q.locked = true)))}>
          <Lock size={13} /> Lock all
        </button>
        <button className="btn flex-1" onClick={() => mutate((d) => void d.parts.forEach((q) => (q.locked = false)))}>
          <LockOpen size={13} /> Unlock all
        </button>
      </div>
      <div className="px-2 pb-2">
        <AddButtons />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function StockPanel() {
  const p = useWood((s) => s.project)!;
  const mutate = useWood((s) => s.mutate);
  const units = p.settings.units;
  const [open, setOpen] = useState<string | null>(null);
  const upd = (id: string, fn: (x: Draft<WoodStock>) => void) =>
    mutate((d) => {
      const x = d.stock.find((q) => q.id === id);
      if (x) fn(x);
    });
  const catalog = lumberCatalog();
  return (
    <div>
      <div className="border-b border-zinc-200 p-2">
        <Select
          value=""
          options={[
            { value: '', label: '+ Add lumber or sheet goods…' },
            { value: 'custom-board', label: 'Custom board' },
            { value: 'custom-sheet', label: 'Custom sheet' },
            ...catalog.map((c, i) => ({ value: String(i), label: `Catalog: ${c.name} (${c.kind})` })),
          ]}
          onChange={(v) => {
            if (!v) return;
            let s: WoodStock;
            if (v === 'custom-board') s = { ...catalog[9], id: uid(), name: 'Hardwood 4/4', thickness: 0.8125, width: 6, length: 96, price: 30, color: '#b07a4a', links: [] };
            else if (v === 'custom-sheet') s = { ...catalog[14], id: uid(), name: 'Baltic birch 3/4"', width: 60, length: 60, price: 85, links: [] };
            else s = catalog[Number(v)];
            mutate((d) => void d.stock.push(s));
            setOpen(s.id);
          }}
        />
        <p className="pt-1 text-[11px] text-zinc-500">Prices are rough placeholders. Set yours so the cost estimate is right.</p>
      </div>
      {p.stock.map((s) => {
        const used = p.parts.filter((q) => q.stockId === s.id).length;
        const isOpen = open === s.id;
        return (
          <div key={s.id} className="border-b border-zinc-200">
            <div className="flex cursor-pointer items-center gap-1.5 px-2 py-1.5 hover:bg-zinc-50" onClick={() => setOpen(isOpen ? null : s.id)}>
              <span className="h-3.5 w-3.5 shrink-0 rounded-sm border border-zinc-300" style={{ background: s.color }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">{s.name}</span>
                <span className="block truncate text-[11px] text-zinc-500">
                  {formatSmall(s.thickness, units)} × {formatSmall(s.width, units)} × {formatSmall(s.length, units)} · {formatMoney(s.price, p.settings.currency)}/{s.kind === 'board' ? 'board' : 'sheet'}
                </span>
              </span>
              {used > 0 && <span className="rounded bg-blue-50 px-1 text-[10px] text-blue-700">{used} parts</span>}
            </div>
            {isOpen && (
              <div className="space-y-2 px-2 pb-2">
                <div className="flex gap-2">
                  <Field label="Name" className="flex-1">
                    <TextInput value={s.name} onChange={(v) => upd(s.id, (x) => void (x.name = v))} />
                  </Field>
                  <Field label="Color">
                    <ColorInput value={s.color} onChange={(v) => upd(s.id, (x) => void (x.color = v))} />
                  </Field>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <Field label="Thickness" hint="actual, not nominal">
                    <LengthInput scale="small" value={s.thickness} units={units} min={1 / 32} onChange={(v) => upd(s.id, (x) => void (x.thickness = v))} />
                  </Field>
                  <Field label="Width">
                    <LengthInput scale="small" value={s.width} units={units} min={0.25} onChange={(v) => upd(s.id, (x) => void (x.width = v))} />
                  </Field>
                  <Field label="Length">
                    <LengthInput scale="small" value={s.length} units={units} min={1} onChange={(v) => upd(s.id, (x) => void (x.length = v))} />
                  </Field>
                  <Field label="Kind">
                    <Select
                      value={s.kind}
                      options={[
                        { value: 'board', label: 'Board' },
                        { value: 'sheet', label: 'Sheet' },
                      ]}
                      onChange={(v) => upd(s.id, (x) => void (x.kind = v))}
                    />
                  </Field>
                  <Field label="Price each">
                    <NumberInput value={s.price} min={0} step={0.5} onChange={(v) => upd(s.id, (x) => void (x.price = v))} />
                  </Field>
                </div>
                <LinkList links={s.links} searchQuery={s.name} onChange={(l) => upd(s.id, (x) => void (x.links = l))} />
                <button
                  className="btn btn-danger"
                  disabled={used > 0}
                  title={used ? 'Parts use this stock. Change them first.' : ''}
                  onClick={() => mutate((d) => void (d.stock = d.stock.filter((x) => x.id !== s.id)))}
                >
                  <Trash2 size={13} /> Remove
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function ProjectPanel() {
  const p = useWood((s) => s.project)!;
  const mutate = useWood((s) => s.mutate);
  const units = p.settings.units;
  const b = projectBounds(p.parts);
  return (
    <div>
      <Section title="Project">
        <Field label="Name">
          <TextInput value={p.name} onChange={(v) => mutate((d) => void (d.name = v || 'Untitled'))} />
        </Field>
        {b && (
          <p className="font-mono text-[12px] text-zinc-700">
            Overall {formatSmall(b.max.x - b.min.x, units)} W × {formatSmall(b.max.y - b.min.y, units)} D × {formatSmall(b.max.z - b.min.z, units)} H · {p.parts.length} parts
          </p>
        )}
        <Field label="Build notes">
          <TextArea value={p.notes} rows={5} onChange={(v) => mutate((d) => void (d.notes = v))} placeholder="Steps, joinery, finish, things to remember…" />
        </Field>
      </Section>
      <Section title="Guides, videos & stores">
        <LinkList links={p.links} searchQuery={p.name} onChange={(l) => mutate((d) => void (d.links = l))} />
      </Section>
      <Section title="Hardware & supplies" defaultOpen={p.extras.length > 0}>
        <Extras />
      </Section>
      <Section title="Settings">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Units">
            <Select
              value={units}
              options={[
                { value: 'imperial', label: 'Inches' },
                { value: 'metric', label: 'Metric (mm)' },
              ]}
              onChange={(v) => mutate((d) => void (d.settings.units = v))}
            />
          </Field>
          <Field label="Saw kerf" hint="Blade width lost per cut">
            <LengthInput scale="small" value={p.settings.kerf} units={units} min={0} onChange={(v) => mutate((d) => void (d.settings.kerf = v))} />
          </Field>
          <Field label="Snap step">
            <LengthInput scale="small" value={p.settings.grid} units={units} min={1 / 32} onChange={(v) => mutate((d) => void (d.settings.grid = v))} />
          </Field>
          <Field label="Sales tax">
            <NumberInput value={p.settings.taxPct} min={0} max={50} step={0.25} suffix="%" onChange={(v) => mutate((d) => void (d.settings.taxPct = v))} />
          </Field>
        </div>
        <div className="flex gap-3">
          <Check checked={p.settings.snap} onChange={(v) => mutate((d) => void (d.settings.snap = v))} label="Snap" />
          <Check checked={p.settings.showDims} onChange={(v) => mutate((d) => void (d.settings.showDims = v))} label="Show dimensions" />
        </div>
      </Section>
    </div>
  );
}

function Extras() {
  const p = useWood((s) => s.project)!;
  const mutate = useWood((s) => s.mutate);
  const upd = (id: string, fn: (x: Draft<WoodProject['extras'][number]>) => void) =>
    mutate((d) => {
      const x = d.extras.find((q) => q.id === id);
      if (x) fn(x);
    });
  return (
    <div className="space-y-2">
      {p.extras.map((e) => (
        <div key={e.id} className="space-y-1 rounded border border-zinc-200 p-1.5">
          <div className="flex gap-1">
            <TextInput value={e.name} onChange={(v) => upd(e.id, (x) => void (x.name = v))} />
            <button className="btn btn-ghost px-1 text-zinc-500" onClick={() => mutate((d) => void (d.extras = d.extras.filter((x) => x.id !== e.id)))}>
              <Trash2 size={12} />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            <NumberInput value={e.qty} min={0} onChange={(v) => upd(e.id, (x) => void (x.qty = v))} />
            <TextInput value={e.unit} onChange={(v) => upd(e.id, (x) => void (x.unit = v))} />
            <NumberInput value={e.price} min={0} step={0.5} onChange={(v) => upd(e.id, (x) => void (x.price = v))} />
          </div>
        </div>
      ))}
      <button
        className="btn"
        onClick={() => mutate((d) => void d.extras.push({ id: uid(), name: 'Wood screws', qty: 1, unit: 'box', price: 8, category: 'Hardware', links: [] }))}
      >
        <Plus size={13} /> Add hardware / supply
      </button>
    </div>
  );
}
