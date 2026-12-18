'use client';

import { Download, Printer } from 'lucide-react';
import type { Link } from '@/lib/model';
import { formatMoney } from '@/lib/units';
import { searchLinks } from '@/lib/links';
import { linesToCsv } from '@/lib/estimate';
import { downloadFile, safeFileName } from '@/lib/client/storage';
import { LinkIcon } from './links';
import { cx } from './ui';

export interface ShopLine {
  key: string;
  category: string;
  name: string;
  qty: number;
  unit: string;
  unitPrice: number;
  total: number;
  detail?: string;
  links: Link[];
}

/** Shopping list table shared by floor plans and woodworking projects. */
export function ShoppingList({
  title,
  lines,
  purchased,
  onToggle,
  currency,
  taxPct,
  note,
}: {
  note?: string;
  title: string;
  lines: ShopLine[];
  purchased: Record<string, boolean>;
  onToggle: (key: string, v: boolean) => void;
  currency: string;
  taxPct: number;
}) {
  const groups = new Map<string, ShopLine[]>();
  for (const l of lines) {
    if (!groups.has(l.category)) groups.set(l.category, []);
    groups.get(l.category)!.push(l);
  }
  const subtotal = lines.reduce((s, l) => s + l.total, 0);
  const tax = (subtotal * Math.max(0, taxPct || 0)) / 100;
  const remaining = lines.filter((l) => !purchased[l.key]).reduce((s, l) => s + l.total, 0);
  const csv = () =>
    downloadFile(
      `${safeFileName(title)}-shopping-list.csv`,
      linesToCsv(
        lines,
        purchased,
        lines.map((l) => l.key),
      ),
      'text/csv',
    );
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    const rows = [...groups.entries()]
      .map(
        ([cat, ls]) =>
          `<tr><th colspan="6" style="text-align:left;background:#f4f4f5;padding:4px">${esc(cat)}</th></tr>` +
          ls
            .map(
              (l) =>
                `<tr><td>☐</td><td>${esc(l.name)}<div style="color:#666;font-size:11px">${esc(l.detail ?? '')}</div></td><td style="text-align:right">${l.qty}</td><td>${esc(l.unit)}</td><td style="text-align:right">${formatMoney(l.unitPrice, currency)}</td><td style="text-align:right">${formatMoney(l.total, currency)}</td></tr>`,
            )
            .join(''),
      )
      .join('');
    w.document.write(`<!doctype html><title>${esc(title)} – shopping list</title>
<style>body{font:13px system-ui,sans-serif;margin:24px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:4px;vertical-align:top}</style>
<h2>${esc(title)} – shopping list</h2>
<table><thead><tr><th></th><th style="text-align:left">Item</th><th>Qty</th><th></th><th>Each</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
<p style="text-align:right">Subtotal ${formatMoney(subtotal, currency)}${tax ? ` · Tax ${formatMoney(tax, currency)}` : ''} · <b>Total ${formatMoney(subtotal + tax, currency)}</b></p>
<p style="color:#666;font-size:11px">Prices are your own estimates. Check the store before buying.</p>
<script>print()</script>`);
    w.document.close();
  };

  if (!lines.length)
    return <p className="p-4 text-[13px] text-zinc-500">Nothing to buy yet. Give rooms a floor, trim or paint, mark furniture &quot;Add to shopping list&quot;, or add other items in Materials.</p>;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px]">
          Total <b className="font-mono">{formatMoney(subtotal + tax, currency)}</b>
          {tax > 0 && <span className="text-zinc-500"> (incl. {formatMoney(tax, currency)} tax)</span>}
          {remaining < subtotal && <span className="text-zinc-500"> · still to buy {formatMoney(remaining * (1 + (taxPct || 0) / 100), currency)}</span>}
        </span>
        <span className="ml-auto flex gap-1">
          <button className="btn" onClick={csv}>
            <Download size={13} /> CSV
          </button>
          <button className="btn" onClick={print}>
            <Printer size={13} /> Print
          </button>
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th className="w-6" title="Purchased">✓</th>
              <th>Item</th>
              <th className="text-right">Qty</th>
              <th className="text-right">Each</th>
              <th className="text-right">Total</th>
              <th>Buy / learn</th>
            </tr>
          </thead>
          <tbody>
            {[...groups.entries()].map(([cat, ls]) => (
              <GroupRows key={cat} cat={cat} ls={ls} purchased={purchased} onToggle={onToggle} currency={currency} />
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-zinc-500">{note ?? 'Quantities include your overage settings. Prices are estimates you can edit in Materials; check the store before buying.'}</p>
    </div>
  );
}

function GroupRows({
  cat,
  ls,
  purchased,
  onToggle,
  currency,
}: {
  cat: string;
  ls: ShopLine[];
  purchased: Record<string, boolean>;
  onToggle: (key: string, v: boolean) => void;
  currency: string;
}) {
  return (
    <>
      <tr>
        <td colSpan={6} className="bg-zinc-100 font-semibold text-zinc-700">
          {cat}
          <span className="float-right font-mono font-normal">{formatMoney(ls.reduce((s, l) => s + l.total, 0), currency)}</span>
        </td>
      </tr>
      {ls.map((l) => {
        const done = !!purchased[l.key];
        const quick = searchLinks(l.name).filter((s) => s.label === 'Home Depot' || s.label === "Lowe's" || s.label === 'Amazon');
        return (
          <tr key={l.key} className={cx(done && 'text-zinc-400')}>
            <td>
              <input type="checkbox" className="accent-blue-600" checked={done} onChange={(e) => onToggle(l.key, e.target.checked)} />
            </td>
            <td>
              <span className={cx('font-medium', done && 'line-through')}>{l.name}</span>
              {l.detail && <div className="text-[11px] text-zinc-500">{l.detail}</div>}
            </td>
            <td className="text-right font-mono whitespace-nowrap">
              {Number.isInteger(l.qty) ? l.qty : l.qty.toFixed(2)} {l.unit}
            </td>
            <td className="text-right font-mono whitespace-nowrap">{formatMoney(l.unitPrice, currency)}</td>
            <td className="text-right font-mono whitespace-nowrap">{formatMoney(l.total, currency)}</td>
            <td>
              <div className="flex flex-wrap items-center gap-1">
                {l.links.slice(0, 4).map((k) => (
                  <a key={k.id} href={k.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-0.5 rounded border border-zinc-200 px-1 text-[11px] hover:bg-zinc-50" title={k.url}>
                    <LinkIcon link={k} size={11} /> <span className="max-w-24 truncate">{k.label}</span>
                  </a>
                ))}
                {l.links.length === 0 &&
                  quick.map((q) => (
                    <a key={q.label} href={q.url} target="_blank" rel="noreferrer noopener" className="rounded border border-zinc-200 px-1 text-[11px] text-zinc-600 hover:bg-zinc-50">
                      {q.label}
                    </a>
                  ))}
              </div>
            </td>
          </tr>
        );
      })}
    </>
  );
}
