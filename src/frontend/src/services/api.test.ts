import { describe, expect, it, vi } from 'vitest';
import {
  API_BASE_URL,
  ApiError,
  getAlerts,
  getApplications,
  getMetricTypes,
  getMetrics,
  getProbes,
  isSessionError,
  login,
} from './api';
import { APP_ID, CTX, headersOf, jsonResponse, requestUrls, stubApi } from '../test/stubApi';

describe('cliente HTTP del panel', () => {
  it('usa la base local por defecto', () => {
    expect(API_BASE_URL).toBe('http://localhost:8000');
  });

  it('login hace POST con JSON y sin Authorization', async () => {
    const fetchMock = stubApi({
      login: () => jsonResponse({ access_token: 'jwt', token_type: 'bearer', expires_in: 1800 }),
    });

    await expect(login('ada@example.org', 'secreta')).resolves.toMatchObject({ access_token: 'jwt' });

    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ email: 'ada@example.org', password: 'secreta' });
    expect(headersOf(fetchMock, '/auth/login').Authorization).toBeUndefined();
  });

  it('getApplications manda el Bearer del usuario', async () => {
    const fetchMock = stubApi({ applications: () => jsonResponse([]) });

    await getApplications('mi-token');

    expect(headersOf(fetchMock, '/applications').Authorization).toBe('Bearer mi-token');
  });

  it('getMetrics envía Bearer, application_id y los parámetros del contrato', async () => {
    const aggregates = [
      { application_id: APP_ID, metric_type_id: 3, timestamp: '2026-01-01T10:00:00Z', value: 123.5, session_count: 4 },
    ];
    const fetchMock = stubApi({ metrics: () => jsonResponse(aggregates) });

    const result = await getMetrics(CTX, {
      start: '2026-01-01T09:45:00.000Z',
      end: '2026-01-01T10:00:00.000Z',
      bucketSeconds: 60,
      metricTypeId: 3,
    });

    expect(result).toEqual(aggregates);
    const [url] = requestUrls(fetchMock);
    expect(url?.origin + url?.pathname).toBe(`${API_BASE_URL}/metrics/query`);
    expect(url?.searchParams.get('application_id')).toBe(APP_ID);
    expect(url?.searchParams.get('start')).toBe('2026-01-01T09:45:00.000Z');
    expect(url?.searchParams.get('bucket_seconds')).toBe('60');
    expect(url?.searchParams.get('metric_type')).toBe('3');
    const headers = headersOf(fetchMock, '/metrics/query');
    expect(headers.Authorization).toBe(`Bearer ${CTX.token}`);
    expect(headers['X-API-Key']).toBeUndefined();
  });

  it('omite metric_type cuando la consulta no filtra por métrica', async () => {
    const fetchMock = stubApi({ metrics: () => jsonResponse([]) });

    await getMetrics(CTX, { start: 'a', end: 'b', bucketSeconds: 300 });

    const [url] = requestUrls(fetchMock);
    expect(url?.searchParams.has('metric_type')).toBe(false);
  });

  it('getMetricTypes, getProbes y getAlerts llevan application_id', async () => {
    const fetchMock = stubApi({
      types: () => jsonResponse([]),
      probes: () => jsonResponse([]),
      alerts: () => jsonResponse([]),
    });

    await getMetricTypes(CTX);
    await getProbes(CTX, 50);
    await getAlerts(CTX, { limit: 20, status: 'failed' });

    const urls = requestUrls(fetchMock);
    expect(urls.map((url) => url.pathname)).toEqual(['/metrics/list', '/metrics/probes', '/alerts']);
    for (const url of urls) expect(url.searchParams.get('application_id')).toBe(APP_ID);
    expect(urls[1]?.searchParams.get('limit')).toBe('50');
    expect(urls[2]?.searchParams.get('status')).toBe('failed');
    expect(urls[2]?.searchParams.get('limit')).toBe('20');
  });

  it('mapea el envelope {error} del contrato a ApiError y lo reconoce como error de sesión', async () => {
    stubApi({ types: () => jsonResponse({ error: { code: 'invalid_token', message: 'token vencido' } }, 401) });

    const failure = await getMetricTypes(CTX).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ status: 401, code: 'invalid_token', message: 'token vencido' });
    expect(isSessionError(failure as ApiError)).toBe(true);
  });

  it('un 403 de permisos no es error de sesión; user_inactive sí', () => {
    expect(isSessionError(new ApiError({ status: 403, code: 'forbidden', message: '' }))).toBe(false);
    expect(isSessionError(new ApiError({ status: 403, code: 'user_inactive', message: '' }))).toBe(true);
  });

  it('mapea el {detail} de validación de FastAPI (422) sin perder el mensaje', async () => {
    stubApi({ metrics: () => jsonResponse({ detail: [{ msg: 'bucket_seconds must be at least 60' }] }, 422) });

    const failure = await getMetrics(CTX, { start: 'a', end: 'b', bucketSeconds: 30 }).catch(
      (error: unknown) => error,
    );

    expect(failure).toMatchObject({ status: 422, code: 'http_422' });
    expect((failure as ApiError).message).toContain('bucket_seconds must be at least 60');
  });

  it('convierte un fallo de red en ApiError de status 0', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<() => Promise<Response>>(() => Promise.reject(new TypeError('Failed to fetch'))),
    );

    const failure = await getProbes(CTX, 50).catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 0, code: 'network_error' });
  });

  it('no filtra el token en el mensaje de error', async () => {
    stubApi({ probes: () => jsonResponse({ error: { code: 'app_inactive', message: 'app inactive' } }, 403) });

    const failure = await getProbes(CTX, 50).catch((error: unknown) => error);

    expect((failure as ApiError).message).toBe('app inactive');
    expect((failure as ApiError).message).not.toContain(CTX.token);
  });
});
