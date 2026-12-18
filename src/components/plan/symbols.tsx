import type { SymbolKind } from '@/lib/catalog';

/**
 * Top-down symbols drawn in local coordinates: x in [-w/2, w/2], y in [-d/2, d/2].
 * The back of the piece (against the wall) is at y = -d/2.
 */
export function FurnitureSymbol({
  kind,
  w,
  d,
  stroke,
  fill,
}: {
  kind: SymbolKind;
  w: number;
  d: number;
  stroke: string;
  fill: string;
}) {
  const x0 = -w / 2;
  const y0 = -d / 2;
  const s = { stroke, strokeWidth: 1, vectorEffect: 'non-scaling-stroke' as const, fill: 'none' };
  const base = <rect x={x0} y={y0} width={w} height={d} {...s} fill={fill} />;
  const m = Math.min(w, d);

  switch (kind) {
    case 'sofa': {
      const back = Math.min(d * 0.25, 10);
      const arm = Math.min(w * 0.12, 8);
      const n = w > 70 ? 3 : w > 40 ? 2 : 1;
      const inner = w - 2 * arm;
      return (
        <g>
          <rect x={x0} y={y0} width={w} height={d} rx={Math.min(3, m / 10)} {...s} fill={fill} />
          <rect x={x0} y={y0} width={w} height={back} rx={Math.min(2, m / 12)} {...s} />
          <rect x={x0} y={y0 + back} width={arm} height={d - back} {...s} />
          <rect x={-x0 - arm} y={y0 + back} width={arm} height={d - back} {...s} />
          {Array.from({ length: n - 1 }, (_, i) => (
            <line key={i} x1={x0 + arm + ((i + 1) * inner) / n} y1={y0 + back} x2={x0 + arm + ((i + 1) * inner) / n} y2={-y0} {...s} />
          ))}
        </g>
      );
    }
    case 'sectional': {
      const seat = Math.min(38, d * 0.48, w * 0.48);
      const back = seat * 0.25;
      const p = `M${x0},${y0}H${-x0}V${y0 + seat}H${x0 + seat}V${-y0}H${x0}Z`;
      return (
        <g>
          <path d={p} {...s} fill={fill} />
          <path d={`M${x0},${y0}H${-x0}V${y0 + back}H${x0 + back}V${-y0}H${x0}Z`} {...s} />
          <line x1={-x0 - back} y1={y0 + back} x2={-x0 - back} y2={y0 + seat} {...s} />
          <line x1={x0 + back} y1={-y0 - back} x2={x0 + seat} y2={-y0 - back} {...s} />
          <line x1={x0 + seat} y1={y0 + back} x2={x0 + seat} y2={y0 + seat} {...s} />
          <line x1={(x0 + seat - x0) / 2} y1={y0 + back} x2={(x0 + seat - x0) / 2} y2={y0 + seat} {...s} />
        </g>
      );
    }
    case 'chair': {
      const back = Math.min(d * 0.22, 7);
      const arm = Math.min(w * 0.16, 5);
      return (
        <g>
          <rect x={x0} y={y0} width={w} height={d} rx={Math.min(3, m / 8)} {...s} fill={fill} />
          <rect x={x0} y={y0} width={w} height={back} rx={1.5} {...s} />
          {w > 26 && (
            <>
              <rect x={x0} y={y0 + back} width={arm} height={d - back} {...s} />
              <rect x={-x0 - arm} y={y0 + back} width={arm} height={d - back} {...s} />
            </>
          )}
        </g>
      );
    }
    case 'bed': {
      const head = Math.max(2, d * 0.05);
      const two = w >= 50;
      const pw = two ? w * 0.38 : w * 0.7;
      const ph = Math.min(14, d * 0.16);
      return (
        <g>
          {base}
          <rect x={x0} y={y0} width={w} height={head} {...s} fill={stroke} fillOpacity={0.15} />
          {two ? (
            <>
              <rect x={x0 + w * 0.07} y={y0 + head + 3} width={pw} height={ph} rx={3} {...s} />
              <rect x={-x0 - w * 0.07 - pw} y={y0 + head + 3} width={pw} height={ph} rx={3} {...s} />
            </>
          ) : (
            <rect x={-pw / 2} y={y0 + head + 3} width={pw} height={ph} rx={3} {...s} />
          )}
          <line x1={x0} y1={y0 + d * 0.34} x2={-x0} y2={y0 + d * 0.34} {...s} />
          <line x1={-x0} y1={y0 + d * 0.34} x2={-x0 - w * 0.2} y2={y0 + d * 0.42} {...s} />
        </g>
      );
    }
    case 'table':
      return (
        <g>
          {base}
          <rect x={x0 + 1.5} y={y0 + 1.5} width={Math.max(0, w - 3)} height={Math.max(0, d - 3)} {...s} strokeDasharray="3 2" />
        </g>
      );
    case 'round':
    case 'circle':
      return <ellipse cx={0} cy={0} rx={w / 2} ry={d / 2} {...s} fill={fill} />;
    case 'desk':
      return (
        <g>
          {base}
          <rect x={-x0 - Math.min(18, w * 0.35)} y={y0} width={Math.min(18, w * 0.35)} height={d} {...s} />
        </g>
      );
    case 'cabinet':
      return (
        <g>
          {base}
          <line x1={x0} y1={-y0 - Math.min(2, d * 0.1)} x2={-x0} y2={-y0 - Math.min(2, d * 0.1)} {...s} />
          <line x1={x0} y1={y0} x2={-x0} y2={-y0 - Math.min(2, d * 0.1)} {...s} strokeOpacity={0.35} />
          <line x1={-x0} y1={y0} x2={x0} y2={-y0 - Math.min(2, d * 0.1)} {...s} strokeOpacity={0.35} />
        </g>
      );
    case 'wallcab':
      return <rect x={x0} y={y0} width={w} height={d} {...s} fill={fill} fillOpacity={0.4} strokeDasharray="4 3" />;
    case 'sink': {
      const two = w >= 54;
      const bw = Math.min(two ? w * 0.3 : w * 0.55, 20);
      const bh = Math.min(d * 0.6, 15);
      const cy = y0 + d * 0.55;
      const basins = two ? [-w * 0.25, w * 0.25] : [0];
      return (
        <g>
          {base}
          {basins.map((cx, i) => (
            <g key={i}>
              <ellipse cx={cx} cy={cy} rx={bw / 2} ry={bh / 2} {...s} />
              <circle cx={cx} cy={y0 + Math.min(3, d * 0.12)} r={Math.min(1.2, m * 0.05)} {...s} />
            </g>
          ))}
        </g>
      );
    }
    case 'dsink': {
      const bw = Math.min(w * 0.4, 15);
      const bh = Math.min(d * 0.65, 16);
      const cy = y0 + d * 0.55;
      return (
        <g>
          {base}
          <rect x={-bw - 1} y={cy - bh / 2} width={bw} height={bh} rx={2} {...s} />
          <rect x={1} y={cy - bh / 2} width={bw} height={bh} rx={2} {...s} />
          <circle cx={0} cy={y0 + 3} r={1.2} {...s} />
        </g>
      );
    }
    case 'stove': {
      const r = Math.min(w, d) * 0.14;
      return (
        <g>
          {base}
          {[
            [-w * 0.24, -d * 0.18],
            [w * 0.24, -d * 0.18],
            [-w * 0.24, d * 0.22],
            [w * 0.24, d * 0.22],
          ].map(([cx, cy], i) => (
            <g key={i}>
              <circle cx={cx} cy={cy} r={r} {...s} />
              <circle cx={cx} cy={cy} r={r * 0.45} {...s} />
            </g>
          ))}
        </g>
      );
    }
    case 'fridge':
    case 'dishwasher':
      return (
        <g>
          {base}
          <line x1={x0} y1={-y0 - Math.min(3, d * 0.1)} x2={-x0} y2={-y0 - Math.min(3, d * 0.1)} {...s} />
          <text x={0} y={0} fontSize={Math.min(w, d) * 0.28} textAnchor="middle" dominantBaseline="central" fill={stroke} stroke="none">
            {kind === 'fridge' ? 'REF' : 'DW'}
          </text>
        </g>
      );
    case 'toilet': {
      const tank = d * 0.3;
      return (
        <g>
          <rect x={x0} y={y0} width={w} height={tank} rx={1.5} {...s} fill={fill} />
          <ellipse cx={0} cy={y0 + tank + (d - tank) / 2 - 0.5} rx={w * 0.4} ry={(d - tank) / 2} {...s} fill={fill} />
          <ellipse cx={0} cy={y0 + tank + (d - tank) / 2} rx={w * 0.26} ry={(d - tank) / 2 - 3} {...s} />
        </g>
      );
    }
    case 'tub': {
      const inset = Math.min(3, m * 0.12);
      return (
        <g>
          {base}
          <rect x={x0 + inset} y={y0 + inset} width={w - 2 * inset} height={d - 2 * inset} rx={Math.min(8, m * 0.3)} {...s} />
          <circle cx={x0 + inset + Math.min(6, w * 0.1)} cy={0} r={Math.min(1.2, m * 0.05)} {...s} />
        </g>
      );
    }
    case 'shower':
      return (
        <g>
          {base}
          <line x1={x0} y1={y0} x2={-x0} y2={-y0} {...s} strokeOpacity={0.5} />
          <line x1={-x0} y1={y0} x2={x0} y2={-y0} {...s} strokeOpacity={0.5} />
          <circle cx={0} cy={0} r={Math.min(1.5, m * 0.05)} {...s} />
        </g>
      );
    case 'washer':
      return (
        <g>
          {base}
          <circle cx={0} cy={d * 0.06} r={m * 0.33} {...s} />
          <line x1={x0} y1={y0 + d * 0.15} x2={-x0} y2={y0 + d * 0.15} {...s} />
        </g>
      );
    case 'heater':
      return (
        <g>
          <ellipse cx={0} cy={0} rx={w / 2} ry={d / 2} {...s} fill={fill} />
          <circle cx={0} cy={0} r={m * 0.15} {...s} />
        </g>
      );
    case 'stairs': {
      const tread = 10;
      const n = Math.max(1, Math.floor(d / tread));
      return (
        <g>
          {base}
          {Array.from({ length: n - 1 }, (_, i) => (
            <line key={i} x1={x0} y1={y0 + ((i + 1) * d) / n} x2={-x0} y2={y0 + ((i + 1) * d) / n} {...s} />
          ))}
          <line x1={0} y1={-y0 - 4} x2={0} y2={y0 + 6} {...s} />
          <path d={`M${-3},${y0 + 10}L0,${y0 + 5}L3,${y0 + 10}`} {...s} />
          <text x={0} y={-y0 - 6} fontSize={Math.min(6, w * 0.2)} textAnchor="middle" fill={stroke} stroke="none">
            UP
          </text>
        </g>
      );
    }
    case 'rug':
      return (
        <g>
          <rect x={x0} y={y0} width={w} height={d} {...s} fill={fill} fillOpacity={0.35} strokeDasharray="6 3" />
          <rect x={x0 + 3} y={y0 + 3} width={Math.max(0, w - 6)} height={Math.max(0, d - 6)} {...s} strokeOpacity={0.4} />
        </g>
      );
    case 'tv':
      return (
        <g>
          {base}
          <rect x={-w * 0.4} y={y0 + 1} width={w * 0.8} height={Math.min(3, d * 0.2)} {...s} fill={stroke} fillOpacity={0.2} />
        </g>
      );
    case 'shelf':
      return (
        <g>
          {base}
          <line x1={x0} y1={0} x2={-x0} y2={0} {...s} />
          <line x1={x0} y1={y0} x2={-x0} y2={-y0} {...s} strokeOpacity={0.35} />
        </g>
      );
    case 'plant': {
      const r = m / 2;
      return (
        <g>
          <circle cx={0} cy={0} r={r} {...s} fill={fill} />
          {Array.from({ length: 6 }, (_, i) => {
            const a = (i * Math.PI) / 3;
            return <line key={i} x1={0} y1={0} x2={Math.cos(a) * r * 0.8} y2={Math.sin(a) * r * 0.8} {...s} />;
          })}
        </g>
      );
    }
    case 'box':
    default:
      return base;
  }
}
