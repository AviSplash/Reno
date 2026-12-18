'use client';

import { useEffect, useState } from 'react';
import type { Draft } from 'immer';
import { BookmarkPlus, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import type { Accessory, ExtraItem, FloorPlanProject, FlooringMaterial, Library, PaintMaterial, TrimMaterial } from '@/lib/model';
import { flooringCatalog, paintCatalog, trimCatalog } from '@/lib/catalog';
import { formatLength, formatMoney, formatSmall } from '@/lib/units';
import { uid } from '@/lib/id';
import { loadLibrary, saveLibrary } from '@/lib/client/storage';
import { ColorInput, Empty, Field, LengthInput, NumberInput, Select, Tabs, TextArea, TextInput, cx } from '@/components/ui';
import { LinkList } from '@/components/links';
import { usePlan } from './store';

type MTab = 'flooring' | 'trim' | 'paint' | 'other';

/* ---------------- personal library (shared by all projects) ---------------- */

let libCache: Library | null = null;
const libListeners = new Set<(l: Library) => void>();

function useLibrary(): [Library | null, (fn: (l: Library) => void) => Promise<void>, string] {
  const [lib, setLib] = useState<Library | null>(libCache);
  const [err, setErr] = useState('');
  useEffect(() => {
    libListeners.add(setLib);
    if (!libCache)
      loadLibrary()
        .then((l) => {
          libCache = l;
          libListeners.forEach((f) => f(l));
        })
        .catch((e) => setErr(String(e.message || e)));
    return () => void libListeners.delete(setLib);
  }, []);
  const update = async (fn: (l: Library) => void) => {
    const base: Library = JSON.parse(JSON.stringify(libCache ?? (await loadLibrary())));
    fn(base);
    libCache = base;
    libListeners.forEach((f) => f(base));
    try {
      await saveLibrary(base);
    } catch (e) {
      setErr(String((e as Error).message || e));
    }
  };
  return [lib, update, err];
}

function upsertByName<T extends { id: string; name: string }>(list: T[], item: T) {
  const copy = { ...JSON.parse(JSON.stringify(item)), id: uid() } as T;
  const i = list.findIndex((x) => x.name === item.name);
  if (i >= 0) list[i] = copy;
  else list.push(copy);
}

const fresh = <T extends { id: string }>(x: T): T => ({ ...JSON.parse(JSON.stringify(x)), id: uid() });

/* ---------------- panel ---------------- */

export function MaterialsPanel() {
  const [tab, setTab] = useState<MTab>('flooring');
  return (
    <div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'flooring', label: 'Flooring' },
          { value: 'trim', label: 'Trim' },
          { value: 'paint', label: 'Paint' },
          { value: 'other', label: 'Other items' },
        ]}
      />
      {tab === 'flooring' && <FlooringList />}
      {tab === 'trim' && <TrimList />}
      {tab === 'paint' && <PaintList />}
      {tab === 'other' && <ExtrasList />}
    </div>
  );
}

function AddBar<T extends { id: string; name: string }>({
  catalog,
  library,
  onAdd,
  custom,
  label,
}: {
  catalog: T[];
  library: T[];
  onAdd: (x: T) => void;
  custom: () => T;
  label: string;
}) {
  const opts = [
    { value: '', label: `+ Add ${label}…` },
    { value: 'custom', label: 'Custom (blank)' },
    ...catalog.map((c, i) => ({ value: `c${i}`, label: `Catalog: ${c.name}` })),
    ...library.map((c, i) => ({ value: `l${i}`, label: `My library: ${c.name}` })),
  ];
  return (
    <div className="border-b border-zinc-200 p-2">
      <Select
        value=""
        options={opts}
        onChange={(v) => {
          if (!v) return;
          if (v === 'custom') onAdd(custom());
          else if (v[0] === 'c') onAdd(fresh(catalog[Number(v.slice(1))]));
          else onAdd(fresh(library[Number(v.slice(1))]));
        }}
      />
    </div>
  );
}

function Card({
  color,
  title,
  subtitle,
  used,
  children,
  onDelete,
  onSave,
  defaultOpen,
}: {
  color?: string;
  title: string;
  subtitle: string;
  used: number;
  children: React.ReactNode;
  onDelete: () => void;
  onSave?: () => void;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(!!defaultOpen);
  const [saved, setSaved] = useState(false);
  return (
    <div className="border-b border-zinc-200">
      <div className="flex cursor-pointer items-center gap-1.5 px-2 py-1.5 hover:bg-zinc-50" onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={13} className="text-zinc-400" /> : <ChevronRight size={13} className="text-zinc-400" />}
        {color && <span className="h-3.5 w-3.5 shrink-0 rounded-sm border border-zinc-300" style={{ background: color }} />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium">{title}</span>
          <span className="block truncate text-[11px] text-zinc-500">{subtitle}</span>
        </span>
        {used > 0 && <span className="rounded bg-blue-50 px-1 text-[10px] text-blue-700">used ×{used}</span>}
      </div>
      {open && (
        <div className="space-y-2 px-2 pb-2">
          {children}
          <div className="flex gap-1 pt-1">
            {onSave && (
              <button
                className="btn"
                onClick={() => {
                  onSave();
                  setSaved(true);
                  setTimeout(() => setSaved(false), 1500);
                }}
                title="Keep a copy in My Library so you can use it in other projects"
              >
                <BookmarkPlus size={13} /> {saved ? 'Saved' : 'Save to my library'}
              </button>
            )}
            <button
              className="btn btn-danger ml-auto"
              onClick={() => {
                if (used && !confirm(`"${title}" is used ${used} time(s) in this plan. Remove it anyway?`)) return;
                onDelete();
              }}
            >
              <Trash2 size={13} /> Remove
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- flooring ---------------- */

function FlooringList() {
  const p = usePlan((s) => s.project)!;
  const mutate = usePlan((s) => s.mutate);
  const [lib, updateLib] = useLibrary();
  const [openId, setOpenId] = useState<string | null>(null);
  const units = p.settings.units;
  const upd = (id: string, fn: (m: Draft<FlooringMaterial>) => void) =>
    mutate((d) => {
      const m = d.materials.find((x) => x.id === id);
      if (m) fn(m);
    });
  return (
    <div>
      <AddBar
        label="flooring"
        catalog={flooringCatalog()}
        library={lib?.materials ?? []}
        custom={() => ({ ...flooringCatalog()[0], id: uid(), name: 'Custom flooring', links: [], accessories: [] })}
        onAdd={(m) => {
          mutate((d) => void d.materials.push(m));
          setOpenId(m.id);
        }}
      />
      {!p.materials.length && <Empty>No flooring yet. Pick one above.</Empty>}
      {p.materials.map((m) => {
        const used = p.rooms.filter((r) => r.flooring?.materialId === m.id).length;
        const sheet = m.type === 'sheet';
        return (
          <Card
            key={m.id}
            color={m.color}
            title={m.name}
            subtitle={`${m.type} · ${formatSmall(m.width, units)} × ${sheet ? formatLength(m.length, units) : formatSmall(m.length, units)} · ${formatMoney(m.price, p.settings.currency)}/${m.priceUnit}`}
            used={used}
            defaultOpen={openId === m.id}
            onSave={() => updateLib((l) => upsertByName(l.materials, m))}
            onDelete={() =>
              mutate((d) => {
                d.materials = d.materials.filter((x) => x.id !== m.id);
                for (const r of d.rooms) if (r.flooring?.materialId === m.id) r.flooring = null;
              })
            }
          >
            <div className="flex gap-2">
              <Field label="Name" className="flex-1">
                <TextInput value={m.name} onChange={(v) => upd(m.id, (x) => void (x.name = v))} />
              </Field>
              <Field label="Color">
                <ColorInput value={m.color} onChange={(v) => upd(m.id, (x) => void (x.color = v))} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Kind">
                <Select
                  value={m.type}
                  options={[
                    { value: 'plank', label: 'Plank (LVP, laminate, wood)' },
                    { value: 'tile', label: 'Tile' },
                    { value: 'sheet', label: 'Sheet / roll (vinyl, carpet)' },
                  ]}
                  onChange={(v) =>
                    mutate((d) => {
                      const x = d.materials.find((q) => q.id === m.id)!;
                      x.type = v;
                      for (const r of d.rooms)
                        if (r.flooring?.materialId === m.id) {
                          if (v === 'sheet') r.flooring.pattern = 'stack';
                          else if (v === 'tile' && r.flooring.pattern === 'stagger') r.flooring.pattern = 'stack';
                        }
                    })
                  }
                />
              </Field>
              <Field label={sheet ? 'Roll width' : 'Width'}>
                <LengthInput scale="small" value={m.width} units={units} min={0.5} onChange={(v) => upd(m.id, (x) => void (x.width = v))} />
              </Field>
              <Field label={sheet ? 'Max roll length' : 'Length'}>
                <LengthInput scale={sheet ? 'large' : 'small'} value={m.length} units={units} min={0.5} onChange={(v) => upd(m.id, (x) => void (x.length = v))} />
              </Field>
              <Field label={m.type === 'tile' ? 'Grout joint' : 'Joint gap'}>
                <LengthInput scale="small" value={m.grout} units={units} min={0} onChange={(v) => upd(m.id, (x) => void (x.grout = v))} />
              </Field>
              {!sheet && (
                <Field label="Pieces per box">
                  <NumberInput value={m.piecesPerBox} min={1} step={1} onChange={(v) => upd(m.id, (x) => void (x.piecesPerBox = Math.max(1, Math.round(v))))} />
                </Field>
              )}
              <Field label="Thickness">
                <LengthInput scale="small" value={m.thickness ?? null} allowEmpty units={units} min={0} onChange={(v) => upd(m.id, (x) => void (x.thickness = v))} />
              </Field>
              <Field label="Price">
                <NumberInput value={m.price} min={0} step={0.5} onChange={(v) => upd(m.id, (x) => void (x.price = v))} />
              </Field>
              <Field label="Per">
                <Select
                  value={m.priceUnit}
                  options={[
                    { value: 'box', label: 'box' },
                    { value: 'sqft', label: 'sq ft' },
                    { value: 'piece', label: 'piece' },
                  ]}
                  onChange={(v) => upd(m.id, (x) => void (x.priceUnit = v))}
                />
              </Field>
              <Field label="Extra to order" hint="Waste / future repairs">
                <NumberInput value={m.overagePct} min={0} max={100} step={1} suffix="%" onChange={(v) => upd(m.id, (x) => void (x.overagePct = v))} />
              </Field>
              <Field label="Brand / SKU">
                <TextInput value={m.brand || ''} onChange={(v) => upd(m.id, (x) => void (x.brand = v))} placeholder="optional" />
              </Field>
            </div>
            <TextArea value={m.notes || ''} rows={2} placeholder="Notes (acclimation, underlayment, install method…)" onChange={(v) => upd(m.id, (x) => void (x.notes = v))} />
            <div>
              <span className="lbl block pb-1">Where to buy / how-to</span>
              <LinkList links={m.links} searchQuery={m.name} onChange={(l) => upd(m.id, (x) => void (x.links = l))} />
            </div>
            <Accessories m={m} onChange={(fn) => upd(m.id, fn)} currency={p.settings.currency} />
          </Card>
        );
      })}
    </div>
  );
}

function Accessories({ m, onChange, currency }: { m: FlooringMaterial; onChange: (fn: (x: Draft<FlooringMaterial>) => void) => void; currency: string }) {
  const upd = (i: number, fn: (a: Draft<Accessory>) => void) => onChange((x) => fn(x.accessories[i]));
  const basisHint: Record<Accessory['basis'], string> = {
    area: 'sq ft per unit',
    perimeter: 'linear ft per unit',
    doorway: 'units per doorway',
    fixed: 'units total',
  };
  return (
    <div>
      <span className="lbl block pb-1">Goes with it (underlayment, transitions, thinset…)</span>
      {m.accessories.map((a, i) => (
        <div key={a.id} className="mb-1 grid grid-cols-12 gap-1 rounded border border-zinc-200 p-1">
          <div className="col-span-12 flex gap-1">
            <TextInput value={a.name} onChange={(v) => upd(i, (x) => void (x.name = v))} />
            <button className="btn btn-ghost px-1 text-zinc-500" onClick={() => onChange((x) => void x.accessories.splice(i, 1))}>
              <Trash2 size={12} />
            </button>
          </div>
          <div className="col-span-4">
            <Select
              value={a.basis}
              options={[
                { value: 'area', label: 'By area' },
                { value: 'perimeter', label: 'By perimeter' },
                { value: 'doorway', label: 'Per doorway' },
                { value: 'fixed', label: 'Fixed qty' },
              ]}
              onChange={(v) => upd(i, (x) => void (x.basis = v))}
            />
          </div>
          <div className="col-span-3" title={basisHint[a.basis]}>
            <NumberInput value={a.perUnit} min={0} step={1} onChange={(v) => upd(i, (x) => void (x.perUnit = v))} />
          </div>
          <div className="col-span-2">
            <TextInput value={a.unitName} onChange={(v) => upd(i, (x) => void (x.unitName = v))} />
          </div>
          <div className="col-span-3" title={`${currency} per ${a.unitName}`}>
            <NumberInput value={a.price} min={0} step={0.5} onChange={(v) => upd(i, (x) => void (x.price = v))} />
          </div>
          <p className="col-span-12 text-[10px] text-zinc-500">
            {basisHint[a.basis]} · {currency}
            {a.price} each
          </p>
        </div>
      ))}
      <button
        className="btn h-6 text-[12px]"
        onClick={() =>
          onChange((x) =>
            void x.accessories.push({ id: uid(), name: 'Underlayment', basis: 'area', perUnit: 100, unitName: 'roll', price: 30, links: [] }),
          )
        }
      >
        <Plus size={12} /> Add accessory
      </button>
    </div>
  );
}

/* ---------------- trim ---------------- */

const TRIM_KINDS: { value: TrimMaterial['kind']; label: string }[] = [
  { value: 'baseboard', label: 'Baseboard' },
  { value: 'shoe', label: 'Shoe molding' },
  { value: 'quarter-round', label: 'Quarter round' },
  { value: 'crown', label: 'Crown molding' },
  { value: 'chair-rail', label: 'Chair rail' },
  { value: 'casing', label: 'Door / window casing' },
  { value: 'other', label: 'Other' },
];

function trimUse(p: FloorPlanProject, id: string) {
  return p.rooms.filter((r) => r.trims.some((t) => t.trimId === id)).length + p.openings.filter((o) => o.casingId === id).length;
}

function TrimList() {
  const p = usePlan((s) => s.project)!;
  const mutate = usePlan((s) => s.mutate);
  const [lib, updateLib] = useLibrary();
  const [openId, setOpenId] = useState<string | null>(null);
  const units = p.settings.units;
  const upd = (id: string, fn: (m: Draft<TrimMaterial>) => void) =>
    mutate((d) => {
      const m = d.trims.find((x) => x.id === id);
      if (m) fn(m);
    });
  return (
    <div>
      <AddBar
        label="trim / molding"
        catalog={trimCatalog()}
        library={lib?.trims ?? []}
        custom={() => ({ ...trimCatalog()[0], id: uid(), name: 'Custom trim', links: [] })}
        onAdd={(m) => {
          mutate((d) => void d.trims.push(m));
          setOpenId(m.id);
        }}
      />
      <p className="px-2 pt-1.5 text-[11px] text-zinc-500">Add trim to a room from the room&apos;s properties. Casing is chosen on each door or window.</p>
      {p.trims.map((t) => (
        <Card
          key={t.id}
          color={t.color}
          title={t.name}
          subtitle={`${TRIM_KINDS.find((k) => k.value === t.kind)?.label} · ${formatLength(t.stickLength, units)} sticks · ${formatMoney(t.price, p.settings.currency)}/stick`}
          used={trimUse(p, t.id)}
          defaultOpen={openId === t.id}
          onSave={() => updateLib((l) => upsertByName(l.trims, t))}
          onDelete={() =>
            mutate((d) => {
              d.trims = d.trims.filter((x) => x.id !== t.id);
              for (const r of d.rooms) r.trims = r.trims.filter((x) => x.trimId !== t.id);
              for (const o of d.openings) if (o.casingId === t.id) o.casingId = undefined;
            })
          }
        >
          <div className="flex gap-2">
            <Field label="Name" className="flex-1">
              <TextInput value={t.name} onChange={(v) => upd(t.id, (x) => void (x.name = v))} />
            </Field>
            <Field label="Color">
              <ColorInput value={t.color} onChange={(v) => upd(t.id, (x) => void (x.color = v))} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Kind">
              <Select value={t.kind} options={TRIM_KINDS} onChange={(v) => upd(t.id, (x) => void (x.kind = v))} />
            </Field>
            <Field label="Stick length">
              <LengthInput value={t.stickLength} units={units} min={12} onChange={(v) => upd(t.id, (x) => void (x.stickLength = v))} />
            </Field>
            <Field label={t.kind === 'casing' ? 'Casing width' : 'Profile height'}>
              <LengthInput scale="small" value={t.height} units={units} min={0.25} onChange={(v) => upd(t.id, (x) => void (x.height = v))} />
            </Field>
            <Field label="Price per stick">
              <NumberInput value={t.price} min={0} step={0.5} onChange={(v) => upd(t.id, (x) => void (x.price = v))} />
            </Field>
            <Field label="Extra to order">
              <NumberInput value={t.overagePct} min={0} max={100} suffix="%" onChange={(v) => upd(t.id, (x) => void (x.overagePct = v))} />
            </Field>
          </div>
          <TextArea value={t.notes || ''} rows={2} placeholder="Notes (nail size, caulk, paint…)" onChange={(v) => upd(t.id, (x) => void (x.notes = v))} />
          <LinkList links={t.links} searchQuery={t.name} onChange={(l) => upd(t.id, (x) => void (x.links = l))} />
        </Card>
      ))}
    </div>
  );
}

/* ---------------- paint ---------------- */

function PaintList() {
  const p = usePlan((s) => s.project)!;
  const mutate = usePlan((s) => s.mutate);
  const [lib, updateLib] = useLibrary();
  const [openId, setOpenId] = useState<string | null>(null);
  const upd = (id: string, fn: (m: Draft<PaintMaterial>) => void) =>
    mutate((d) => {
      const m = d.paints.find((x) => x.id === id);
      if (m) fn(m);
    });
  return (
    <div>
      <AddBar
        label="paint"
        catalog={paintCatalog()}
        library={lib?.paints ?? []}
        custom={() => ({ ...paintCatalog()[0], id: uid(), name: 'Custom paint', links: [] })}
        onAdd={(m) => {
          mutate((d) => void d.paints.push(m));
          setOpenId(m.id);
        }}
      />
      {p.paints.map((m) => (
        <Card
          key={m.id}
          color={m.color}
          title={m.name}
          subtitle={`${m.coverage} sq ft/gal · ${formatMoney(m.price, p.settings.currency)}/gal`}
          used={p.rooms.filter((r) => r.paint && (r.paint.paintId === m.id || r.paint.ceilingPaintId === m.id)).length}
          defaultOpen={openId === m.id}
          onSave={() => updateLib((l) => upsertByName(l.paints, m))}
          onDelete={() =>
            mutate((d) => {
              d.paints = d.paints.filter((x) => x.id !== m.id);
              for (const r of d.rooms) {
                if (r.paint?.paintId === m.id) r.paint = null;
                else if (r.paint?.ceilingPaintId === m.id) r.paint.ceilingPaintId = undefined;
              }
            })
          }
        >
          <div className="flex gap-2">
            <Field label="Name" className="flex-1">
              <TextInput value={m.name} onChange={(v) => upd(m.id, (x) => void (x.name = v))} />
            </Field>
            <Field label="Color">
              <ColorInput value={m.color} onChange={(v) => upd(m.id, (x) => void (x.color = v))} />
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Sheen">
              <TextInput value={m.sheen || ''} onChange={(v) => upd(m.id, (x) => void (x.sheen = v))} />
            </Field>
            <Field label="Coverage" hint="sq ft / gal">
              <NumberInput value={m.coverage} min={50} step={10} onChange={(v) => upd(m.id, (x) => void (x.coverage = v))} />
            </Field>
            <Field label="Price / gal">
              <NumberInput value={m.price} min={0} step={1} onChange={(v) => upd(m.id, (x) => void (x.price = v))} />
            </Field>
          </div>
          <LinkList links={m.links} searchQuery={`${m.name} paint`} onChange={(l) => upd(m.id, (x) => void (x.links = l))} />
        </Card>
      ))}
    </div>
  );
}

/* ---------------- other items ---------------- */

const EXTRA_PRESETS: Omit<ExtraItem, 'id' | 'links'>[] = [
  { name: 'Underlayment roll', qty: 1, unit: 'roll', price: 30, category: 'Flooring supplies' },
  { name: 'Thinset mortar 50 lb', qty: 1, unit: 'bag', price: 22, category: 'Tile supplies' },
  { name: 'Grout 10 lb', qty: 1, unit: 'bag', price: 18, category: 'Tile supplies' },
  { name: 'Tile spacers', qty: 1, unit: 'bag', price: 6, category: 'Tile supplies' },
  { name: 'Transition strip', qty: 1, unit: 'each', price: 25, category: 'Flooring supplies' },
  { name: 'Brad nails 18 ga', qty: 1, unit: 'box', price: 9, category: 'Trim supplies' },
  { name: 'Paintable caulk', qty: 2, unit: 'tube', price: 5, category: 'Trim supplies' },
  { name: 'Wood filler', qty: 1, unit: 'tub', price: 7, category: 'Trim supplies' },
  { name: "Painter's tape", qty: 2, unit: 'roll', price: 7, category: 'Paint supplies' },
  { name: 'Drop cloth', qty: 1, unit: 'each', price: 12, category: 'Paint supplies' },
  { name: 'Tool rental', qty: 1, unit: 'day', price: 60, category: 'Tools' },
];

function ExtrasList() {
  const p = usePlan((s) => s.project)!;
  const mutate = usePlan((s) => s.mutate);
  const upd = (id: string, fn: (m: Draft<ExtraItem>) => void) =>
    mutate((d) => {
      const m = d.extras.find((x) => x.id === id);
      if (m) fn(m);
    });
  return (
    <div>
      <div className="border-b border-zinc-200 p-2">
        <Select
          value=""
          options={[
            { value: '', label: '+ Add an item to the shopping list…' },
            { value: 'blank', label: 'Blank item' },
            ...EXTRA_PRESETS.map((x, i) => ({ value: String(i), label: `${x.category}: ${x.name}` })),
          ]}
          onChange={(v) => {
            if (!v) return;
            const base = v === 'blank' ? { name: 'New item', qty: 1, unit: 'each', price: 0, category: 'Other' } : EXTRA_PRESETS[Number(v)];
            mutate((d) => void d.extras.push({ ...base, id: uid(), links: [] }));
          }}
        />
        <p className="pt-1 text-[11px] text-zinc-500">For supplies, tools and anything not drawn on the plan.</p>
      </div>
      {p.extras.map((e) => (
        <div key={e.id} className="space-y-1 border-b border-zinc-200 p-2">
          <div className="flex gap-1">
            <TextInput value={e.name} onChange={(v) => upd(e.id, (x) => void (x.name = v))} />
            <button className="btn btn-ghost px-1 text-zinc-500" onClick={() => mutate((d) => void (d.extras = d.extras.filter((x) => x.id !== e.id)))}>
              <Trash2 size={12} />
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1">
            <Field label="Qty">
              <NumberInput value={e.qty} min={0} step={1} onChange={(v) => upd(e.id, (x) => void (x.qty = v))} />
            </Field>
            <Field label="Unit">
              <TextInput value={e.unit} onChange={(v) => upd(e.id, (x) => void (x.unit = v))} />
            </Field>
            <Field label="Price">
              <NumberInput value={e.price} min={0} step={0.5} onChange={(v) => upd(e.id, (x) => void (x.price = v))} />
            </Field>
            <Field label="Group">
              <TextInput value={e.category} onChange={(v) => upd(e.id, (x) => void (x.category = v))} />
            </Field>
          </div>
          <ExtraLinks e={e} onChange={(l) => upd(e.id, (x) => void (x.links = l))} />
        </div>
      ))}
    </div>
  );
}

function ExtraLinks({ e, onChange }: { e: ExtraItem; onChange: (l: ExtraItem['links']) => void }) {
  const [open, setOpen] = useState(e.links.length > 0);
  if (!open)
    return (
      <button className={cx('text-[11px] text-blue-700 hover:underline')} onClick={() => setOpen(true)}>
        + links / where to buy
      </button>
    );
  return <LinkList links={e.links} searchQuery={e.name} onChange={onChange} compact />;
}

