import React from 'react';

/**
 * StatCard — enterprise SaaS metric card.
 * Uses structured hierarchy: label + quiet icon top row, bold tabular numeral below.
 *
 * <StatCard title="Total Students" value={1200} icon={GraduationCap} subtext="Active enrollment" />
 */
export default function StatCard({ title, value, icon: Icon = undefined, subtext = undefined, className = '' }) {
  return (
    <div className={`stat-card ${className}`}>
      <div className="stat-card-header">
        <span className="stat-card-label">{title}</span>
        {Icon && (
          <div className="stat-card-icon">
            <Icon className="w-4 h-4 text-muted-foreground" />
          </div>
        )}
      </div>
      <div>
        <div className="stat-card-value">{value ?? 0}</div>
        {subtext && <p className="stat-card-subtext">{subtext}</p>}
      </div>
    </div>
  );
}
