import type { Units } from './model';

export const IN_PER_FT = 12;
export const IN_PER_M = 39.37007874015748;
export const IN_PER_CM = IN_PER_M / 100;
export const IN_PER_MM = IN_PER_M / 1000;
export const SQIN_PER_SQFT = 144;
export const SQIN_PER_SQM = IN_PER_M * IN_PER_M;

export type LenUnit = 'in' | 'ft' | 'mm' | 'cm' | 'm';

const UNIT_TO_IN: Record<LenUnit, number> = {
  in: 1,
  ft: IN_PER_FT,
  mm: IN_PER_MM,
  cm: IN_PER_CM,
  m: IN_PER_M,
};

const UNIT_ALIASES: Record<string, LenUnit> = {
  '"': 'in',
  '″': 'in',
  "''": 'in',
  in: 'in',
  inch: 'in',
  inches: 'in',
  "'": 'ft',
  '′': 'ft',
  ft: 'ft',
  foot: 'ft',
  feet: 'ft',
  mm: 'mm',
  cm: 'cm',
  m: 'm',
  meter: 'm',
  meters: 'm',
  metre: 'm',
  metres: 'm',
};

/** Default unit a bare number is read in, per field type. */
export function defaultUnitFor(units: Units, scale: 'large' | 'small'): LenUnit {
  if (units === 'imperial') return scale === 'large' ? 'ft' : 'in';
  return scale === 'large' ? 'm' : 'cm';
}

/**
 * Parse a single number that may be a fraction or mixed number:
 * "3", "3.5", "3/8", "5 3/8", "5-3/8".
 */
function parseNumberish(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  let m = t.match(/^(-?\d+(?:\.\d+)?)$/);
  if (m) return parseFloat(m[1]);
  m = t.match(/^(-?\d*\.\d+)$/);
  if (m) return parseFloat(m[1]);
  m = t.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (m) {
    const d = parseInt(m[2], 10);
    return d === 0 ? null : parseInt(m[1], 10) / d;
  }
  m = t.match(/^(\d+(?:\.\d+)?)[\s-]+(\d+)\s*\/\s*(\d+)$/);
  if (m) {
    const d = parseInt(m[3], 10);
    return d === 0 ? null : parseFloat(m[1]) + parseInt(m[2], 10) / d;
  }
  return null;
}

/** Parse one term like `10' 6 1/2"`, `3.2m`, `126`, `10ft 6in`. */
function parseTerm(input: string, bareUnit: LenUnit): number | null {
  let s = input.trim().toLowerCase().replace(/,/g, '.');
  if (!s) return null;
  s = s.replace(/[″]/g, '"').replace(/[′]/g, "'").replace(/''/g, '"');

  const re =
    /(\d+(?:\.\d+)?[\s-]+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|\d+(?:\.\d+)?|\.\d+)\s*(feet|foot|ft|inches|inch|in|mm|cm|meters|metres|meter|metre|m|'|")?/g;
  const groups: { value: number; unit: LenUnit | null }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const v = parseNumberish(m[1]);
    if (v === null) return null;
    groups.push({ value: v, unit: m[2] ? UNIT_ALIASES[m[2]] : null });
  }
  if (!groups.length) return null;
  // Anything left besides spaces and dashes means the input isn't a length.
  if (s.replace(re, '').replace(/[\s-]/g, '').length) return null;

  let total = 0;
  let lastUnit: LenUnit | null = null;
  for (const g of groups) {
    let unit = g.unit;
    if (!unit) {
      // A bare number after feet means inches (10' 6), after metres means cm.
      if (lastUnit === 'ft') unit = 'in';
      else if (lastUnit === 'm') unit = 'cm';
      else if (lastUnit === 'cm') unit = 'mm';
      else unit = bareUnit;
    }
    total += g.value * UNIT_TO_IN[unit];
    lastUnit = unit;
  }
  return total;
}

/**
 * Parse a user length into inches. Supports sums like `10' + 4"`.
 * Returns null when the input can't be understood.
 */
export function parseLength(input: string, bareUnit: LenUnit = 'in'): number | null {
  if (input == null) return null;
  const s = String(input).trim();
  if (!s) return null;
  const negative = s.startsWith('-') && !s.includes('+');
  const body = negative ? s.slice(1) : s;
  const parts = body.split('+');
  let total = 0;
  for (const p of parts) {
    // support "a - b" (with spaces) as subtraction
    const sub = p.split(/\s-\s/);
    for (let i = 0; i < sub.length; i++) {
      const v = parseTerm(sub[i], bareUnit);
      if (v === null) return null;
      total += i === 0 ? v : -v;
    }
  }
  return negative ? -total : total;
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

/** Format inches as feet, inches and a fraction: 10' 6 3/8" */
export function formatImperial(
  inches: number,
  opts: { denom?: number; style?: 'ftin' | 'in'; compact?: boolean } = {},
): string {
  const denom = opts.denom ?? 16;
  const style = opts.style ?? 'ftin';
  if (!isFinite(inches)) return '—';
  const neg = inches < 0;
  let ticks = Math.round(Math.abs(inches) * denom);
  const ticksPerFt = denom * 12;
  let feet = 0;
  if (style === 'ftin') {
    feet = Math.floor(ticks / ticksPerFt);
    ticks -= feet * ticksPerFt;
  }
  const whole = Math.floor(ticks / denom);
  let num = ticks - whole * denom;
  let den = denom;
  if (num) {
    const g = gcd(num, den);
    num /= g;
    den /= g;
  }
  const inchStr = `${whole || !num ? whole : ''}${num ? `${whole ? ' ' : ''}${num}/${den}` : ''}"`;
  let out: string;
  if (style === 'ftin' && feet) {
    out = whole === 0 && num === 0 ? `${feet}'` : `${feet}'${opts.compact ? '' : ' '}${inchStr}`;
  } else {
    out = inchStr;
  }
  return neg ? `-${out}` : out;
}

export function formatMetric(inches: number, opts: { prefer?: 'auto' | 'mm' | 'cm' | 'm' } = {}): string {
  if (!isFinite(inches)) return '—';
  const mm = Math.round((inches / IN_PER_MM) * 1000) / 1000;
  const prefer = opts.prefer ?? 'auto';
  const trim = (n: number, d: number) => parseFloat(n.toFixed(d)).toString();
  if (prefer === 'mm') return `${trim(mm, 0)} mm`;
  if (prefer === 'cm') return `${trim(mm / 10, 1)} cm`;
  if (prefer === 'm') return `${trim(mm / 1000, 3)} m`;
  if (Math.abs(mm) >= 1000) return `${trim(mm / 1000, 3)} m`;
  if (Math.abs(mm) >= 100) return `${trim(mm / 10, 1)} cm`;
  return `${trim(mm, 1)} mm`;
}

export function formatLength(
  inches: number,
  units: Units,
  opts: { denom?: number; style?: 'ftin' | 'in'; compact?: boolean } = {},
): string {
  return units === 'metric' ? formatMetric(inches) : formatImperial(inches, opts);
}

/** Short form for small sizes (tiles, gaps): inches only in imperial, mm/cm in metric. */
export function formatSmall(inches: number, units: Units): string {
  if (units === 'metric') return formatMetric(inches, { prefer: Math.abs(inches) < IN_PER_CM * 10 ? 'mm' : 'cm' });
  return formatImperial(inches, { style: 'in' });
}

export function formatArea(sqIn: number, units: Units, digits = 1): string {
  if (units === 'metric') return `${(sqIn / SQIN_PER_SQM).toFixed(2)} m²`;
  return `${(sqIn / SQIN_PER_SQFT).toFixed(digits)} sq ft`;
}

export function sqft(sqIn: number): number {
  return sqIn / SQIN_PER_SQFT;
}

export function formatMoney(v: number, currency = '$'): string {
  if (!isFinite(v)) return '—';
  return `${currency}${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Board feet of a piece given in inches. */
export function boardFeet(t: number, w: number, l: number): number {
  return (t * w * l) / 144;
}

/** Pick a "nice" grid step (inches) for the current zoom so lines are ~minPx apart. */
export function niceGridStep(pxPerInch: number, units: Units, minPx = 14): number {
  const steps =
    units === 'imperial'
      ? [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 3, 6, 12, 24, 60, 120, 240, 600, 1200]
      : [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].map((mm) => mm * IN_PER_MM);
  for (const s of steps) if (s * pxPerInch >= minPx) return s;
  return steps[steps.length - 1];
}
