import React, { useState } from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer } from 'recharts';
import { List } from 'lucide-react';

// Palette from the reference design (maroon → plum → teal → blue → purple).
const PALETTE = ['#5D001E', '#A8205C', '#005E5D', '#008EE6', '#6D28D9'];
const RADIAN = Math.PI / 180;

/**
 * SectionDonutChart — minimalist donut chart for "students per section".
 *
 * Renders a high-stroke donut with gaps between segments, percentage labels
 * positioned just outside the ring, and a centered total + label. A
 * "View legends" button toggles a compact legend list.
 */
export default function SectionDonutChart({ data, title = 'Students by Section', centerLabel = 'Students', total: totalProp }) {
  const [showLegend, setShowLegend] = useState(false);
  const computedTotal = data.reduce((sum, d) => sum + (d.value || 0), 0);
  // Use the authoritative total (e.g. true studentCount) when provided so the
  // center number matches the "Total Students" stat even when the per-section
  // sample is incomplete or some students have no section assigned.
  const total = totalProp != null ? totalProp : computedTotal;

  const renderLabel = ({ cx, cy, midAngle, outerRadius, value }) => {
    const pct = total > 0 ? Math.round((value / total) * 100) : 0;
    if (pct === 0) return null;
    const r = outerRadius + 16;
    const x = cx + r * Math.cos(-midAngle * RADIAN);
    const y = cy + r * Math.sin(-midAngle * RADIAN);
    return (
      <text x={x} y={y} textAnchor="middle" dominantBaseline="central"
        fill="hsl(var(--muted-foreground))" style={{ fontSize: 11, fontWeight: 600 }}>
        {pct}%
      </text>
    );
  };

  return (
    <div className="card flex flex-col">
      <div className="flex items-center justify-between mb-1">
        <h3 className="section-title text-sm">{title}</h3>
        <button
          onClick={() => setShowLegend((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted transition-colors"
          aria-label="Toggle legend"
        >
          <List className="w-3.5 h-3.5" />
          {showLegend ? 'Hide legends' : 'View legends'}
        </button>
      </div>

      {data.length === 0 || total === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-10">No students yet</p>
      ) : (
        <div className="relative">
          <ResponsiveContainer width="100%" height={240}>
            <PieChart>
              <Pie
                data={data}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius="55%"
                outerRadius="78%"
                paddingAngle={3}
                stroke="none"
                label={renderLabel}
                labelLine={false}
                isAnimationActive={false}
              >
                {data.map((entry, i) => (
                  <Cell key={entry.name} fill={PALETTE[i % PALETTE.length]} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          {/* Centered total — overlay so it sits in the donut hollow */}
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <span className="text-2xl font-bold text-foreground tabular-nums leading-none">
              {total.toLocaleString()}
            </span>
            <span className="text-xs text-muted-foreground mt-1">{centerLabel}</span>
          </div>
        </div>
      )}

      {showLegend && data.length > 0 && (
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
          {data.map((entry, i) => (
            <div key={entry.name} className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: PALETTE[i % PALETTE.length] }} />
              <span className="text-xs text-muted-foreground truncate">{entry.name}</span>
              <span className="text-xs font-semibold text-foreground ml-auto tabular-nums">{entry.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}