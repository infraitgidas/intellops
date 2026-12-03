/** Lista de alertas: severidad en el borde + badge, estado del envío y hora. */

import { formatDateTime, formatRelative } from '../format';
import type { Alert } from '../services/types';
import { AlertStatusBadge, SEVERITY, SeverityBadge } from './Badges';

export function AlertList({ alerts }: { alerts: readonly Alert[] }) {
  return (
    <ul className="alerts" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {alerts.map((alert, index) => (
        <li
          key={alert.alert_id}
          className="alert-item"
          style={{
            ['--sev-color' as string]: (SEVERITY[alert.severity] ?? SEVERITY.low).color,
            ['--i' as string]: Math.min(index, 12),
          }}
        >
          <SeverityBadge severity={alert.severity} />
          <div>
            <p>{alert.message}</p>
            <div className="alert-meta">
              <AlertStatusBadge status={alert.status} />
              {alert.channel !== null ? <span>Canal: {alert.channel}</span> : null}
              {alert.sent_at !== null ? <span>Enviada {formatDateTime(alert.sent_at)}</span> : null}
            </div>
          </div>
          <time className="alert-time tabular" dateTime={alert.created_at} title={formatDateTime(alert.created_at)}>
            {formatRelative(alert.created_at)}
          </time>
        </li>
      ))}
    </ul>
  );
}
