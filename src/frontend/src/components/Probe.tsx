/** Sonda HTTP: franja de disponibilidad por corrida y tabla de detalle. */

import { useRef, useState } from 'react';
import { formatClock, formatDateTime, formatMs } from '../format';
import type { ProbeRun } from '../services/types';
import { AvailabilityBadge } from './Badges';

/** Proporción de corridas disponibles; `null` sin corridas. */
export function uptimeRatio(runs: readonly ProbeRun[]): number | null {
  if (runs.length === 0) return null;
  return runs.filter((run) => run.available).length / runs.length;
}

/** Franja cronológica (más vieja a la izquierda). Rojo + "Caído" en el tooltip. */
export function ProbeStrip({ runs }: { runs: readonly ProbeRun[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ run: ProbeRun; left: number } | null>(null);
  const ordered = [...runs].reverse();

  const show = (run: ProbeRun) => (event: { currentTarget: HTMLElement }) => {
    const box = ref.current?.getBoundingClientRect();
    const cell = event.currentTarget.getBoundingClientRect();
    if (box === undefined) return;
    setHover({
      run,
      left: Math.min(Math.max(cell.left - box.left + cell.width / 2, 90), box.width - 90),
    });
  };

  if (ordered.length === 0) return null;

  return (
    <div className="chart" ref={ref} onMouseLeave={() => setHover(null)}>
      <div className="strip" role="list" aria-label="Corridas de la sonda, de la más vieja a la más nueva">
        {ordered.map((run, index) => (
          <button
            type="button"
            role="listitem"
            key={`${run.timestamp}-${index}`}
            className={`strip-cell${run.available ? '' : ' is-down'}`}
            style={{ ['--c' as string]: index }}
            aria-label={`${formatDateTime(run.timestamp)}: ${run.available ? 'disponible' : 'caído'}${
              run.latency_ms !== null ? `, ${formatMs(run.latency_ms)}` : ''
            }`}
            onMouseEnter={show(run)}
            onFocus={show(run)}
            onBlur={() => setHover(null)}
          />
        ))}
      </div>
      <div className="strip-axis" aria-hidden="true">
        <span>{formatClock(ordered[0].timestamp)}</span>
        <span>{formatClock(ordered[ordered.length - 1].timestamp)}</span>
      </div>
      {hover !== null ? (
        <div className="tooltip" role="status" style={{ left: hover.left, top: 14 }}>
          <div className="tooltip-title">{formatDateTime(hover.run.timestamp)}</div>
          <div style={{ display: 'grid', gap: 6 }}>
            <AvailabilityBadge available={hover.run.available} />
            <span className="tabular">
              HTTP {hover.run.http_status ?? '—'} ·{' '}
              {hover.run.latency_ms !== null ? formatMs(hover.run.latency_ms) : 'sin latencia'}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ProbeTable({ runs, limit }: { runs: readonly ProbeRun[]; limit?: number }) {
  const rows = limit !== undefined ? runs.slice(0, limit) : runs;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">Hora</th>
            <th scope="col">Estado</th>
            <th scope="col" className="num">
              HTTP
            </th>
            <th scope="col" className="num">
              Latencia
            </th>
            <th scope="col">Destino</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((run, index) => (
            <tr key={`${run.timestamp}-${index}`} style={{ ['--i' as string]: Math.min(index, 15) }}>
              <td className="tabular">{formatDateTime(run.timestamp)}</td>
              <td>
                <AvailabilityBadge available={run.available} />
              </td>
              <td className="num">{run.http_status ?? '—'}</td>
              <td className="num">{run.latency_ms !== null ? formatMs(run.latency_ms) : '—'}</td>
              <td className="truncate mono" title={run.target ?? undefined}>
                {run.target ?? '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
