/** Sonda HTTP: disponibilidad, franja de corridas y detalle. */

import { AvailabilityBadge } from '../components/Badges';
import { Empty, Panel } from '../components/Panel';
import { ProbeStrip, ProbeTable, uptimeRatio } from '../components/Probe';
import { formatMs, formatPercent, formatRelative } from '../format';
import { useCountUp } from '../hooks/motion';
import { useProbes, type ViewProps } from '../hooks/useDashboard';

const RUNS = 120;

function Uptime({ ratio }: { ratio: number | null }) {
  const value = useCountUp(ratio);
  return <strong className="tabular">{value === null ? '—' : formatPercent(value)}</strong>;
}

function NoRuns() {
  return (
    <Empty icon="probe" title="La sonda todavía no corrió">
      Configurá <code>PROBE_TARGET_URL</code> en <code>deploy/gidas/probe.env</code> y levantá el perfil{' '}
      <code>probe</code>.
    </Empty>
  );
}

export function ProbeView(props: ViewProps) {
  const probes = useProbes(props, RUNS);

  return (
    <div className="view">
      <Panel title="Disponibilidad" subtitle={`Últimas ${RUNS} corridas`} state={probes} loadingHeight={120}>
        {(runs) => {
          if (runs.length === 0) return <NoRuns />;
          const last = runs[0];
          const latencies = runs.flatMap((run) => (run.latency_ms !== null ? [run.latency_ms] : []));
          const avg = latencies.length > 0 ? latencies.reduce((a, b) => a + b, 0) / latencies.length : null;
          return (
            <>
              <div className="uptime" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
                <div className="uptime">
                  <Uptime ratio={uptimeRatio(runs)} />
                  <span className="muted">de corridas OK</span>
                </div>
                <div className="uptime" style={{ gap: 12 }}>
                  <AvailabilityBadge available={last.available} />
                  <span className="muted">
                    última {formatRelative(last.timestamp)}
                    {avg !== null ? ` · latencia media ${formatMs(avg)}` : ''}
                  </span>
                </div>
              </div>
              <ProbeStrip runs={runs} />
            </>
          );
        }}
      </Panel>

      <Panel title="Corridas" subtitle="La más nueva primero" state={probes} loadingHeight={280} index={1}>
        {(runs) => (runs.length === 0 ? <NoRuns /> : <ProbeTable runs={runs} limit={50} />)}
      </Panel>
    </div>
  );
}
