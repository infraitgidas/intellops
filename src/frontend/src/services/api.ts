/**
 * Cliente HTTP único del panel.
 *
 * El panel se autentica con el usuario: `POST /auth/login` devuelve un JWT y
 * las lecturas viajan con `Authorization: Bearer` + el `application_id` elegido
 * (read path dual de la API, panel v2). La API key queda sólo para la ingesta.
 * Cualquier fallo se normaliza a `ApiError` para que las vistas no hagan
 * `try/catch` sueltos ni dependan del shape crudo de FastAPI.
 */

import type {
  Alert,
  AlertStatus,
  Application,
  AuthResponse,
  MetricAggregate,
  MetricTypeInfo,
  ProbeRun,
  UserRead,
} from './types';

/** Base de la API; en producción el build usa `/api` (nginx, mismo origen). */
export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000'
).replace(/\/+$/, '');

export interface ApiErrorInit {
  /** Código HTTP; 0 cuando la request no llegó a la API (red). */
  status: number;
  /** Código del contrato (`invalid_token`) o `http_<status>`/`network_error`. */
  code: string;
  /** Mensaje legible. */
  message: string;
}

/** Error normalizado de la API: status HTTP + código del contrato + mensaje. */
export class ApiError extends Error {
  readonly status: number;

  readonly code: string;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

/** La sesión dejó de servir: token vencido/inválido o usuario desactivado. */
export function isSessionError(error: ApiError): boolean {
  return error.status === 401 || error.code === 'user_inactive';
}

/** Cualquier `throw` desconocido se convierte en `ApiError` (sin `any`). */
export function toApiError(error: unknown): ApiError {
  if (isApiError(error)) {
    return error;
  }
  if (error instanceof Error) {
    return new ApiError({ status: 0, code: 'network_error', message: error.message });
  }
  return new ApiError({
    status: 0,
    code: 'unknown_error',
    message: 'Error inesperado al consultar la API.',
  });
}

/** Credenciales de lectura: el token del usuario y la aplicación elegida. */
export interface ReadContext {
  token: string;
  appId: string;
}

export interface MetricsQueryParams {
  /** Inicio de la ventana (ISO 8601 UTC). */
  start: string;
  /** Fin de la ventana (ISO 8601 UTC). */
  end: string;
  /** Tamaño del bucket en segundos (el contrato exige ≥ 60). */
  bucketSeconds: number;
  /** Filtro opcional por `metric_type_id`. */
  metricTypeId?: number;
}

export interface AlertsQueryParams {
  start?: string;
  end?: string;
  limit?: number;
  status?: AlertStatus;
}

/** `POST /auth/login` → JWT del usuario. */
export function login(email: string, password: string): Promise<AuthResponse> {
  return request<AuthResponse>('/auth/login', {
    method: 'POST',
    body: { email, password },
  });
}

/** `POST /auth/logout`: best effort, el token igual se descarta en el cliente. */
export async function logout(token: string): Promise<void> {
  try {
    await request<unknown>('/auth/logout', { method: 'POST', token, expectBody: false });
  } catch {
    // el logout local no depende de la API
  }
}

/** `GET /users/{id}` — nombre y email del usuario de la sesión. */
export function getUser(token: string, userId: string): Promise<UserRead> {
  return request<UserRead>(`/users/${encodeURIComponent(userId)}`, { token });
}

/** `GET /applications` — aplicaciones que el usuario puede leer. */
export function getApplications(token: string): Promise<Application[]> {
  return request<Application[]>('/applications', { token });
}

/** `GET /metrics/list` — catálogo de `metric_type` de la plataforma. */
export function getMetricTypes(ctx: ReadContext): Promise<MetricTypeInfo[]> {
  return request<MetricTypeInfo[]>('/metrics/list', readOptions(ctx));
}

/** `GET /metrics/query` — AVG por bucket, orden bucket ascendente. */
export function getMetrics(ctx: ReadContext, params: MetricsQueryParams): Promise<MetricAggregate[]> {
  const query: Record<string, string> = {
    start: params.start,
    end: params.end,
    bucket_seconds: String(params.bucketSeconds),
  };
  if (params.metricTypeId !== undefined) {
    query.metric_type = String(params.metricTypeId);
  }
  return request<MetricAggregate[]>('/metrics/query', readOptions(ctx, query));
}

/** `GET /metrics/probes?limit=1..500` — corridas de la sonda, más nueva primero. */
export function getProbes(ctx: ReadContext, limit: number): Promise<ProbeRun[]> {
  return request<ProbeRun[]>('/metrics/probes', readOptions(ctx, { limit: String(limit) }));
}

/** `GET /alerts` — alertas de la ventana, más nueva primero. */
export function getAlerts(ctx: ReadContext, params: AlertsQueryParams = {}): Promise<Alert[]> {
  const query: Record<string, string> = {};
  if (params.start !== undefined) query.start = params.start;
  if (params.end !== undefined) query.end = params.end;
  if (params.limit !== undefined) query.limit = String(params.limit);
  if (params.status !== undefined) query.status = params.status;
  return request<Alert[]>('/alerts', readOptions(ctx, query));
}

interface RequestOptions {
  method?: 'GET' | 'POST';
  token?: string;
  query?: Record<string, string>;
  body?: unknown;
  /** `false` para respuestas 204 sin cuerpo. */
  expectBody?: boolean;
}

function readOptions(ctx: ReadContext, query: Record<string, string> = {}): RequestOptions {
  return { token: ctx.token, query: { application_id: ctx.appId, ...query } };
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.token !== undefined) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const search =
    options.query !== undefined && Object.keys(options.query).length > 0
      ? `?${new URLSearchParams(options.query).toString()}`
      : '';

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}${search}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError({
      status: 0,
      code: 'network_error',
      message: 'No se pudo conectar con la API.',
    });
  }

  if (!response.ok) {
    throw buildApiError(response.status, await readBody(response));
  }
  if (options.expectBody === false) {
    return undefined as T;
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError({
      status: response.status,
      code: 'invalid_response',
      message: 'La API devolvió una respuesta ilegible.',
    });
  }
}

async function readBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Traduce el body de error: `{error:{code,message}}` (ADR-09) o `{detail}`. */
function buildApiError(status: number, body: unknown): ApiError {
  const fallbackCode = `http_${status}`;
  const fallbackMessage = defaultMessageFor(status);

  if (!isRecord(body)) {
    return new ApiError({ status, code: fallbackCode, message: fallbackMessage });
  }

  const code = readString(body['error'], 'code');
  const message = readString(body['error'], 'message');
  if (code !== null || message !== null) {
    return new ApiError({
      status,
      code: code ?? fallbackCode,
      message: message ?? fallbackMessage,
    });
  }

  const detail = body['detail'];
  if (typeof detail === 'string' && detail.length > 0) {
    return new ApiError({ status, code: fallbackCode, message: detail });
  }
  // 422 de validación de FastAPI: `detail` es una lista de `{msg}`.
  if (Array.isArray(detail)) {
    const messages = detail.map((item) => readString(item, 'msg')).filter((msg): msg is string => msg !== null);
    if (messages.length > 0) {
      return new ApiError({ status, code: fallbackCode, message: messages.join('; ') });
    }
  }
  return new ApiError({ status, code: fallbackCode, message: fallbackMessage });
}

function defaultMessageFor(status: number): string {
  if (status === 401) return 'La sesión no es válida o venció.';
  if (status === 403) return 'No tenés permiso para ver esto.';
  if (status === 404) return 'No se encontró el recurso.';
  if (status === 422) return 'La consulta tiene parámetros inválidos.';
  if (status >= 500) return 'La API tuvo un error interno.';
  return `La API respondió ${status}.`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown, key: string): string | null {
  if (!isRecord(value)) {
    return null;
  }
  const field = value[key];
  return typeof field === 'string' && field.length > 0 ? field : null;
}
