import React from 'react';

interface BarItem {
  label: string;
  value: number;
  sublabel?: string;
}

interface BarChartProps {
  title: string;
  items: BarItem[];
  maxValue?: number;
  unit?: string;
  orientation?: 'horizontal' | 'vertical';
}

const VerticalBarChartBody: React.FC<{ items: BarItem[]; maxValue: number; unit: string }> = ({
  items,
  maxValue,
  unit,
}) => {
  const width = Math.max(480, items.length * 96 + 72);
  const height = 220;
  const padLeft = 44;
  const padRight = 24;
  const padTop = 28;
  const padBottom = 42;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;
  const baselineY = padTop + chartH;

  const ticks = [0, 25, 50, 75, 100];
  const slotW = chartW / items.length;
  const barW = Math.min(56, Math.max(24, slotW * 0.52));

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ width: '100%', maxHeight: 280, height: 'auto', display: 'block' }}
      role="img"
      aria-label="Bar chart"
    >
      {ticks.map((tick) => {
        const y = baselineY - (tick / 100) * chartH;
        const tickLabel = maxValue === 100 ? `${tick}${unit}` : `${Math.round((tick / 100) * maxValue)}${unit}`;
        return (
          <g key={tick}>
            <line
              x1={padLeft}
              y1={y}
              x2={width - padRight}
              y2={y}
              stroke={tick === 0 ? '#cbd5e1' : '#e2e8f0'}
              strokeWidth="1"
              strokeDasharray={tick === 0 ? undefined : '3 3'}
            />
            <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#64748b">
              {tickLabel}
            </text>
          </g>
        );
      })}
      <line x1={padLeft} y1={padTop} x2={padLeft} y2={baselineY} stroke="#cbd5e1" strokeWidth="1" />

      {items.map((item, idx) => {
        const pct = Math.min(100, Math.max(0, (item.value / maxValue) * 100));
        const barH = Math.max(pct > 0 ? 4 : 0, (pct / 100) * chartH);
        const x = padLeft + idx * slotW + (slotW - barW) / 2;
        const y = baselineY - barH;
        const centerX = x + barW / 2;
        const fill = pct >= 75 ? 'var(--brand-primary)' : 'var(--brand-accent)';
        const displayLabel = item.label.length > 16 ? `${item.label.slice(0, 15)}…` : item.label;

        return (
          <g key={`${item.label}-${idx}`}>
            <title>
              {item.label}: {item.value}
              {unit}
              {item.sublabel ? ` (${item.sublabel})` : ''}
            </title>
            <rect x={x} y={y} width={barW} height={barH} rx="4" fill={fill} />
            <text x={centerX} y={Math.max(14, y - 7)} textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#0f172a">
              {item.value}
              {unit}
            </text>
            <text x={centerX} y={baselineY + 18} textAnchor="middle" fontSize="11" fontWeight="500" fill="#475569">
              {displayLabel}
            </text>
            {item.sublabel && (
              <text x={centerX} y={baselineY + 32} textAnchor="middle" fontSize="9.5" fill="#64748b">
                {item.sublabel}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
};

export const BarChart: React.FC<BarChartProps> = ({
  title,
  items,
  maxValue = 100,
  unit = '%',
  orientation = 'horizontal',
}) => (
  <div className="card">
    <h3 style={{ margin: '0 0 16px', fontSize: '1rem', color: 'var(--brand-primary)' }}>{title}</h3>
    {items.length === 0 ? (
      <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>No chart data available yet.</div>
    ) : orientation === 'vertical' ? (
      <VerticalBarChartBody items={items} maxValue={maxValue} unit={unit} />
    ) : (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {items.map((item) => {
          const pct = Math.min(100, Math.max(0, (item.value / maxValue) * 100));
          return (
            <div key={item.label}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', marginBottom: 4 }}>
                <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{item.label}</span>
                <span style={{ fontWeight: 700, color: 'var(--brand-primary)' }}>
                  {item.value}
                  {unit}
                  {item.sublabel ? ` (${item.sublabel})` : ''}
                </span>
              </div>
              <div style={{ height: 10, borderRadius: 999, background: 'var(--bg-muted)', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${pct}%`,
                    height: '100%',
                    borderRadius: 999,
                    background: pct >= 75 ? 'var(--brand-primary)' : 'var(--brand-accent)',
                    transition: 'width 0.3s ease',
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    )}
  </div>
);
