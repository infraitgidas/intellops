/** Badges de estado: siempre ícono + texto, el color nunca va solo. */

import type { AlertSeverity } from '../services/types';
import { Icon, type IconName } from './Icon';

type Tone = 'good' | 'warning' | 'serious' | 'critical' | 'neutral';

interface BadgeSpec {
  tone: Tone;
  icon: IconName;
  label: string;
}

export const SEVERITY: Record<AlertSeverity, BadgeSpec & { color: string }> = {
  critical: { tone: 'critical', icon: 'warning', label: 'Crítica', color: 'var(--status-critical)' },
  high: { tone: 'serious', icon: 'warning', label: 'Alta', color: 'var(--status-serious)' },
  medium: { tone: 'warning', icon: 'info', label: 'Media', color: 'var(--status-warning)' },
  low: { tone: 'neutral', icon: 'info', label: 'Baja', color: 'var(--border-strong)' },
};

const STATUS: Record<string, BadgeSpec> = {
  sent: { tone: 'good', icon: 'send', label: 'Enviada' },
  pending: { tone: 'neutral', icon: 'clock', label: 'Pendiente' },
  failed: { tone: 'critical', icon: 'cross', label: 'Falló el envío' },
};

export function Badge({ tone, icon, label }: BadgeSpec) {
  return (
    <span className={`badge badge-${tone}`}>
      <Icon name={icon} size={12} />
      {label}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: AlertSeverity }) {
  const spec = SEVERITY[severity] ?? SEVERITY.low;
  return <Badge {...spec} />;
}

export function AlertStatusBadge({ status }: { status: string }) {
  const spec = STATUS[status] ?? { tone: 'neutral', icon: 'info', label: status };
  return <Badge {...spec} />;
}

export function AvailabilityBadge({ available }: { available: boolean }) {
  return available ? (
    <Badge tone="good" icon="check" label="Disponible" />
  ) : (
    <Badge tone="critical" icon="cross" label="Caído" />
  );
}
