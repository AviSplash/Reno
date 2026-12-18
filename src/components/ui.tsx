'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { Units } from '@/lib/model';
import { defaultUnitFor, formatLength, formatSmall, parseLength } from '@/lib/units';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

export function Field({ label, children, hint, className }: { label: ReactNode; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={cx('block min-w-0', className)}>
      <span className="lbl block pb-0.5">{label}</span>
      {children}
      {hint && <span className="block pt-0.5 text-[11px] text-zinc-500">{hint}</span>}
    </label>
  );
}

/**
 * Length input: shows the value in the project's units, accepts anything
 * parseLength understands (10' 6", 3.2m, 5 3/8, 10' + 4"), commits on blur/Enter.
 */
export function LengthInput({
  value,
  onChange,
  units,
  scale = 'large',
  min,
  max,
  disabled,
  className,
  placeholder,
  title,
  allowEmpty,
}: {
  value: number | null | undefined;
  onChange: (v: number) => void;
  units: Units;
  scale?: 'large' | 'small';
  min?: number;
  max?: number;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  title?: string;
  allowEmpty?: boolean;
}) {
  const fmt = (v: number | null | undefined) =>
    v == null || !isFinite(v) ? '' : scale === 'small' ? formatSmall(v, units) : formatLength(v, units);
  const [text, setText] = useState(fmt(value));
  const [bad, setBad] = useState(false);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(fmt(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, units, scale]);

  const commit = (): boolean => {
    if (allowEmpty && !text.trim()) return true;
    const v = parseLength(text, defaultUnitFor(units, scale));
    if (v === null || (min !== undefined && v < min - 1e-9) || (max !== undefined && v > max + 1e-9)) {
      setBad(true);
      setTimeout(() => setBad(false), 1200);
      setText(fmt(value));
      return false;
    }
    if (value == null || Math.abs(v - value) > 1e-9) onChange(v);
    setText(fmt(v));
    return true;
  };

  return (
    <input
      className={cx('inp font-mono', bad && 'inp-bad', className)}
      value={text}
      disabled={disabled}
      title={title ?? (units === 'imperial' ? `e.g. 10' 6", 126", 5 3/8, 10' + 4"` : 'e.g. 3.2 m, 320 cm, 3200 mm')}
      placeholder={placeholder}
      inputMode="text"
      onFocus={(e) => {
        focused.current = true;
        e.currentTarget.select();
      }}
      onBlur={() => {
        focused.current = false;
        commit();
      }}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          commit();
          (e.target as HTMLInputElement).blur();
        } else if (e.key === 'Escape') {
          setText(fmt(value));
          (e.target as HTMLInputElement).blur();
        } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && value != null) {
          e.preventDefault();
          const step = (scale === 'small' ? 1 / 16 : 1) * (e.shiftKey ? 12 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
          const nv = Math.max(min ?? -Infinity, value + step);
          onChange(nv);
          setText(fmt(nv));
        }
      }}
    />
  );
}

export function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled,
  className,
  suffix,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  className?: string;
  suffix?: string;
}) {
  const [text, setText] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(String(round(value)));
  }, [value]);
  const commit = () => {
    const v = parseFloat(text.replace(',', '.'));
    if (!isFinite(v)) return setText(String(round(value)));
    const c = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
    if (c !== value) onChange(c);
    setText(String(round(c)));
  };
  return (
    <div className={cx('relative', className)}>
      <input
        className={cx('inp font-mono', suffix && 'pr-6')}
        value={text}
        disabled={disabled}
        inputMode="decimal"
        onFocus={(e) => {
          focused.current = true;
          e.currentTarget.select();
        }}
        onBlur={() => {
          focused.current = false;
          commit();
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const nv = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, value + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1)));
            onChange(nv);
            setText(String(round(nv)));
          }
        }}
      />
      {suffix && <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[11px] text-zinc-400">{suffix}</span>}
    </div>
  );
}

const round = (n: number) => Math.round(n * 10000) / 10000;

export function TextInput({
  value,
  onChange,
  placeholder,
  className,
  disabled,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value);
  }, [value]);
  return (
    <input
      className={cx('inp', className)}
      value={text}
      placeholder={placeholder}
      disabled={disabled}
      autoFocus={autoFocus}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        if (text !== value) onChange(text);
      }}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setText(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

export function TextArea({
  value,
  onChange,
  placeholder,
  rows = 3,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
  disabled?: boolean;
}) {
  const [text, setText] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value);
  }, [value]);
  return (
    <textarea
      className="inp h-auto py-1 leading-snug"
      rows={rows}
      value={text}
      disabled={disabled}
      placeholder={placeholder}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        if (text !== value) onChange(text);
      }}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => e.stopPropagation()}
    />
  );
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  disabled,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  disabled?: boolean;
  className?: string;
}) {
  return (
    <select
      className={cx('inp pr-1', className)}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as T)}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Check({
  checked,
  onChange,
  label,
  disabled,
  title,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  disabled?: boolean;
  title?: string;
}) {
  const id = useId();
  return (
    <label htmlFor={id} title={title} className={cx('flex cursor-pointer items-center gap-1.5 text-[13px] select-none', disabled && 'opacity-50')}>
      <input id={id} type="checkbox" className="h-3.5 w-3.5 accent-blue-600" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function ColorInput({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <input
      type="color"
      className="h-7 w-10 cursor-pointer rounded border border-zinc-300 bg-white p-0.5 disabled:cursor-not-allowed"
      value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#999999'}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean | 'xl';
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-2 sm:p-8" onMouseDown={onClose}>
      <div
        className={cx(
          'w-full rounded-md border border-zinc-300 bg-white shadow-xl',
          wide === 'xl' ? 'max-w-6xl' : wide ? 'max-w-3xl' : 'max-w-md',
        )}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
      >
        <div className="flex items-center justify-between border-b border-zinc-200 px-3 py-2">
          <h2 className="text-sm font-semibold">{title}</h2>
          <button className="btn btn-ghost h-6 px-1" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>
        <div className="max-h-[75vh] overflow-y-auto p-3">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-zinc-200 px-3 py-2">{footer}</div>}
      </div>
    </div>
  );
}

export function Section({
  title,
  children,
  right,
  defaultOpen = true,
}: {
  title: ReactNode;
  children: ReactNode;
  right?: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-zinc-200">
      <div className="panel-h cursor-pointer select-none" onClick={() => setOpen(!open)}>
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 text-zinc-400">{open ? '▾' : '▸'}</span>
          {title}
        </span>
        <span onClick={(e) => e.stopPropagation()}>{right}</span>
      </div>
      {open && <div className="space-y-2 p-2">{children}</div>}
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  tabs,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  tabs: { value: T; label: ReactNode }[];
  className?: string;
}) {
  return (
    <div className={cx('flex border-b border-zinc-200 bg-zinc-50', className)}>
      {tabs.map((t) => (
        <button
          key={t.value}
          className={cx(
            '-mb-px border-b-2 px-2.5 py-1.5 text-[12px] font-medium',
            value === t.value ? 'border-blue-600 text-blue-700' : 'border-transparent text-zinc-600 hover:text-zinc-900',
          )}
          onClick={() => onChange(t.value)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-2 text-[12px] text-zinc-500">{children}</p>;
}
