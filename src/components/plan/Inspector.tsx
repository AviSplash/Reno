'use client';

import type { Draft } from 'immer';
import { Copy, FlipHorizontal, Lock, LockOpen, RotateCcw, RotateCw, Ruler, Trash2 } from 'lucide-react';
import type { Dimension, FloorPlanProject, FlooringMaterial, FlooringPlan, Item, Note, Opening, OpeningType, PatternId, Room, RoomTrim, Wall } from '@/lib/model';
import { add, dist, isRectangle, mul, norm, perimeter, polygonArea, stretchEdge, sub } from '@/lib/geometry';
import { formatArea, formatLength, formatMoney, formatSmall, sqft } from '@/lib/units';
import { PATTERNS, defaultPlan, flooringQuantity } from '@/lib/flooring';
import { roomPaintAreas, roomTrimSegments } from '@/lib/finishes';
import { FURNITURE_BY_KEY } from '@/lib/catalog';
import { Check, ColorInput, Empty, Field, LengthInput, NumberInput, Section, Select, TextArea, TextInput, cx } from '@/components/ui';
import { LinkList } from '@/components/links';
import { deleteSelection, duplicateSelection, reorderItem, rotateSelection, toggleLockSelection } from './actions';
import { deleteVertex } from './Canvas';
import { hostGeom } from './render';
import { findEl, isLocked, roomLayoutCached, usePlan, type Sel } from './store';

/* ------------------------------------------------------------------ */

function LockBanner({ s }: { s: Sel }) {
  const p = usePlan((x) => x.project)!;
  const el = findEl(p, s) as { locked?: boolean } | undefined;
  if (!isLocked(p, s)) return null;
  const layer = !el?.locked;
  const layerName = s.kind === 'item' ? 'Furniture' : s.kind === 'opening' ? 'Doors & windows' : s.kind === 'note' ? 'Notes' : 'Rooms & walls';
  return (
    <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-2 py-1.5 text-[12px] text-amber-900">
      <span className="flex items-center gap-1">
        <Lock size={12} /> {layer ? `The ${layerName} layer is locked` : 'Locked: it cannot be moved or edited'}
      </span>
      <button
        className="btn h-6 px-1.5 text-[12px]"
        onClick={() =>
          usePlan.getState().mutate((d) => {
            if (layer) {
              const key = s.kind === 'item' ? 'items' : s.kind === 'opening' ? 'openings' : s.kind === 'note' ? 'notes' : 'rooms';
              d.settings.lock[key] = false;
            } else {
              const e = findEl(d as FloorPlanProject, s) as { locked?: boolean };
              e.locked = false;
            }
          })
        }
      >
        <LockOpen size={12} /> Unlock
      </button>
    </div>
  );
}

function ActionsRow({ s, extra }: { s: Sel; extra?: React.ReactNode }) {
  const p = usePlan((x) => x.project)!;
  const locked = isLocked(p, s);
  const el = findEl(p, s) as { locked?: boolean } | undefined;
  return (
    <div className="flex flex-wrap gap-1 border-b border-zinc-200 p-2">
      <button className={cx('btn', el?.locked && 'btn-on')} onClick={() => toggleLockSelection()} title="Lock / unlock (L)">
        {el?.locked ? <Lock size={13} /> : <LockOpen size={13} />} {el?.locked ? 'Locked' : 'Lock'}
      </button>
      {s.kind !== 'opening' && (
        <button className="btn" onClick={() => duplicateSelection()} title="Duplicate (Ctrl+D)">
          <Copy size={13} /> Duplicate
        </button>
      )}
      {extra}
      <button className="btn btn-danger ml-auto" disabled={locked} onClick={() => deleteSelection()} title="Delete (Del)">
        <Trash2 size={13} />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Rooms                                                               */
/* ------------------------------------------------------------------ */

function RoomProps({ room }: { room: Room }) {
  const p = usePlan((s) => s.project)!;
  const vertex = usePlan((s) => s.vertex);
  const mutate = usePlan((s) => s.mutate);
  const units = p.settings.units;
  const sel: Sel = { kind: 'room', id: room.id };
  const locked = isLocked(p, sel);
  const upd = (fn: (r: Draft<Room>) => void) =>
    mutate((d) => {
      const r = d.rooms.find((x) => x.id === room.id);
      if (r) fn(r);
    });
  const pts = room.points;
  const rect = isRectangle(pts);
  const area = polygonArea(pts);
  const vIdx = vertex?.roomId === room.id ? vertex.index : null;

  return (
    <div>
      <LockBanner s={sel} />
      <ActionsRow
        s={sel}
        extra={
          <>
            <button className="btn" disabled={locked} onClick={() => rotateSelection(90)} title="Rotate 90° (])">
              <RotateCw size={13} />
            </button>
          </>
        }
      />
      <Section title="Room">
        <div className="flex gap-2">
          <Field label="Name" className="flex-1">
            <TextInput value={room.name} disabled={locked} onChange={(v) => upd((r) => void (r.name = v))} />
          </Field>
          <Field label="Tint">
            <ColorInput value={room.color || '#f7f7f5'} disabled={locked} onChange={(v) => upd((r) => void (r.color = v))} />
          </Field>
        </div>
        {rect ? (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Width">
              <LengthInput value={dist(pts[0], pts[1])} units={units} min={6} disabled={locked} onChange={(v) => upd((r) => void (r.points = stretchEdge(r.points as Room['points'], 0, v)))} />
            </Field>
            <Field label="Length">
              <LengthInput value={dist(pts[1], pts[2])} units={units} min={6} disabled={locked} onChange={(v) => upd((r) => void (r.points = stretchEdge(r.points as Room['points'], 1, v)))} />
            </Field>
          </div>
        ) : null}
        <div>
          <span className="lbl block pb-0.5">Walls (inside length)</span>
          <div className="grid grid-cols-2 gap-1">
            {pts.map((a, i) => (
              <div key={i} className="flex items-center gap-1">
                <span className="w-5 shrink-0 text-right font-mono text-[11px] text-zinc-500">{i + 1}</span>
                <LengthInput
                  value={dist(a, pts[(i + 1) % pts.length])}
                  units={units}
                  min={1}
                  disabled={locked}
                  onChange={(v) => upd((r) => void (r.points = stretchEdge(r.points as Room['points'], i, v)))}
                />
              </div>
            ))}
          </div>
          <p className="pt-1 text-[11px] text-zinc-500">Changing a wall stretches the room. Wall numbers match the blue tags on the plan.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 text-[12px]">
          <div>
            <span className="lbl block">Area</span>
            <span className="font-mono">{formatArea(area, units)}</span>
          </div>
          <div>
            <span className="lbl block">Perimeter</span>
            <span className="font-mono">{formatLength(perimeter(pts), units)}</span>
          </div>
        </div>
        <Field label="Ceiling height" hint={room.ceilingHeight == null ? `Project default (${formatLength(p.settings.ceilingHeight, units)})` : undefined}>
          <LengthInput
            value={room.ceilingHeight ?? p.settings.ceilingHeight}
            units={units}
            min={12}
            disabled={locked}
            onChange={(v) => upd((r) => void (r.ceilingHeight = v))}
          />
        </Field>
        {vIdx !== null && pts[vIdx] && (
          <div className="rounded border border-blue-200 bg-blue-50 p-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-blue-900">Corner {vIdx + 1}</span>
              <button className="btn h-6 px-1.5 text-[12px]" disabled={locked || pts.length <= 3} onClick={() => deleteVertex(room.id, vIdx)}>
                <Trash2 size={12} /> Delete corner
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1 pt-1">
              <Field label="X">
                <LengthInput value={pts[vIdx].x} units={units} disabled={locked} onChange={(v) => upd((r) => void (r.points[vIdx].x = v))} />
              </Field>
              <Field label="Y">
                <LengthInput value={pts[vIdx].y} units={units} disabled={locked} onChange={(v) => upd((r) => void (r.points[vIdx].y = v))} />
              </Field>
            </div>
          </div>
        )}
      </Section>
      <FlooringSection room={room} locked={locked} />
      <TrimSection room={room} locked={locked} />
      <PaintSection room={room} locked={locked} />
      <Section title="Notes & links" defaultOpen={!!(room.notes || room.links?.length)}>
        <TextArea value={room.notes || ''} disabled={locked} placeholder="Anything to remember about this room" onChange={(v) => upd((r) => void (r.notes = v))} />
        <LinkList
          links={room.links || []}
          disabled={locked}
          searchQuery={`${room.name} renovation`}
          onChange={(l) => upd((r) => void (r.links = l))}
        />
      </Section>
    </div>
  );
}

function FlooringSection({ room, locked }: { room: Room; locked: boolean }) {
  const p = usePlan((s) => s.project)!;
  const mutate = usePlan((s) => s.mutate);
  const set = usePlan((s) => s.set);
  const units = p.settings.units;
  const fl = room.flooring;
  const mat = fl ? p.materials.find((m) => m.id === fl.materialId) : undefined;
  const layout = fl && mat ? roomLayoutCached(room, p) : null;
  const q = layout && mat ? flooringQuantity(mat, layout.newPieces, layout.areaSqIn, layout.sheetLength) : null;
  const updPlan = (fn: (f: Draft<FlooringPlan>) => void) =>
    mutate((d) => {
      const r = d.rooms.find((x) => x.id === room.id);
      if (r?.flooring) fn(r.flooring);
    });
  const options = [{ value: '', label: '— No flooring —' }, ...p.materials.map((m) => ({ value: m.id, label: m.name }))];
  const patterns = PATTERNS.filter((x) => !mat || x.types.includes(mat.type));
  return (
    <Section title="Flooring" right={q ? <span className="font-mono text-[11px] font-normal text-zinc-500">{q.boxes ? `${q.boxes} box${q.boxes === 1 ? '' : 'es'}` : ''}</span> : null}>
      <Field label="Material">
        <Select
          value={fl?.materialId ?? ''}
          disabled={locked}
          options={options}
          onChange={(id) =>
            mutate((d) => {
              const r = d.rooms.find((x) => x.id === room.id)!;
              if (!id) r.flooring = null;
              else {
                const m = d.materials.find((x) => x.id === id)!;
                const keep = r.flooring && PATTERNS.find((x) => x.id === r.flooring!.pattern)?.types.includes(m.type);
                r.flooring = keep ? { ...r.flooring!, materialId: id } : defaultPlan(m as FlooringMaterial);
              }
            })
          }
        />
      </Field>
      {p.materials.length === 0 && <Empty>Add a flooring material in the Materials tab first.</Empty>}
      {fl && mat && (
        <>
          <Field label="Pattern" hint={PATTERNS.find((x) => x.id === fl.pattern)?.hint}>
            <Select
              value={fl.pattern}
              disabled={locked}
              options={patterns.map((x) => ({ value: x.id, label: x.label }))}
              onChange={(v) => updPlan((f) => void (f.pattern = v as PatternId))}
            />
          </Field>
          <div>
            <span className="lbl block pb-0.5">Direction</span>
            <div className="flex items-center gap-1">
              {[0, 90, 45, 135].map((a) => (
                <button
                  key={a}
                  className={cx('btn h-6 px-1.5 text-[12px]', Math.abs(fl.angle - a) < 0.01 && 'btn-on')}
                  disabled={locked}
                  onClick={() => updPlan((f) => void (f.angle = a))}
                  title={a === 0 ? 'Runs left–right' : a === 90 ? 'Runs up–down' : 'Diagonal'}
                >
                  {a === 0 ? '↔' : a === 90 ? '↕' : a === 45 ? '⤡' : '⤢'} {a}°
                </button>
              ))}
              <NumberInput className="w-16" value={fl.angle} min={-360} max={360} step={1} suffix="°" disabled={locked} onChange={(v) => updPlan((f) => void (f.angle = v))} />
            </div>
            <p className="pt-0.5 text-[11px] text-zinc-500">Tip: run planks parallel to the longest wall or toward the main light source.</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Shift along" hint="Moves the start joint">
              <LengthInput scale="small" value={fl.offsetU} units={units} disabled={locked} onChange={(v) => updPlan((f) => void (f.offsetU = v))} />
            </Field>
            <Field label="Shift across" hint={fl.balanceRows ? 'Added to balanced rows' : 'Moves the first row'}>
              <LengthInput scale="small" value={fl.offsetV} units={units} disabled={locked} onChange={(v) => updPlan((f) => void (f.offsetV = v))} />
            </Field>
            <Field label="Expansion gap" hint="Left at every wall">
              <LengthInput scale="small" min={0} value={fl.gap} units={units} disabled={locked} onChange={(v) => updPlan((f) => void (f.gap = v))} />
            </Field>
            {fl.pattern === 'stagger' && (
              <>
                <Field label="Min. joint stagger">
                  <LengthInput scale="small" min={0} value={fl.minStagger} units={units} disabled={locked} onChange={(v) => updPlan((f) => void (f.minStagger = v))} />
                </Field>
                <Field label="Shortest end piece">
                  <LengthInput scale="small" min={0} value={fl.minPiece} units={units} disabled={locked} onChange={(v) => updPlan((f) => void (f.minPiece = v))} />
                </Field>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <Check checked={fl.balanceRows} disabled={locked} onChange={(v) => updPlan((f) => void (f.balanceRows = v))} label="Balance first/last row" title="Centres the rows so you never end with a sliver against the far wall" />
            <Check checked={fl.showNumbers} onChange={(v) => updPlan((f) => void (f.showNumbers = v))} label="Number pieces" />
          </div>
          {layout && q && (
            <div className="space-y-1 rounded border border-zinc-200 bg-zinc-50 p-1.5 text-[12px]">
              <Row k="Floor area" v={formatArea(layout.areaSqIn, units)} />
              {mat.type !== 'sheet' ? (
                <>
                  <Row k="Pieces in layout" v={`${layout.fullCount} full + ${layout.cutCount} cut`} />
                  {layout.offcutsUsed > 0 && <Row k="Offcuts reused" v={String(layout.offcutsUsed)} />}
                  <Row k="Pieces needed" v={`${layout.newPieces} (+${mat.overagePct}% → ${q.orderPieces})`} />
                  <Row k="Boxes" v={`${q.boxes} × ${mat.piecesPerBox} pcs (${q.boxSqft.toFixed(1)} sq ft/box)`} strong />
                  {layout.firstRowWidth != null && (
                    <Row k="First / last row" v={`${formatSmall(layout.firstRowWidth, units)} / ${formatSmall(layout.lastRowWidth!, units)}`} />
                  )}
                </>
              ) : (
                <Row k="Roll to buy" v={`${formatLength(layout.sheetLength ?? 0, units)} of ${formatLength(mat.width, units)} wide`} strong />
              )}
              <Row k="Est. cost (this room)" v={formatMoney(q.cost, p.settings.currency)} />
              {layout.warnings.map((w, i) => (
                <p key={i} className="text-[11px] text-amber-700">
                  ⚠ {w}
                </p>
              ))}
              <button className="btn mt-1 w-full" onClick={() => set({ modal: { kind: 'cutlist', roomId: room.id } })}>
                <Ruler size={13} /> Row-by-row cut list
              </button>
            </div>
          )}
        </>
      )}
    </Section>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-zinc-600">{k}</span>
      <span className={cx('text-right font-mono', strong && 'font-semibold')}>{v}</span>
    </div>
  );
}

function TrimSection({ room, locked }: { room: Room; locked: boolean }) {
  const p = usePlan((s) => s.project)!;
  const mutate = usePlan((s) => s.mutate);
  const units = p.settings.units;
  const roomTrims = p.trims.filter((t) => t.kind !== 'casing');
  const updTrim = (i: number, fn: (t: Draft<RoomTrim>) => void) =>
    mutate((d) => {
      const r = d.rooms.find((x) => x.id === room.id);
      if (r?.trims[i]) fn(r.trims[i]);
    });
  const unused = roomTrims.filter((t) => !room.trims.some((rt) => rt.trimId === t.id));
  return (
    <Section title="Trim & molding" right={<span className="text-[11px] font-normal text-zinc-500">{room.trims.length || ''}</span>} defaultOpen={room.trims.length > 0}>
      {room.trims.map((rt, i) => {
        const t = p.trims.find((x) => x.id === rt.trimId);
        if (!t) return null;
        const res = roomTrimSegments(room, rt, p.openings);
        return (
          <div key={i} className="space-y-1 rounded border border-zinc-200 p-1.5">
            <div className="flex items-center gap-1">
              <span className="flex-1 truncate text-[13px] font-medium">{t.name}</span>
              <span className="font-mono text-[11px] text-zinc-600">{formatLength(res.totalLength, units)}</span>
              <button
                className="btn btn-ghost h-6 px-1 text-zinc-500"
                disabled={locked}
                title="Remove"
                onClick={() =>
                  mutate((d) => {
                    d.rooms.find((x) => x.id === room.id)!.trims.splice(i, 1);
                  })
                }
              >
                <Trash2 size={12} />
              </button>
            </div>
            <div>
              <span className="lbl block pb-0.5">Walls (click to skip)</span>
              <div className="flex flex-wrap gap-1">
                {room.points.map((_, e) => {
                  const off = rt.excludeEdges.includes(e);
                  return (
                    <button
                      key={e}
                      disabled={locked}
                      className={cx('h-6 min-w-6 rounded border px-1 font-mono text-[11px]', off ? 'border-zinc-300 bg-white text-zinc-400 line-through' : 'border-blue-400 bg-blue-50 text-blue-800')}
                      onClick={() =>
                        updTrim(i, (x) => {
                          x.excludeEdges = off ? x.excludeEdges.filter((q) => q !== e) : [...x.excludeEdges, e];
                        })
                      }
                    >
                      {e + 1}
                    </button>
                  );
                })}
              </div>
            </div>
            <Check
              checked={rt.skipDoors}
              disabled={locked}
              onChange={(v) => updTrim(i, (x) => void (x.skipDoors = v))}
              label="Skip door openings"
              title="Baseboard stops at doors. Crown molding usually runs over them."
            />
            <p className="text-[11px] text-zinc-500">
              {res.segments.length} pieces · {res.insideCorners} inside / {res.outsideCorners} outside corners
              {t.kind === 'crown' ? ' (cope inside corners)' : ''}
            </p>
          </div>
        );
      })}
      {roomTrims.length === 0 ? (
        <Empty>Add baseboard, crown or other trim in the Materials tab.</Empty>
      ) : (
        unused.length > 0 && (
          <Select
            value=""
            disabled={locked}
            options={[{ value: '', label: '+ Add trim to this room…' }, ...unused.map((t) => ({ value: t.id, label: t.name }))]}
            onChange={(id) =>
              id &&
              mutate((d) => {
                const t = d.trims.find((x) => x.id === id)!;
                d.rooms
                  .find((x) => x.id === room.id)!
                  .trims.push({ trimId: id, excludeEdges: [], skipDoors: t.kind !== 'crown' && t.kind !== 'chair-rail' ? true : false });
              })
            }
          />
        )
      )}
    </Section>
  );
}

function PaintSection({ room, locked }: { room: Room; locked: boolean }) {
  const p = usePlan((s) => s.project)!;
  const mutate = usePlan((s) => s.mutate);
  const paint = room.paint;
  const areas = roomPaintAreas(room, p.openings, p.settings.ceilingHeight);
  const upd = (fn: (x: NonNullable<Draft<Room>['paint']>) => void) =>
    mutate((d) => {
      const r = d.rooms.find((x) => x.id === room.id);
      if (r?.paint) fn(r.paint);
    });
  const opts = p.paints.map((x) => ({ value: x.id, label: x.name }));
  return (
    <Section title="Paint" defaultOpen={!!paint}>
      <Check
        checked={!!paint}
        disabled={locked || !p.paints.length}
        label="Paint this room"
        onChange={(v) =>
          mutate((d) => {
            const r = d.rooms.find((x) => x.id === room.id)!;
            r.paint = v ? { paintId: d.paints[0].id, walls: true, ceiling: false, coats: 2 } : null;
          })
        }
      />
      {!p.paints.length && <Empty>Add a paint in the Materials tab first.</Empty>}
      {paint && (
        <>
          <div className="flex gap-2">
            <Check checked={paint.walls} disabled={locked} onChange={(v) => upd((x) => void (x.walls = v))} label={`Walls (${areas.wallSqft.toFixed(0)} sq ft)`} />
            <Check checked={paint.ceiling} disabled={locked} onChange={(v) => upd((x) => void (x.ceiling = v))} label={`Ceiling (${areas.ceilingSqft.toFixed(0)} sq ft)`} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Wall paint" className="col-span-2">
              <Select value={paint.paintId} disabled={locked} options={opts} onChange={(v) => upd((x) => void (x.paintId = v))} />
            </Field>
            <Field label="Coats">
              <NumberInput value={paint.coats} min={1} max={5} disabled={locked} onChange={(v) => upd((x) => void (x.coats = Math.round(v)))} />
            </Field>
          </div>
          {paint.ceiling && (
            <Field label="Ceiling paint">
              <Select value={paint.ceilingPaintId ?? paint.paintId} disabled={locked} options={opts} onChange={(v) => upd((x) => void (x.ceilingPaintId = v))} />
            </Field>
          )}
          <p className="text-[11px] text-zinc-500">Wall area excludes doors and windows. Gallons are totalled for the whole job in the shopping list.</p>
        </>
      )}
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Furniture / fixtures                                                */
/* ------------------------------------------------------------------ */

function ItemProps({ it }: { it: Item }) {
  const p = usePlan((s) => s.project)!;
  const mutate = usePlan((s) => s.mutate);
  const units = p.settings.units;
  const sel: Sel = { kind: 'item', id: it.id };
  const locked = isLocked(p, sel);
  const upd = (fn: (x: Draft<Item>) => void) =>
    mutate((d) => {
      const x = d.items.find((q) => q.id === it.id);
      if (x) fn(x);
    });
  const cat = FURNITURE_BY_KEY[it.type];
  return (
    <div>
      <LockBanner s={sel} />
      <ActionsRow
        s={sel}
        extra={
          <>
            <button className="btn" disabled={locked} onClick={() => rotateSelection(-90)} title="Rotate -90° ([)">
              <RotateCcw size={13} />
            </button>
            <button className="btn" disabled={locked} onClick={() => rotateSelection(90)} title="Rotate 90° (])">
              <RotateCw size={13} />
            </button>
            <button className={cx('btn', it.mirror && 'btn-on')} disabled={locked} onClick={() => upd((x) => void (x.mirror = !x.mirror))} title="Mirror">
              <FlipHorizontal size={13} />
            </button>
          </>
        }
      />
      <Section title={cat ? `${cat.category} · ${cat.name}` : 'Item'}>
        <div className="flex gap-2">
          <Field label="Name" className="flex-1">
            <TextInput value={it.name} disabled={locked} onChange={(v) => upd((x) => void (x.name = v))} />
          </Field>
          <Field label="Color">
            <ColorInput value={it.color || '#ffffff'} disabled={locked} onChange={(v) => upd((x) => void (x.color = v))} />
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <Field label="Width">
            <LengthInput value={it.w} units={units} min={0.5} disabled={locked} onChange={(v) => upd((x) => void (x.w = v))} />
          </Field>
          <Field label="Depth">
            <LengthInput value={it.d} units={units} min={0.5} disabled={locked} onChange={(v) => upd((x) => void (x.d = v))} />
          </Field>
          <Field label="Height">
            <LengthInput value={it.h} units={units} min={0} disabled={locked} onChange={(v) => upd((x) => void (x.h = v))} />
          </Field>
        </div>
        {cat && (Math.abs(cat.w - it.w) > 0.01 || Math.abs(cat.d - it.d) > 0.01) && (
          <button
            className="text-[11px] text-blue-700 hover:underline"
            disabled={locked}
            onClick={() =>
              upd((x) => {
                x.w = cat.w;
                x.d = cat.d;
                x.h = cat.h;
              })
            }
          >
            Reset to standard size ({formatLength(cat.w, units)} × {formatLength(cat.d, units)})
          </button>
        )}
        <div className="grid grid-cols-3 gap-1.5">
          <Field label="X">
            <LengthInput value={it.x} units={units} disabled={locked} onChange={(v) => upd((x) => void (x.x = v))} />
          </Field>
          <Field label="Y">
            <LengthInput value={it.y} units={units} disabled={locked} onChange={(v) => upd((x) => void (x.y = v))} />
          </Field>
          <Field label="Rotation">
            <NumberInput value={it.rotation} step={15} suffix="°" disabled={locked} onChange={(v) => upd((x) => void (x.rotation = ((v % 360) + 360) % 360))} />
          </Field>
        </div>
        <p className="text-[11px] text-zinc-500">Drag the square handles to stretch it, the round one to rotate. Hold Alt for fine moves.</p>
        <div className="flex gap-1">
          <button className="btn h-6 flex-1 text-[12px]" disabled={locked} onClick={() => reorderItem(it.id, 'front')}>
            Bring to front
          </button>
          <button className="btn h-6 flex-1 text-[12px]" disabled={locked} onClick={() => reorderItem(it.id, 'back')}>
            Send to back
          </button>
        </div>
      </Section>
      <Section title="Note" defaultOpen>
        <TextArea value={it.notes || ''} placeholder="e.g. keep 36&quot; walkway, measure before buying" disabled={locked} onChange={(v) => upd((x) => void (x.notes = v))} />
        <Check checked={!!it.showNote} onChange={(v) => upd((x) => void (x.showNote = v))} label="Show this note on the plan" />
      </Section>
      <Section title="Buy" defaultOpen={!!(it.buy || it.links?.length)}>
        <div className="flex items-end gap-2">
          <Field label="Price" className="w-28">
            <NumberInput value={it.price ?? 0} min={0} step={1} disabled={locked} onChange={(v) => upd((x) => void (x.price = v))} />
          </Field>
          <div className="pb-1">
            <Check checked={!!it.buy} onChange={(v) => upd((x) => void (x.buy = v))} label="Add to shopping list" />
          </div>
        </div>
        <LinkList links={it.links || []} searchQuery={it.name} onChange={(l) => upd((x) => void (x.links = l))} />
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Doors and windows                                                   */
/* ------------------------------------------------------------------ */

const OPENING_TYPES: { value: OpeningType; label: string }[] = [
  { value: 'door', label: 'Door (swing)' },
  { value: 'double-door', label: 'Double door' },
  { value: 'slider', label: 'Sliding door' },
  { value: 'pocket', label: 'Pocket door' },
  { value: 'opening', label: 'Open doorway' },
  { value: 'window', label: 'Window' },
];

function OpeningProps({ o }: { o: Opening }) {
  const p = usePlan((s) => s.project)!;
  const mutate = usePlan((s) => s.mutate);
  const units = p.settings.units;
  const sel: Sel = { kind: 'opening', id: o.id };
  const locked = isLocked(p, sel);
  const g = hostGeom(p, o.host);
  const L = g?.length ?? 0;
  const upd = (fn: (x: Draft<Opening>) => void) =>
    mutate((d) => {
      const x = d.openings.find((q) => q.id === o.id);
      if (x) fn(x);
    });
  const host = o.host.kind === 'room' ? p.rooms.find((r) => r.id === o.host.id) : null;
  const fromStart = o.t - o.width / 2;
  const fromEnd = L - (o.t + o.width / 2);
  const casings = p.trims.filter((t) => t.kind === 'casing');
  const swing = o.type === 'door' || o.type === 'double-door';
  return (
    <div>
      <LockBanner s={sel} />
      <ActionsRow s={sel} />
      <Section title={host ? `${host.name} · wall ${o.host.edge + 1}` : 'Opening'}>
        <Field label="Type">
          <Select value={o.type} disabled={locked} options={OPENING_TYPES} onChange={(v) => upd((x) => void (x.type = v))} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Width">
            <LengthInput
              value={o.width}
              units={units}
              min={6}
              max={L}
              disabled={locked}
              onChange={(v) =>
                upd((x) => {
                  x.width = v;
                  x.t = Math.max(v / 2, Math.min(L - v / 2, x.t));
                })
              }
            />
          </Field>
          <Field label="Height">
            <LengthInput value={o.height} units={units} min={6} disabled={locked} onChange={(v) => upd((x) => void (x.height = v))} />
          </Field>
          <Field label="From wall start" hint="Corner to edge of opening">
            <LengthInput value={fromStart} units={units} min={0} max={L - o.width} disabled={locked} onChange={(v) => upd((x) => void (x.t = v + x.width / 2))} />
          </Field>
          <Field label="From wall end">
            <LengthInput value={fromEnd} units={units} min={0} max={L - o.width} disabled={locked} onChange={(v) => upd((x) => void (x.t = L - v - x.width / 2))} />
          </Field>
          {o.type === 'window' && (
            <Field label="Sill height">
              <LengthInput value={o.sill ?? 30} units={units} min={0} disabled={locked} onChange={(v) => upd((x) => void (x.sill = v))} />
            </Field>
          )}
        </div>
        <button className="text-[11px] text-blue-700 hover:underline" disabled={locked} onClick={() => upd((x) => void (x.t = L / 2))}>
          Centre on wall
        </button>
        {(swing || o.type === 'slider' || o.type === 'pocket') && (
          <div className="flex gap-1">
            <button className="btn flex-1" disabled={locked} onClick={() => upd((x) => void (x.flipSide = !x.flipSide))}>
              Flip side
            </button>
            {swing && (
              <button className="btn flex-1" disabled={locked} onClick={() => upd((x) => void (x.flipHinge = !x.flipHinge))}>
                Flip hinge
              </button>
            )}
          </div>
        )}
      </Section>
      <Section title="Casing (trim around it)" defaultOpen={!!o.casingId}>
        {casings.length === 0 ? (
          <Empty>Add a casing trim in the Materials tab to count casing.</Empty>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            <Field label="Casing" className="col-span-2">
              <Select
                value={o.casingId ?? ''}
                disabled={locked}
                options={[{ value: '', label: 'None' }, ...casings.map((c) => ({ value: c.id, label: c.name }))]}
                onChange={(v) => upd((x) => void (x.casingId = v || undefined))}
              />
            </Field>
            <Field label="Sides">
              <Select
                value={String(o.casingSides ?? 2) as '0' | '1' | '2'}
                disabled={locked || !o.casingId}
                options={[
                  { value: '1', label: '1' },
                  { value: '2', label: '2' },
                ]}
                onChange={(v) => upd((x) => void (x.casingSides = Number(v) as 1 | 2))}
              />
            </Field>
          </div>
        )}
      </Section>
      <Section title="Notes & links" defaultOpen={!!o.notes}>
        <TextArea value={o.notes || ''} disabled={locked} onChange={(v) => upd((x) => void (x.notes = v))} placeholder="Rough opening, hardware, swing…" />
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Free walls, notes, dimensions                                       */
/* ------------------------------------------------------------------ */

function WallProps({ w }: { w: Wall }) {
  const p = usePlan((s) => s.project)!;
  const mutate = usePlan((s) => s.mutate);
  const units = p.settings.units;
  const sel: Sel = { kind: 'wall', id: w.id };
  const locked = isLocked(p, sel);
  const upd = (fn: (x: Draft<Wall>) => void) =>
    mutate((d) => {
      const x = d.walls.find((q) => q.id === w.id);
      if (x) fn(x);
    });
  return (
    <div>
      <LockBanner s={sel} />
      <ActionsRow s={sel} />
      <Section title="Wall">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Length">
            <LengthInput
              value={dist(w.a, w.b)}
              units={units}
              min={1}
              disabled={locked}
              onChange={(v) => upd((x) => void (x.b = add(x.a, mul(norm(sub(x.b, x.a)), v))))}
            />
          </Field>
          <Field label="Thickness">
            <LengthInput scale="small" value={w.thickness} units={units} min={0.5} disabled={locked} onChange={(v) => upd((x) => void (x.thickness = v))} />
          </Field>
        </div>
        <p className="text-[11px] text-zinc-500">Free walls are for partitions, half walls and things outside rooms. Doors and windows can be placed on them.</p>
        <TextArea value={w.notes || ''} disabled={locked} onChange={(v) => upd((x) => void (x.notes = v))} placeholder="Notes" />
      </Section>
    </div>
  );
}

function NoteProps({ n }: { n: Note }) {
  const p = usePlan((s) => s.project)!;
  const mutate = usePlan((s) => s.mutate);
  const sel: Sel = { kind: 'note', id: n.id };
  const locked = isLocked(p, sel);
  const upd = (fn: (x: Draft<Note>) => void) =>
    mutate((d) => {
      const x = d.notes.find((q) => q.id === n.id);
      if (x) fn(x);
    });
  return (
    <div>
      <LockBanner s={sel} />
      <ActionsRow s={sel} />
      <Section title="Note">
        <NoteText key={n.id} value={n.text} disabled={locked} onChange={(v) => upd((x) => void (x.text = v))} />
        <div className="flex items-center gap-2">
          <span className="lbl">Color</span>
          {['#f59e0b', '#ef4444', '#3b82f6', '#10b981', '#8b5cf6'].map((c) => (
            <button
              key={c}
              disabled={locked}
              className={cx('h-5 w-5 rounded-full border-2', (n.color || '#f59e0b') === c ? 'border-zinc-800' : 'border-white')}
              style={{ background: c }}
              onClick={() => upd((x) => void (x.color = c))}
            />
          ))}
        </div>
      </Section>
    </div>
  );
}

function NoteText({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled: boolean }) {
  return (
    <textarea
      className="inp h-auto py-1 leading-snug"
      rows={4}
      autoFocus={!value}
      defaultValue={value}
      disabled={disabled}
      placeholder="Type a note…"
      onBlur={(e) => e.target.value !== value && onChange(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') (e.target as HTMLTextAreaElement).blur();
      }}
    />
  );
}

function DimProps({ dm }: { dm: Dimension }) {
  const p = usePlan((s) => s.project)!;
  const mutate = usePlan((s) => s.mutate);
  const units = p.settings.units;
  const sel: Sel = { kind: 'dim', id: dm.id };
  const locked = isLocked(p, sel);
  const upd = (fn: (x: Draft<Dimension>) => void) =>
    mutate((d) => {
      const x = d.dimensions.find((q) => q.id === dm.id);
      if (x) fn(x);
    });
  return (
    <div>
      <LockBanner s={sel} />
      <ActionsRow s={sel} />
      <Section title="Dimension">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Length">
            <LengthInput value={dist(dm.a, dm.b)} units={units} min={0.1} disabled={locked} onChange={(v) => upd((x) => void (x.b = add(x.a, mul(norm(sub(x.b, x.a)), v))))} />
          </Field>
          <Field label="Offset">
            <LengthInput value={dm.offset} units={units} disabled={locked} onChange={(v) => upd((x) => void (x.offset = v))} />
          </Field>
        </div>
      </Section>
    </div>
  );
}

function MultiProps({ sel }: { sel: Sel[] }) {
  const p = usePlan((s) => s.project)!;
  const counts = sel.reduce<Record<string, number>>((m, s) => ((m[s.kind] = (m[s.kind] || 0) + 1), m), {});
  const names: Record<string, string> = { room: 'rooms', wall: 'walls', item: 'items', note: 'notes', dim: 'dimensions', opening: 'openings' };
  const anyLocked = sel.some((s) => isLocked(p, s));
  return (
    <div>
      <div className="flex flex-wrap gap-1 border-b border-zinc-200 p-2">
        <button className="btn" onClick={() => toggleLockSelection()}>
          <Lock size={13} /> Lock / unlock all
        </button>
        <button className="btn" onClick={() => duplicateSelection()}>
          <Copy size={13} /> Duplicate
        </button>
        <button className="btn" onClick={() => rotateSelection(90)}>
          <RotateCw size={13} />
        </button>
        <button className="btn btn-danger ml-auto" onClick={() => deleteSelection()} title="Locked elements are skipped">
          <Trash2 size={13} />
        </button>
      </div>
      <div className="p-2 text-[13px]">
        <p className="font-medium">{sel.length} selected</p>
        <ul className="pt-1 text-[12px] text-zinc-600">
          {Object.entries(counts).map(([k, n]) => (
            <li key={k}>
              {n} {names[k]}
            </li>
          ))}
        </ul>
        {anyLocked && <p className="pt-2 text-[12px] text-amber-700">Some are locked; they stay put when you move or delete the rest.</p>}
        <p className="pt-2 text-[11px] text-zinc-500">Drag any of them to move together. Arrow keys nudge 1&quot; (Shift: 1&apos;).</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Project settings (nothing selected)                                 */
/* ------------------------------------------------------------------ */

function ProjectProps() {
  const p = usePlan((s) => s.project)!;
  const mutate = usePlan((s) => s.mutate);
  const units = p.settings.units;
  const totalArea = p.rooms.filter((r) => !r.hidden).reduce((s, r) => s + polygonArea(r.points), 0);
  return (
    <div>
      <Section title="Project">
        <Field label="Name">
          <TextInput value={p.name} onChange={(v) => mutate((d) => void (d.name = v || 'Untitled'))} />
        </Field>
        <Field label="Description">
          <TextArea value={p.description || ''} rows={2} onChange={(v) => mutate((d) => void (d.description = v))} />
        </Field>
        <div className="grid grid-cols-2 gap-2 text-[12px]">
          <div>
            <span className="lbl block">Rooms</span>
            {p.rooms.length}
          </div>
          <div>
            <span className="lbl block">Total floor area</span>
            <span className="font-mono">{totalArea ? `${sqft(totalArea).toFixed(0)} sq ft` : '—'}</span>
          </div>
        </div>
      </Section>
      <Section title="Drawing settings">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Units">
            <Select
              value={units}
              options={[
                { value: 'imperial', label: 'Feet / inches' },
                { value: 'metric', label: 'Metric (m/cm/mm)' },
              ]}
              onChange={(v) => mutate((d) => void (d.settings.units = v))}
            />
          </Field>
          <Field label="Snap grid">
            <LengthInput value={p.settings.gridSize} scale="small" units={units} min={0.0625} onChange={(v) => mutate((d) => void (d.settings.gridSize = v))} />
          </Field>
          <Field label="Wall thickness" hint="Drawn outside the room lines">
            <LengthInput value={p.settings.wallThickness} scale="small" units={units} min={0} onChange={(v) => mutate((d) => void (d.settings.wallThickness = v))} />
          </Field>
          <Field label="Ceiling height">
            <LengthInput value={p.settings.ceilingHeight} units={units} min={12} onChange={(v) => mutate((d) => void (d.settings.ceilingHeight = v))} />
          </Field>
          <Field label="Style">
            <Select
              value={p.settings.theme}
              options={[
                { value: 'paper', label: 'Paper (white)' },
                { value: 'blueprint', label: 'Blueprint (blue)' },
              ]}
              onChange={(v) => mutate((d) => void (d.settings.theme = v))}
            />
          </Field>
        </div>
        <Check checked={p.settings.snap} onChange={(v) => mutate((d) => void (d.settings.snap = v))} label="Snap to grid" />
      </Section>
      <Section title="Money">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Currency symbol">
            <TextInput value={p.settings.currency} onChange={(v) => mutate((d) => void (d.settings.currency = v.slice(0, 4) || '$'))} />
          </Field>
          <Field label="Sales tax">
            <NumberInput value={p.settings.taxPct} min={0} max={50} step={0.25} suffix="%" onChange={(v) => mutate((d) => void (d.settings.taxPct = v))} />
          </Field>
        </div>
      </Section>
      <Section title="Quick start" defaultOpen={p.rooms.length === 0}>
        <ol className="list-decimal space-y-1 pl-4 text-[12px] text-zinc-700">
          <li>
            Press <span className="kbd">R</span> and drag to draw a room, or click once to type its size.
          </li>
          <li>Select the room and type exact wall lengths on the right.</li>
          <li>
            Add doors <span className="kbd">D</span> and windows <span className="kbd">N</span> by clicking a wall.
          </li>
          <li>Pick a flooring material for the room to see the layout and box count.</li>
          <li>
            Add furniture <span className="kbd">F</span>, stretch it with the handles, lock it with <span className="kbd">L</span>.
          </li>
          <li>Lock walls (top bar) so you cannot move them by accident.</li>
        </ol>
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function Inspector() {
  const p = usePlan((s) => s.project)!;
  const sel = usePlan((s) => s.sel);
  if (sel.length > 1) return <MultiProps sel={sel} />;
  if (sel.length === 1) {
    const s = sel[0];
    const el = findEl(p, s);
    if (el) {
      switch (s.kind) {
        case 'room':
          return <RoomProps key={el.id} room={el as Room} />;
        case 'item':
          return <ItemProps key={el.id} it={el as Item} />;
        case 'opening':
          return <OpeningProps key={el.id} o={el as Opening} />;
        case 'wall':
          return <WallProps key={el.id} w={el as Wall} />;
        case 'note':
          return <NoteProps key={el.id} n={el as Note} />;
        case 'dim':
          return <DimProps key={el.id} dm={el as Dimension} />;
      }
    }
  }
  return <ProjectProps />;
}
