/** Latencias: gráfico multi-serie con vista de tabla y resumen por métrica. */

import { useState } from 'react';
import { LineChart } from '../components/charts/LineChart';
import { Panel } from '../components/Panel';
import { Segmented } from '../components/Segmented';
import { formatDateTime, formatMs } from '../format';
import { useMetricSeries, type ViewProps } from '../hooks/useDashboard';
import { metricMeta, windowAverage } from '../metrics';
import { WINDOW_PRESETS } from '../services/window';
import { formatMsTick, latencySeries, NoMetrics } from './shared';

type Mode = 'chart' | 'table';

const MODES = [
  { value: 'chart', label: 'Gráfico' },
  { value: 'table', label: 'Tabla' },
] as const;

export function LatencyView(props: ViewProps) {
  const metrics = useMetricSeries(props);
  const [mode, setMode] = useState<Mode>('chart');
  const windowLabel = WINDOW_PRESETS[props.preset].label;

  return (
    <div className="view">
      <Panel
        title="TTFB, FCP y XHR"
        subtitle={`Promedio por bucket de ${WINDOW_PRESETS[props.preset].bucketSeconds / 60} min · últimas ${windowLabel}`}
        actions={<Segmented label="Modo de visualización" options={MODES} value={mode} onChange={setMode} />}
        state={metrics}
        loadingHeight={340}
      >
        {(data) => {
          const series = latencySeries(data);
          if (series.length === 0) return <NoMetrics />;
          if (mode === 'table') {
            const times = Array.from(new Set(series.flatMap((s) => s.points.map((p) => p.time)))).sort(
              (a, b) => b - a,
            );
            return (
              <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
                <table>
                  <caption className="sr-only">Latencias por bucket</caption>
                  <thead>
                    <tr>
                      <th scope="col">Bucket</th>
                      {series.map((s) => (
                        <th scope="col" className="num" key={s.id}>
                          {s.label}
                        </th>
                      ))}
                      <th scope="col" className="num">
                        Sesiones
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {times.map((time, index) => {
                      const sessions = Math.max(
                        0,
                        ...series.map((s) => s.points.find((p) => p.time === time)?.sessions ?? 0),
                      );
                      return (
                        <tr key={time} style={{ ['--i' as string]: Math.min(index, 15) }}>
                          <td className="tabular">{formatDateTime(time)}</td>
                          {series.map((s) => {
                            const point = s.points.find((p) => p.time === time);
                            return (
                              <td className="num" key={s.id}>
                                {point !== undefined ? formatMs(point.value) : '—'}
                              </td>
                            );
                          })}
                          <td className="num">{sessions}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          }
          return (
            <LineChart
              series={series}
              height={340}
              formatValue={formatMs}
              formatTick={formatMsTick}
              ariaLabel={`Latencias de las últimas ${windowLabel}. Usá las flechas para recorrer los valores.`}
            />
          );
        }}
      </Panel>

      <Panel title="Resumen por métrica" subtitle={`Ventana de ${windowLabel}`} state={metrics} loadingHeight={140} index={1}>
        {(data) => {
          const series = latencySeries(data);
          if (series.length === 0) return <NoMetrics />;
          return (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Métrica</th>
                    <th scope="col" className="num">
                      Promedio
                    </th>
                    <th scope="col" className="num">
                      Último
                    </th>
                    <th scope="col" className="num">
                      Máximo
                    </th>
                    <th scope="col" className="num">
                      Buckets
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {series.map((s, index) => {
                    const meta = metricMeta(s.id);
                    const values = s.points.map((p) => p.value);
                    return (
                      <tr key={s.id} style={{ ['--i' as string]: index }}>
                        <td>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                            <i className="line-key" style={{ background: s.color }} />
                            <span>
                              {meta.label} <span className="muted">({meta.short})</span>
                            </span>
                          </span>
                        </td>
                        <td className="num">{formatMs(windowAverage(s.points) ?? Number.NaN)}</td>
                        <td className="num">{formatMs(values[values.length - 1])}</td>
                        <td className="num">{formatMs(Math.max(...values))}</td>
                        <td className="num">{values.length}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        }}
      </Panel>
    </div>
  );
}
