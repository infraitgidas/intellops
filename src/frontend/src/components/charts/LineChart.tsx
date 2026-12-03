/**
 * Gráfico de líneas multi-serie (SVG propio).
 *
 * Reglas de dataviz: líneas de 2 px, grilla hairline, un solo eje Y desde 0,
 * leyenda siempre presente con ≥ 2 series y etiqueta directa al final de cada
 * línea (se omite si choca con otra). Crosshair que se ajusta al bucket más
 * cercano y tooltip con TODAS las series en ese instante; lo mismo con el
 * teclado (flechas). El área sólo se pinta con una sola serie.
 */

import { type KeyboardEvent, type PointerEvent, useMemo, useState } from 'react';
import { formatClock, formatDateTime } from '../../format';
import { useElementWidth } from '../../hooks/motion';
import type { SeriesPoint } from '../../metrics';
import { linear, linePath, nearestIndex, niceTicks, spacedTicks, timeTicks, typicalStep } from './scale';

export interface ChartSeries {
  id: string;
  label: string;
  color: string;
  points: readonly SeriesPoint[];
}

interface LineChartProps {
  series: readonly ChartSeries[];
  formatValue: (value: number) => string;
  /** Formato corto para los ticks del eje Y. */
  formatTick?: (value: number) => string;
  height?: number;
  ariaLabel: string;
}

const MARGIN = { top: 14, right: 68, bottom: 26, left: 52 };

export function LineChart({ series, formatValue, formatTick, height = 260, ariaLabel }: LineChartProps) {
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const visible = useMemo(() => series.filter((entry) => !hidden.has(entry.id)), [series, hidden]);

  const model = useMemo(() => {
    const times = Array.from(new Set(visible.flatMap((entry) => entry.points.map((p) => p.time)))).sort(
      (a, b) => a - b,
    );
    const maxValue = Math.max(0, ...visible.flatMap((entry) => entry.points.map((p) => p.value)));
    const ticks = niceTicks(maxValue || 1);
    const start = times[0] ?? 0;
    const end = times[times.length - 1] ?? 1;
    const innerWidth = Math.max(40, width - MARGIN.left - MARGIN.right);
    const innerHeight = height - MARGIN.top - MARGIN.bottom;
    const x = linear([start, end === start ? start + 1 : end], [MARGIN.left, MARGIN.left + innerWidth]);
    const y = linear([0, ticks[ticks.length - 1]], [MARGIN.top + innerHeight, MARGIN.top]);
    const step = typicalStep(times);
    const lines = visible.map((entry) => {
      const projected = entry.points.map((p) => ({ x: x(p.time), y: y(p.value), time: p.time }));
      return { entry, projected, path: linePath(projected, step) };
    });
    return { times, ticks, x, y, lines, start, end, innerHeight };
  }, [visible, width, height]);

  const endLabels = useMemo(() => {
    if (model.lines.length > 4) {
      return [];
    }
    const candidates = model.lines
      .filter((line) => line.projected.length > 0)
      .map((line) => ({ line, y: line.projected[line.projected.length - 1].y }))
      .sort((a, b) => a.y - b.y);
    const placed: typeof candidates = [];
    for (const candidate of candidates) {
      if (placed.every((other) => Math.abs(other.y - candidate.y) >= 14)) {
        placed.push(candidate);
      }
    }
    return placed;
  }, [model.lines]);

  const hoverTime = hoverIndex !== null ? model.times[hoverIndex] : undefined;

  const onPointerMove = (event: PointerEvent<SVGRectElement>) => {
    const bounds = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (bounds === undefined || model.times.length === 0) {
      return;
    }
    const pointerX = event.clientX - bounds.left;
    const projectedTimes = model.times.map((time) => model.x(time));
    setHoverIndex(nearestIndex(projectedTimes, pointerX));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (model.times.length === 0) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 1 : -1;
      setHoverIndex((current) => {
        const base = current ?? (delta > 0 ? -1 : model.times.length);
        return Math.min(model.times.length - 1, Math.max(0, base + delta));
      });
    } else if (event.key === 'Escape') {
      setHoverIndex(null);
    }
  };

  const toggle = (id: string) =>
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else if (series.length - next.size > 1) next.add(id);
      return next;
    });

  const tickFormat = formatTick ?? formatValue;
  const single = model.lines.length === 1;
  const baseY = MARGIN.top + model.innerHeight;

  return (
    <div className="chart-wrap">
      <div
        ref={ref}
        className={`chart${hoverIndex !== null ? ' is-focused' : ''}`}
        tabIndex={0}
        role="img"
        aria-label={ariaLabel}
        onKeyDown={onKeyDown}
        onBlur={() => setHoverIndex(null)}
      >
        <svg width={width} height={height} aria-hidden="true">
          <defs>
            {model.lines.map(({ entry }) => (
              <linearGradient key={entry.id} id={`area-${entry.id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style={{ stopColor: entry.color, stopOpacity: 1 }} />
                <stop offset="1" style={{ stopColor: entry.color, stopOpacity: 0 }} />
              </linearGradient>
            ))}
          </defs>

          {model.ticks.map((tick) => (
            <g key={tick}>
              <line
                className={tick === 0 ? 'baseline' : 'gridline'}
                x1={MARGIN.left}
                x2={width - MARGIN.right}
                y1={model.y(tick)}
                y2={model.y(tick)}
              />
              <text className="tick" x={MARGIN.left - 8} y={model.y(tick)} dy="0.32em" textAnchor="end">
                {tickFormat(tick)}
              </text>
            </g>
          ))}

          {model.times.length > 1
            ? spacedTicks(timeTicks(model.start, model.end, width < 520 ? 3 : 5), model.x, 64).map((tick, index, all) => (
                <text
                  key={tick}
                  className="tick"
                  x={model.x(tick)}
                  y={height - 6}
                  textAnchor={index === 0 ? 'start' : index === all.length - 1 ? 'end' : 'middle'}
                >
                  {formatClock(tick)}
                </text>
              ))
            : null}

          {single && model.lines[0].projected.length > 1 ? (
            <path
              className="series-area"
              fill={`url(#area-${model.lines[0].entry.id})`}
              d={`${model.lines[0].path}L${model.lines[0].projected[model.lines[0].projected.length - 1].x.toFixed(1)},${baseY}L${model.lines[0].projected[0].x.toFixed(1)},${baseY}Z`}
            />
          ) : null}

          {model.lines.map(({ entry, path }, index) => (
            <path
              key={entry.id}
              className="series-line"
              d={path}
              pathLength={1}
              style={{ stroke: entry.color, ['--i' as string]: index }}
            />
          ))}

          {endLabels.map(({ line, y }) => {
            const last = line.projected[line.projected.length - 1];
            return (
              <g key={line.entry.id}>
                <circle className="end-dot" cx={last.x} cy={last.y} r={4} style={{ fill: line.entry.color }} />
                <text className="end-label" x={last.x + 10} y={y} dy="0.32em">
                  {line.entry.label}
                </text>
              </g>
            );
          })}

          {hoverTime !== undefined ? (
            <g>
              <line
                className="crosshair"
                x1={model.x(hoverTime)}
                x2={model.x(hoverTime)}
                y1={MARGIN.top}
                y2={baseY}
              />
              {model.lines.map(({ entry }) => {
                const point = entry.points.find((p) => p.time === hoverTime);
                return point !== undefined ? (
                  <circle
                    key={entry.id}
                    className="hover-dot"
                    cx={model.x(hoverTime)}
                    cy={model.y(point.value)}
                    r={4.5}
                    style={{ fill: entry.color }}
                  />
                ) : null;
              })}
            </g>
          ) : null}

          <rect
            className="hit"
            x={MARGIN.left}
            y={MARGIN.top}
            width={Math.max(0, width - MARGIN.left)}
            height={model.innerHeight}
            onPointerMove={onPointerMove}
            onPointerLeave={() => setHoverIndex(null)}
          />
        </svg>

        {hoverTime !== undefined ? (
          <div
            className={`tooltip tooltip-side${model.x(hoverTime) > width - 220 ? ' is-left' : ''}`}
            role="status"
            style={{ left: model.x(hoverTime), top: MARGIN.top + 8 }}
          >
            <div className="tooltip-title">{formatDateTime(hoverTime)}</div>
            {model.lines.map(({ entry }) => {
              const point = entry.points.find((p) => p.time === hoverTime);
              return (
                <div className="tooltip-row" key={entry.id}>
                  <i className="line-key" style={{ background: entry.color }} />
                  <span>{entry.label}</span>
                  <strong className="tabular">{point !== undefined ? formatValue(point.value) : '—'}</strong>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      {series.length > 1 ? (
        <div className="legend" aria-label="Series">
          {series.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-pressed={!hidden.has(entry.id)}
              onClick={() => toggle(entry.id)}
              title={hidden.has(entry.id) ? `Mostrar ${entry.label}` : `Ocultar ${entry.label}`}
            >
              <i className="line-key" style={{ background: entry.color }} />
              {entry.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
