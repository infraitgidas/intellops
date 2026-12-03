/** Alertas: filtro por estado del envío y por ventana (24 h / 7 días). */

import { useState } from 'react';
import { AlertList } from '../components/AlertList';
import { Empty, Panel } from '../components/Panel';
import { Segmented } from '../components/Segmented';
import { useAlerts, type ViewProps } from '../hooks/useDashboard';
import type { AlertStatus } from '../services/types';

type StatusFilter = 'all' | AlertStatus;
type Range = '24' | '168';

const STATUS_OPTIONS = [
  { value: 'all', label: 'Todas' },
  { value: 'pending', label: 'Pendientes' },
  { value: 'sent', label: 'Enviadas' },
  { value: 'failed', label: 'Fallidas' },
] as const;

const RANGE_OPTIONS = [
  { value: '24', label: '24 h' },
  { value: '168', label: '7 días' },
] as const;

export function AlertsView(props: ViewProps) {
  const [status, setStatus] = useState<StatusFilter>('all');
  const [range, setRange] = useState<Range>('24');
  const alerts = useAlerts(props, {
    hours: Number(range),
    status: status === 'all' ? undefined : status,
    limit: 200,
  });

  return (
    <div className="view">
      <div className="toolbar">
        <Segmented label="Estado del envío" options={STATUS_OPTIONS} value={status} onChange={setStatus} />
        <Segmented label="Período" options={RANGE_OPTIONS} value={range} onChange={setRange} />
      </div>
      <Panel
        title="Alertas"
        subtitle="Anomalías detectadas por el motor de IA y su notificación"
        state={alerts}
        loadingHeight={300}
      >
        {(data) =>
          data.length === 0 ? (
            <Empty icon="check" title="No hay alertas con estos filtros">
              Cuando el motor detecte una anomalía, la alerta aparece acá con su severidad y el estado del envío.
            </Empty>
          ) : (
            <AlertList alerts={data} />
          )
        }
      </Panel>
    </div>
  );
}
