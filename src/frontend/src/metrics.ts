/**
 * Catálogo de presentación de las métricas.
 *
 * El color sigue a la entidad, nunca a su posición (dataviz): TTFB siempre es
 * la serie 1, FCP la 2 y XHR la 3, en todas las vistas. Las tres pasan el
 * validador de paleta sobre la superficie oscura del panel (`#10161e`).
 */

import type { MetricAggregate, MetricTypeInfo } from './services/types';

export type MetricUnit = 'ms' | 'count' | 'ratio';

export interface MetricMeta {
  /** Nombre canónico del catálogo (`metric_type.name`). */
  name: string;
  /** Sigla corta para leyendas y ejes. */
  short: string;
  /** Nombre en castellano para títulos. */
  label: string;
  unit: MetricUnit;
  /** Variable CSS del color de serie (sólo métricas graficadas como serie). */
  color: string;
  /** Qué mide, en una línea. */
  hint: string;
}

const KNOWN: Record<string, Omit<MetricMeta, 'name'>> = {
  TTFB: {
    short: 'TTFB',
    label: 'Tiempo al primer byte',
    unit: 'ms',
    color: 'var(--series-1)',
    hint: 'Cuánto tarda el servidor en empezar a responder.',
  },
  FCP: {
    short: 'FCP',
    label: 'Primer contenido visible',
    unit: 'ms',
    color: 'var(--series-2)',
    hint: 'Cuándo el usuario ve el primer contenido de la página.',
  },
  XHR_LATENCY: {
    short: 'XHR',
    label: 'Latencia de llamadas',
    unit: 'ms',
    color: 'var(--series-3)',
    hint: 'Duración de las llamadas fetch/XHR desde el navegador.',
  },
  JS_EXCEPTION_RATE: {
    short: 'Errores JS',
    label: 'Errores de JavaScript',
    unit: 'count',
    color: 'var(--series-neutral)',
    hint: 'Excepciones no manejadas por evento.',
  },
  RAGE_CLICK: {
    short: 'Rage clicks',
    label: 'Clics de frustración',
    unit: 'count',
    color: 'var(--series-neutral)',
    hint: 'Ráfagas de clics sobre el mismo elemento.',
  },
  AVAILABILITY: {
    short: 'Uptime',
    label: 'Disponibilidad',
    unit: 'ratio',
    color: 'var(--status-good)',
    hint: 'Corridas de la sonda que respondieron bien.',
  },
};

/** Orden fijo de las series de latencia (define su color). */
export const LATENCY_METRICS = ['TTFB', 'FCP', 'XHR_LATENCY'] as const;

/** Orden de filas del heatmap. */
export const HEATMAP_ORDER = ['TTFB', 'FCP', 'XHR_LATENCY', 'JS_EXCEPTION_RATE', 'RAGE_CLICK', 'AVAILABILITY'];

export function metricMeta(name: string): MetricMeta {
  const known = KNOWN[name];
  if (known !== undefined) {
    return { name, ...known };
  }
  return {
    name,
    short: name,
    label: name,
    unit: 'count',
    color: 'var(--series-neutral)',
    hint: '',
  };
}

/** Índice `name → metric_type_id` a partir del catálogo de la API. */
export function idsByName(types: readonly MetricTypeInfo[]): Map<string, number> {
  return new Map(types.map((type) => [type.name, type.metric_type_id]));
}

export interface SeriesPoint {
  /** Epoch ms del inicio del bucket. */
  time: number;
  value: number;
  sessions: number;
}

/** Agrupa filas de `/metrics/query` por `metric_type_id`, ordenadas por tiempo. */
export function groupByMetric(rows: readonly MetricAggregate[]): Map<number, SeriesPoint[]> {
  const grouped = new Map<number, SeriesPoint[]>();
  for (const row of rows) {
    const time = Date.parse(row.timestamp);
    if (!Number.isFinite(time) || !Number.isFinite(row.value)) {
      continue;
    }
    const list = grouped.get(row.metric_type_id) ?? [];
    list.push({ time, value: row.value, sessions: row.session_count });
    grouped.set(row.metric_type_id, list);
  }
  for (const list of grouped.values()) {
    list.sort((a, b) => a.time - b.time);
  }
  return grouped;
}

/** Promedio de la ventana ponderado por sesiones (cae al simple si no hay). */
export function windowAverage(points: readonly SeriesPoint[]): number | null {
  if (points.length === 0) {
    return null;
  }
  const weight = points.reduce((sum, point) => sum + Math.max(point.sessions, 0), 0);
  if (weight > 0) {
    return points.reduce((sum, point) => sum + point.value * Math.max(point.sessions, 0), 0) / weight;
  }
  return points.reduce((sum, point) => sum + point.value, 0) / points.length;
}
