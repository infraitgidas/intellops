/** Resumen: KPIs, latencias de la ventana, alertas recientes y la sonda. */

import { AlertList } from '../components/AlertList';
import { LineChart } from '../components/charts/LineChart';
import { Empty, Panel } from '../components/Panel';
import { ProbeStrip, uptimeRatio } from '../components/Probe';
import { StatTile } from '../components/StatTile';
import { formatMs, formatPercent } from '../format';
import { useAlerts, useMetricSeries, useProbes, type ViewProps } from '../hooks/useDashboard';
import { LATENCY_METRICS, metricMeta, windowAverage } from '../metrics';
import { WINDOW_PRESETS } from '../services/window';
import { formatMsTick, latencySeries, NoMetrics } from './shared';

export function OverviewView(props: ViewProps) {
  const metrics = useMetricSeries(props);
  const probes = useProbes(props, 60);
  const alerts = useAlerts(props, { hours: 24, limit: 5 });
  const windowLabel = WINDOW_PRESETS[props.preset].label;

  const metricData = metrics.status === 'loading' ? null : metrics.data;
  const probeData = probes.status === 'loading' ? null : probes.data;
  const uptime = probeData !== null ? uptimeRatio(probeData) : null;
  const availability = metricData?.byName.get('AVAILABILITY');

  return (
    <div className="view">
      <div className="stats">
        {LATENCY_METRICS.map((name, index) => {
          const meta = metricMeta(name);
          const points = metricData?.byName.get(name) ?? [];
          return (
            <StatTile
              key={name}
              index={index}
              label={meta.label}
              value={windowAverage(points)}
              format={formatMs}
              color={meta.color}
              sub={`${meta.short} · promedio ${windowLabel}`}
              points={points}
            />
          );
        })}
        <StatTile
          index={3}
          label="Disponibilidad"
          value={uptime}
          format={formatPercent}
          color="var(--status-good)"
          sub={probeData !== null ? `${probeData.length} corridas de la sonda` : 'Sonda HTTP'}
          points={availability}
          sparkDomain={[0, 1]}
        />
      </div>

      <div className="grid-2">
        <Panel
          title="Latencias"
          subtitle={`Promedio por bucket · últimas ${windowLabel}`}
          state={metrics}
          loadingHeight={260}
          index={1}
        >
          {(data) => {
            const series = latencySeries(data);
            return series.length === 0 ? (
              <NoMetrics />
            ) : (
              <LineChart
                series={series}
                formatValue={formatMs}
                formatTick={formatMsTick}
                ariaLabel={`Latencias de las últimas ${windowLabel}. Usá las flechas para recorrer los valores.`}
              />
            );
          }}
        </Panel>

        <Panel title="Alertas recientes" subtitle="Últimas 24 h" state={alerts} loadingHeight={260} index={2}>
          {(data) =>
            data.length === 0 ? (
              <Empty icon="check" title="Sin alertas">
                No hubo anomalías que notificar en las últimas 24 h.
              </Empty>
            ) : (
              <AlertList alerts={data} />
            )
          }
        </Panel>
      </div>

      <Panel
        title="Sonda HTTP"
        subtitle="Cada barra es una corrida; rojo = no respondió bien"
        state={probes}
        loadingHeight={70}
        index={3}
      >
        {(data) =>
          data.length === 0 ? (
            <Empty icon="probe" title="La sonda todavía no corrió">
              Configurá <code>PROBE_TARGET_URL</code> y levantá el perfil <code>probe</code>.
            </Empty>
          ) : (
            <ProbeStrip runs={data} />
          )
        }
      </Panel>
    </div>
  );
}
