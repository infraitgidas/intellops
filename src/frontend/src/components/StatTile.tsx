/** KPI con número que cuenta hasta su valor y mini tendencia. */

import type { ReactNode } from 'react';
import { useCountUp } from '../hooks/motion';
import type { SeriesPoint } from '../metrics';
import { Sparkline } from './charts/Sparkline';

interface StatTileProps {
  label: string;
  value: number | null;
  format: (value: number) => string;
  /** Color de la entidad (serie o estado). */
  color: string;
  sub?: ReactNode;
  points?: readonly SeriesPoint[];
  sparkDomain?: [number, number];
  index?: number;
}

export function StatTile({ label, value, format, color, sub, points, sparkDomain, index = 0 }: StatTileProps) {
  const animated = useCountUp(value);
  return (
    <article
      className="stat reveal"
      style={{ ['--stat-color' as string]: color, ['--i' as string]: index }}
    >
      <div className="stat-label">
        <i className="stat-key" aria-hidden="true" />
        {label}
      </div>
      <div className="stat-value tabular" aria-label={value === null ? 'sin datos' : format(value)}>
        {animated === null ? '—' : format(animated)}
      </div>
      {sub !== undefined ? <div className="stat-sub">{sub}</div> : null}
      {points !== undefined ? <Sparkline points={points} color={color} domain={sparkDomain} /> : null}
    </article>
  );
}
