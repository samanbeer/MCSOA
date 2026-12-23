interface LiveChartProps {
  title: string;
  subtitle?: string;
  valueLabel: string;
  values: Array<number | null>;
  min?: number;
  max?: number;
  color?: string;
  unit?: string;
  height?: number;
  emptyText?: string;
}

export function LiveChart({
  title,
  subtitle,
  valueLabel,
  values,
  min = 0,
  max = 100,
  color = '#26b832',
  unit = '%',
  height = 150,
  emptyText = 'Waiting for telemetry samples...',
}: LiveChartProps) {
  const width = 520;
  const padL = 36;
  const padR = 12;
  const padT = 12;
  const padB = 18;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const validPoints = values
    .map((v, i) => ({ v, i }))
    .filter((p): p is { v: number; i: number } => p.v !== null && !Number.isNaN(p.v));

  const span = Math.max(1, max - min);
  const count = Math.max(2, values.length);

  const coords = validPoints.map((p) => {
    const x = padL + (p.i / (count - 1)) * plotW;
    const norm = Math.max(0, Math.min(1, (p.v - min) / span));
    const y = padT + (1 - norm) * plotH;
    return { x, y, v: p.v };
  });

  const linePath =
    coords.length >= 2
      ? coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ')
      : coords.length === 1
      ? `M ${padL} ${coords[0].y.toFixed(1)} L ${padL + plotW} ${coords[0].y.toFixed(1)}`
      : '';

  const areaPath =
    coords.length >= 2
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  const gradId = `grad-${title.replace(/[^a-zA-Z0-9]/g, '')}-${color.replace('#', '')}`;
  const ticks = [max, Math.round((max + min) / 2), min];

  return (
    <div
      style={{
        background: '#1c1e21',
        color: '#fff',
        borderRadius: 6,
        padding: '16px 18px',
        border: '1px solid #2a2d33',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          marginBottom: 10,
          gap: 10,
        }}
      >
        <div>
          <div style={{ fontSize: 15, fontWeight: 800 }}>{title}</div>
          {subtitle && (
            <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 2 }}>
              {subtitle}
            </div>
          )}
        </div>
        <div
          style={{
            fontSize: 20,
            fontWeight: 800,
            color,
            fontFamily: 'JetBrains Mono, monospace',
          }}
        >
          {valueLabel}
        </div>
      </div>

      {coords.length === 0 ? (
        <div
          style={{
            height,
            display: 'grid',
            placeItems: 'center',
            color: '#6b7280',
            fontSize: 13,
            background: '#141517',
            borderRadius: 5,
          }}
        >
          {emptyText}
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{
            width: '100%',
            height,
            display: 'block',
            background: '#141517',
            borderRadius: 5,
          }}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.38" />
              <stop offset="100%" stopColor={color} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {ticks.map((t, idx) => {
            const y = padT + (idx / (ticks.length - 1)) * plotH;
            return (
              <g key={t}>
                <line
                  x1={padL}
                  y1={y}
                  x2={padL + plotW}
                  y2={y}
                  stroke="#272a30"
                  strokeDasharray="3 3"
                />
                <text
                  x={padL - 6}
                  y={y + 4}
                  textAnchor="end"
                  fill="#6b7280"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {t}
                  {unit === '%' ? '%' : ''}
                </text>
              </g>
            );
          })}

          {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke={color}
              strokeWidth="2.4"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          {coords.length > 0 && (
            <circle
              cx={coords[coords.length - 1].x}
              cy={coords[coords.length - 1].y}
              r="3.8"
              fill={color}
              stroke="#141517"
              strokeWidth="2"
            />
          )}
        </svg>
      )}
    </div>
  );
}
