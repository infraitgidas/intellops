import { vi } from 'vitest';
import type { Mock } from 'vitest';
import type { Alert, Application, MetricAggregate, MetricTypeInfo, ProbeRun, UserRead } from '../services/types';

/** Tipo de `fetch` que stubbean los tests (D5: `vi.stubGlobal`, sin MSW). */
export type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
export type FetchMock = Mock<FetchFn>;

type Handler = (url: URL, init?: RequestInit) => Response | Promise<Response>;

/** Router mínimo por path: cada endpoint del contrato tiene su handler. */
export interface ApiStubHandlers {
  login?: Handler;
  logout?: Handler;
  user?: Handler;
  applications?: Handler;
  types?: Handler;
  metrics?: Handler;
  probes?: Handler;
  alerts?: Handler;
}

/** Respuesta JSON falsa: sólo se usa `ok`, `status` y `json()`. */
export function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

/** Respuesta que nunca llega: mantiene la vista en estado de carga. */
export function neverResolves(): Promise<Response> {
  return new Promise<Response>(() => {
    // deliberadamente pendiente
  });
}

function pick(handlers: ApiStubHandlers, url: URL): Handler | undefined {
  const path = url.pathname;
  if (path.endsWith('/auth/login')) return handlers.login;
  if (path.endsWith('/auth/logout')) return handlers.logout ?? (() => jsonResponse(null, 204));
  if (/\/users\/[^/]+$/.test(path)) return handlers.user;
  if (path.endsWith('/applications')) return handlers.applications;
  if (path.endsWith('/metrics/list')) return handlers.types;
  if (path.endsWith('/metrics/query')) return handlers.metrics;
  if (path.endsWith('/metrics/probes')) return handlers.probes;
  if (path.endsWith('/alerts')) return handlers.alerts;
  return undefined;
}

/** Instala el stub global de `fetch` y devuelve el mock para inspeccionarlo. */
export function stubApi(handlers: ApiStubHandlers): FetchMock {
  const fetchMock = vi.fn<FetchFn>(async (input, init) => {
    const url = new URL(String(input));
    const handler = pick(handlers, url);
    if (!handler) {
      return jsonResponse({ detail: `sin stub para ${url.pathname}` }, 404);
    }
    return handler(url, init);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** URLs efectivamente pedidas, parseadas. */
export function requestUrls(fetchMock: FetchMock): URL[] {
  return fetchMock.mock.calls.map((call) => new URL(String(call[0])));
}

/** Sólo las requests a un path del contrato (p. ej. `/metrics/query`). */
export function requestsTo(fetchMock: FetchMock, path: string): URL[] {
  return requestUrls(fetchMock).filter((url) => url.pathname === path);
}

/** Cabeceras de la primera request al path indicado. */
export function headersOf(fetchMock: FetchMock, path: string): Record<string, string> {
  const call = fetchMock.mock.calls.find((entry) => new URL(String(entry[0])).pathname === path);
  const raw = call?.[1]?.headers;
  if (raw === undefined) {
    return {};
  }
  if (raw instanceof Headers) {
    return Object.fromEntries(raw.entries());
  }
  if (Array.isArray(raw)) {
    return Object.fromEntries(raw);
  }
  return { ...raw };
}

export const APP_ID = '11111111-2222-3333-4444-555555555555';
export const USER_ID = '99999999-8888-7777-6666-555555555555';

/** JWT sin firma válida (el cliente no la verifica) con `sub`, `role` y `exp`. */
export function makeToken(overrides: Record<string, unknown> = {}): string {
  const encode = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const payload = {
    sub: USER_ID,
    role: 'Admin',
    exp: Math.floor(Date.now() / 1000) + 1800,
    iss: 'intellops',
    ...overrides,
  };
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.firma`;
}

export const CTX = { token: 'token-de-prueba', appId: APP_ID };

export function makeAggregate(overrides: Partial<MetricAggregate> = {}): MetricAggregate {
  return {
    application_id: APP_ID,
    metric_type_id: 1,
    timestamp: '2026-01-01T10:00:00Z',
    value: 100,
    session_count: 10,
    ...overrides,
  };
}

export function makeMetricType(overrides: Partial<MetricTypeInfo> = {}): MetricTypeInfo {
  return {
    metric_type_id: 1,
    name: 'TTFB',
    description: null,
    ...overrides,
  };
}

export function makeProbe(overrides: Partial<ProbeRun> = {}): ProbeRun {
  return {
    timestamp: '2026-01-01T10:00:00Z',
    target: 'http://localhost:8000/health',
    http_status: 200,
    outcome: 'ok',
    latency_ms: 42.5,
    available: true,
    ...overrides,
  };
}

export function makeAlert(overrides: Partial<Alert> = {}): Alert {
  return {
    alert_id: 'a1',
    application_id: APP_ID,
    anomaly_id: null,
    severity: 'high',
    message: 'TTFB 3,2× sobre lo esperado',
    status: 'sent',
    channel: 'email',
    created_at: '2026-01-01T10:00:00Z',
    sent_at: '2026-01-01T10:00:05Z',
    ...overrides,
  };
}

export function makeApplication(overrides: Partial<Application> = {}): Application {
  return {
    app_id: APP_ID,
    name: 'Sitio GIDAS',
    description: null,
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

export function makeUser(overrides: Partial<UserRead> = {}): UserRead {
  return {
    user_id: USER_ID,
    name: 'Ada Lovelace',
    email: 'ada@example.org',
    role_id: 1,
    is_active: true,
    ...overrides,
  };
}
