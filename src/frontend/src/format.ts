/**
 * Formateo de números y fechas para la UI (castellano, sin dependencias).
 */

import type { MetricUnit } from './metrics';

const clockFormatter = new Intl.DateTimeFormat('es-AR', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const dateTimeFormatter = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const integerFormatter = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const decimalFormatter = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });

/** Valor numérico legible; `—` cuando no es un número finito. */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return '—';
  }
  return Math.abs(value) >= 100 ? integerFormatter.format(value) : decimalFormatter.format(value);
}

/** Milisegundos: `184 ms` por debajo del segundo, `1,24 s` desde ahí. */
export function formatMs(value: number): string {
  if (!Number.isFinite(value)) {
    return '—';
  }
  if (Math.abs(value) < 1000) {
    return `${integerFormatter.format(value)} ms`;
  }
  const seconds = value / 1000;
  const digits = Math.abs(seconds) < 10 ? 2 : 1;
  return `${seconds.toLocaleString('es-AR', { maximumFractionDigits: digits, minimumFractionDigits: digits })} s`;
}

/** Razón 0..1 como porcentaje: `99,82 %`. */
export function formatPercent(ratio: number): string {
  if (!Number.isFinite(ratio)) {
    return '—';
  }
  const percent = ratio * 100;
  const digits = percent >= 99.995 || percent === 0 ? 0 : 2;
  return `${percent.toLocaleString('es-AR', { maximumFractionDigits: digits, minimumFractionDigits: digits })} %`;
}

/** Valor según la unidad de la métrica. */
export function formatMetric(value: number | null, unit: MetricUnit): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  if (unit === 'ms') return formatMs(value);
  if (unit === 'ratio') return formatPercent(value);
  return formatNumber(value);
}

/** Hora (`HH:MM`); cae al ISO crudo si no se puede parsear. */
export function formatClock(timestamp: string | number): string {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? String(timestamp) : clockFormatter.format(date);
}

/** Fecha y hora (`dd/mm HH:MM`); cae al ISO crudo si no se puede parsear. */
export function formatDateTime(timestamp: string | number): string {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? String(timestamp) : dateTimeFormatter.format(date);
}

/** Tiempo relativo corto: `hace 3 min`, `hace 2 h`, `hace 4 d`. */
export function formatRelative(timestamp: string | number, now: number = Date.now()): string {
  const time = new Date(timestamp).getTime();
  if (Number.isNaN(time)) {
    return String(timestamp);
  }
  const seconds = Math.max(0, Math.round((now - time) / 1000));
  if (seconds < 45) return 'recién';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `hace ${hours} h`;
  return `hace ${Math.round(hours / 24)} d`;
}
