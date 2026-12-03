/** Piezas compartidas entre vistas: series de latencia y estados vacíos. */

import type { ChartSeries } from '../components/charts/LineChart';
import { Empty } from '../components/Panel';
import type { MetricSeries } from '../hooks/useDashboard';
import { LATENCY_METRICS, metricMeta } from '../metrics';

export function latencySeries(data: MetricSeries): ChartSeries[] {
  return LATENCY_METRICS.flatMap((name) => {
    const points = data.byName.get(name);
    if (points === undefined) return [];
    const meta = metricMeta(name);
    return [{ id: name, label: meta.short, color: meta.color, points }];
  });
}

/** Tick corto para ejes de milisegundos: `250 ms`, `1.5 s`. */
export function formatMsTick(value: number): string {
  if (value === 0) return '0';
  if (value >= 1000) return `${(value / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} s`;
  return `${Math.round(value)} ms`;
}

export function NoMetrics() {
  return (
    <Empty icon="chart" title="Sin métricas en esta ventana">
      La aplicación no envió eventos en este período. Probá con una ventana más larga o verificá que el agente RUM esté
      instalado en el sitio.
    </Empty>
  );
}
