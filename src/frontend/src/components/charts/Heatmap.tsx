/**
 * Mapa de calor métrica × tiempo.
 *
 * Cada fila se normaliza contra su propio rango (las unidades no se comparan
 * entre filas) y se pinta con la rampa secuencial azul del tema: "bajo" es el
 * paso más cercano a la superficie y "alto" el más contrastado. Cada celda es un botón con tooltip al pasar o enfocar, y el valor real
 * siempre viaja en el `aria-label` (nunca color solo).
 */

import { type FocusEvent, type MouseEvent, useRef, useState } from 'react';
import { formatClock, formatDateTime } from '../../format';
import { useTheme } from '../../theme/ThemeContext';
import { HEAT_RAMPS, rampColor } from './scale';

export interface HeatmapRow {
  id: string;
  label: string;
  /** Nombre corto para la columna de etiquetas. */
  short?: string;
  /** Una celda por bucket; `null` = sin datos. */
  values: readonly (number | null)[];
  format: (value: number) => string;
}

interface HeatmapProps {
  rows: readonly HeatmapRow[];
  /** Epoch ms del inicio de cada bucket (mismas columnas para todas las filas). */
  buckets: readonly number[];
}

interface Hover {
  row: HeatmapRow;
  column: number;
  color: string;
  left: number;
  top: number;
}

/** Leyenda bajo → alto con la rampa del tema actual. */
export function HeatScale() {
  const { theme } = useTheme();
  return (
    <div className="heat-scale" aria-hidden="true">
      <span>bajo</span>
      <i style={{ background: `linear-gradient(90deg, ${HEAT_RAMPS[theme].join(', ')})` }} />
      <span>alto</span>
    </div>
  );
}

export function Heatmap({ rows, buckets }: HeatmapProps) {
  const ramp = HEAT_RAMPS[useTheme().theme];
  const containerRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<Hover | null>(null);

  const show = (row: HeatmapRow, column: number, color: string) => (event: MouseEvent<HTMLElement> | FocusEvent<HTMLElement>) => {
    const container = containerRef.current?.getBoundingClientRect();
    const cell = event.currentTarget.getBoundingClientRect();
    if (container === undefined) return;
    setHover({
      row,
      column,
      color,
      left: Math.min(Math.max(cell.left - container.left + cell.width / 2, 90), container.width - 90),
      top: cell.top - container.top,
    });
  };

  const axis = buckets.length > 0 ? [0, Math.floor(buckets.length / 2), buckets.length - 1] : [];

  return (
    <div className="heatmap chart" ref={containerRef} onMouseLeave={() => setHover(null)}>
      {rows.map((row, rowIndex) => {
        const present = row.values.filter((value): value is number => value !== null);
        const min = present.length > 0 ? Math.min(...present) : 0;
        const max = present.length > 0 ? Math.max(...present) : 0;
        return (
          <div className="heatmap-row" key={row.id} role="group" aria-label={row.label}>
            <span title={row.label}>{row.short ?? row.label}</span>
            <div className="heatmap-cells">
              {row.values.map((value, column) => {
                const time = buckets[column];
                const color =
                  value === null
                    ? 'var(--heat-empty)'
                    : rampColor(ramp, max > min ? (value - min) / (max - min) : 0.5);
                const label =
                  value === null
                    ? `${row.label}, ${formatDateTime(time)}: sin datos`
                    : `${row.label}, ${formatDateTime(time)}: ${row.format(value)}`;
                return (
                  <button
                    key={time}
                    type="button"
                    className="heat-cell"
                    aria-label={label}
                    style={{
                      ['--c' as string]: column,
                      ['--r' as string]: rowIndex,
                      background: color,
                    }}
                    onMouseEnter={show(row, column, color)}
                    onFocus={show(row, column, color)}
                    onBlur={() => setHover(null)}
                  />
                );
              })}
            </div>
          </div>
        );
      })}

      {axis.length > 0 ? (
        <div className="heat-axis" aria-hidden="true">
          <span />
          <div>
            {axis.map((index) => (
              <span key={index}>{formatClock(buckets[index])}</span>
            ))}
          </div>
        </div>
      ) : null}

      {hover !== null ? (
        <div className="tooltip" role="status" style={{ left: hover.left, top: hover.top }}>
          <div className="tooltip-title">{formatDateTime(buckets[hover.column])}</div>
          <div className="tooltip-row">
            <i className="line-key" style={{ background: hover.color, height: 8, borderRadius: 2 }} />
            <span>{hover.row.label}</span>
            <strong className="tabular">
              {hover.row.values[hover.column] === null
                ? 'sin datos'
                : hover.row.format(hover.row.values[hover.column] as number)}
            </strong>
          </div>
        </div>
      ) : null}
    </div>
  );
}
