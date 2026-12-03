/** Mapa de calor: todas las métricas UX en la misma línea de tiempo. */

import { HEAT_GRADIENT, Heatmap, type HeatmapRow } from '../components/charts/Heatmap';
import { Panel } from '../components/Panel';
import { formatMetric } from '../format';
import { bucketColumns, useMetricSeries, type ViewProps } from '../hooks/useDashboard';
import { HEATMAP_ORDER, metricMeta } from '../metrics';
import { WINDOW_PRESETS } from '../services/window';
import { NoMetrics } from './shared';

export function HeatmapView(props: ViewProps) {
  const metrics = useMetricSeries(props);
  const windowLabel = WINDOW_PRESETS[props.preset].label;

  return (
    <div className="view">
      <Panel
        title="Mapa de calor UX"
        subtitle={`Cada fila se compara contra sí misma · últimas ${windowLabel}`}
        actions={
          <div className="heat-scale" aria-hidden="true">
            <span>bajo</span>
            <i style={{ background: HEAT_GRADIENT }} />
            <span>alto</span>
          </div>
        }
        state={metrics}
        loadingHeight={240}
      >
        {(data) => {
          const known = HEATMAP_ORDER.filter((name) => data.byName.has(name));
          const extra = [...data.byName.keys()].filter((name) => !HEATMAP_ORDER.includes(name)).sort();
          const names = [...known, ...extra];
          if (names.length === 0) return <NoMetrics />;
          const buckets = bucketColumns(
            data.window,
            names.map((name) => data.byName.get(name) ?? []),
          );
          const rows: HeatmapRow[] = names.map((name) => {
            const meta = metricMeta(name);
            const byTime = new Map((data.byName.get(name) ?? []).map((p) => [p.time, p.value]));
            return {
              id: name,
              label: meta.label,
              short: meta.short,
              values: buckets.map((time) => byTime.get(time) ?? null),
              format: (value) => formatMetric(value, meta.unit),
            };
          });
          return <Heatmap rows={rows} buckets={buckets} />;
        }}
      </Panel>
    </div>
  );
}
