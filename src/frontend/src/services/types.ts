/**
 * Espejo TypeScript de los contratos que consume el panel.
 *
 * Los shapes replican los schemas de `src/api/presentation/schemas/*` tal como
 * los expone la API. No se inventan campos que el contrato no publica.
 */

/** Fila agregada de `GET /metrics/query`: `value` es el AVG del bucket. */
export interface MetricAggregate {
  application_id: string;
  metric_type_id: number;
  /** Inicio del bucket, ISO 8601 UTC. */
  timestamp: string;
  /** AVG(value) del bucket. */
  value: number;
  /** COUNT(DISTINCT session_id) del bucket. */
  session_count: number;
}

/** Entrada del catálogo `GET /metrics/list` (OAS-13). */
export interface MetricTypeInfo {
  metric_type_id: number;
  name: string;
  description?: string | null;
}

/** Corrida de la sonda HTTP de `GET /metrics/probes` (B.13/T6). */
export interface ProbeRun {
  timestamp: string;
  target: string | null;
  http_status: number | null;
  outcome: string | null;
  latency_ms: number | null;
  available: boolean;
}

export type AlertSeverity = 'low' | 'medium' | 'high' | 'critical';
export type AlertStatus = 'pending' | 'sent' | 'failed';

/** Alerta de `GET /alerts` (ISS-B-03). */
export interface Alert {
  alert_id: string;
  application_id: string;
  anomaly_id: string | null;
  severity: AlertSeverity;
  message: string;
  status: string;
  channel: string | null;
  created_at: string;
  sent_at: string | null;
}

/** Aplicación de `GET /applications` (sin hash de key, ADR-16). */
export interface Application {
  app_id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
}

/** Respuesta de `POST /auth/login` (AUTH-1). */
export interface AuthResponse {
  access_token: string;
  token_type: 'bearer';
  expires_in: number;
}

/** Usuario de `GET /users/{id}` (sin password_hash, SEC-4). */
export interface UserRead {
  user_id: string;
  name: string;
  email: string;
  role_id: number;
  is_active: boolean;
}
