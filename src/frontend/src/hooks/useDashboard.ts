/**
 * Cargadores de datos compartidos por las vistas.
 *
 * Todas las lecturas se repiten cada `REFRESH_MS` con la pestaña visible y se
 * descartan al cambiar de aplicación (`resetKey`).
 */

import { idsByName, groupByMetric, type SeriesPoint } from '../metrics';
import { type AlertsQueryParams, getAlerts, getMetrics, getMetricTypes, getProbes, type ReadContext } from '../services/api';
import type { Alert, MetricTypeInfo, ProbeRun } from '../services/types';
import { buildWindow, type MetricsWindow, type WindowPreset } from '../services/window';
import { useApi, type ApiState } from './useApi';
import type { ApiError } from '../services/api';

export const REFRESH_MS = 30_000;

export interface ViewProps {
  ctx: ReadContext;
  preset: WindowPreset;
  onSessionError: (error: ApiError) => void;
}

export interface MetricSeries {
  types: MetricTypeInfo[];
  window: MetricsWindow;
  /** Serie por nombre de métrica (`TTFB`, `FCP`…), ordenada por tiempo. */
  byName: Map<string, SeriesPoint[]>;
}

export function useMetricSeries({ ctx, preset, onSessionError }: ViewProps): ApiState<MetricSeries> {
  return useApi(
    async () => {
      const window = buildWindow(preset);
      const [types, rows] = await Promise.all([getMetricTypes(ctx), getMetrics(ctx, window)]);
      const grouped = groupByMetric(rows);
      const byName = new Map<string, SeriesPoint[]>();
      for (const [name, id] of idsByName(types)) {
        const points = grouped.get(id);
        if (points !== undefined && points.length > 0) byName.set(name, points);
      }
      return { types, window, byName };
    },
    [ctx.token, ctx.appId, preset],
    { onSessionError, refreshMs: REFRESH_MS, resetKey: ctx.appId },
  );
}

export function useProbes({ ctx, onSessionError }: Omit<ViewProps, 'preset'>, limit = 120): ApiState<ProbeRun[]> {
  return useApi(() => getProbes(ctx, limit), [ctx.token, ctx.appId, limit], {
    onSessionError,
    refreshMs: REFRESH_MS,
    resetKey: ctx.appId,
  });
}

export function useAlerts(
  { ctx, onSessionError }: Omit<ViewProps, 'preset'>,
  params: { hours: number; status?: AlertsQueryParams['status']; limit?: number },
): ApiState<Alert[]> {
  return useApi(
    () => {
      const end = new Date();
      const start = new Date(end.getTime() - params.hours * 3_600_000);
      return getAlerts(ctx, {
        start: start.toISOString(),
        end: end.toISOString(),
        limit: params.limit ?? 100,
        status: params.status,
      });
    },
    [ctx.token, ctx.appId, params.hours, params.status, params.limit],
    { onSessionError, refreshMs: REFRESH_MS, resetKey: ctx.appId },
  );
}

/**
 * Columnas del heatmap: la grilla de buckets de la ventana alineada a epoch
 * (como agrupa la API). Si algún dato no cae en la grilla se usan los
 * instantes reales, para no perder puntos.
 */
export function bucketColumns(window: MetricsWindow, series: Iterable<readonly SeriesPoint[]>): number[] {
  const step = window.bucketSeconds * 1000;
  const start = Math.floor(Date.parse(window.start) / step) * step;
  const end = Date.parse(window.end);
  const grid: number[] = [];
  for (let time = start; time <= end; time += step) grid.push(time);
  const gridSet = new Set(grid);
  const seen = new Set<number>();
  for (const points of series) for (const point of points) seen.add(point.time);
  if ([...seen].every((time) => gridSet.has(time))) return grid;
  return [...seen].sort((a, b) => a - b);
}
