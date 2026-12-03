#!/usr/bin/env node
/**
 * API stub del smoke E2E del panel v2.
 *
 * Servidor `node:http` sin dependencias en el puerto 8099. Replica lo que usa
 * el panel con datos deterministas:
 *
 * - `POST /auth/login` con las credenciales de prueba → JWT (firma falsa, el
 *   cliente no la verifica); cualquier otra → 401 `invalid_credentials`.
 * - Lecturas con `Authorization: Bearer <token emitido>` (si no, 401) y, en
 *   `/metrics/*` y `/alerts`, `application_id` obligatorio (si no, 422), igual
 *   que el read path dual de la API real.
 *
 * Errores con el envelope de ADR-09 (`{error:{code,message}}`). El SPA
 * compilado con `npm run build:e2e` apunta a `http://127.0.0.1:8099`.
 */

import { createServer } from 'node:http';

const PORT = 8099;
const EMAIL = 'ops@gidas.test';
const PASSWORD = 'clave-de-prueba';

const USER_ID = '99999999-8888-7777-6666-555555555555';
const APPS = [
  {
    app_id: '11111111-2222-3333-4444-555555555555',
    name: 'Sitio GIDAS',
    description: 'Sitio principal',
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    app_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    name: 'Campus virtual',
    description: null,
    is_active: true,
    created_at: '2026-01-02T00:00:00Z',
  },
];

const METRIC_TYPES = [
  { metric_type_id: 1, name: 'TTFB', description: 'Time To First Byte' },
  { metric_type_id: 2, name: 'FCP', description: 'First Contentful Paint' },
  { metric_type_id: 3, name: 'XHR_LATENCY', description: 'Latencia XHR' },
  { metric_type_id: 4, name: 'JS_EXCEPTION_RATE', description: 'Errores JS' },
];

/** Valores por métrica y bucket (los últimos 3 buckets de la ventana). */
const SERIES = {
  1: [210, 240, 260],
  2: [900, 950, 1100],
  3: [120, 180, 150],
  4: [0, 2, 1],
};

const issued = new Set();

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
  'Access-Control-Max-Age': '600',
};

function sendJson(response, status, body) {
  const payload = body === undefined ? '' : JSON.stringify(body);
  response.writeHead(status, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  response.end(payload);
}

function error(response, status, code, message) {
  sendJson(response, status, { error: { code, message } });
}

function base64url(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function issueToken() {
  const payload = {
    sub: USER_ID,
    role: 'Admin',
    iss: 'intellops',
    exp: Math.floor(Date.now() / 1000) + 1800,
    jti: Math.random().toString(36).slice(2),
  };
  const token = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url(payload)}.stub`;
  issued.add(token);
  return token;
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

/** Los últimos 3 buckets de la ventana pedida, alineados a epoch como la API. */
function buildAggregates(searchParams, appId) {
  const bucketSeconds = Math.max(60, Number(searchParams.get('bucket_seconds') ?? 60) || 60);
  const step = bucketSeconds * 1000;
  const end = Date.parse(searchParams.get('end') ?? '') || Date.now();
  const lastBucket = Math.floor(end / step) * step;
  const rows = [];
  for (const [id, values] of Object.entries(SERIES)) {
    values.forEach((value, index) => {
      rows.push({
        application_id: appId,
        metric_type_id: Number(id),
        timestamp: new Date(lastBucket - (values.length - 1 - index) * step).toISOString(),
        value,
        session_count: 10 + index,
      });
    });
  }
  return rows.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

function buildProbes() {
  const now = Math.floor(Date.now() / 60_000) * 60_000;
  return Array.from({ length: 20 }, (_, index) => {
    const down = index === 4;
    return {
      timestamp: new Date(now - index * 60_000).toISOString(),
      target: 'http://127.0.0.1:8000/health',
      http_status: down ? 503 : 200,
      outcome: down ? 'http_error' : 'ok',
      latency_ms: down ? 1500 : 40 + index,
      available: !down,
    };
  });
}

function buildAlerts(appId) {
  const now = Date.now();
  return [
    {
      alert_id: 'al-1',
      application_id: appId,
      anomaly_id: 'an-1',
      severity: 'critical',
      message: 'TTFB 3,4× por encima de lo esperado',
      status: 'sent',
      channel: 'email',
      created_at: new Date(now - 12 * 60_000).toISOString(),
      sent_at: new Date(now - 12 * 60_000 + 4000).toISOString(),
    },
    {
      alert_id: 'al-2',
      application_id: appId,
      anomaly_id: 'an-2',
      severity: 'medium',
      message: 'Subieron los errores de JavaScript',
      status: 'failed',
      channel: 'email',
      created_at: new Date(now - 3 * 3_600_000).toISOString(),
      sent_at: null,
    },
  ];
}

async function handle(request, response) {
  if (request.method === 'OPTIONS') {
    response.writeHead(204, CORS_HEADERS);
    response.end();
    return;
  }

  const url = new URL(request.url ?? '/', `http://127.0.0.1:${PORT}`);
  const path = url.pathname;

  if (path === '/health') {
    sendJson(response, 200, { status: 'ok' });
    return;
  }

  if (path === '/auth/login' && request.method === 'POST') {
    const body = await readJson(request);
    if (body?.email === EMAIL && body?.password === PASSWORD) {
      sendJson(response, 200, { access_token: issueToken(), token_type: 'bearer', expires_in: 1800 });
    } else {
      error(response, 401, 'invalid_credentials', 'invalid email or password');
    }
    return;
  }

  const auth = request.headers.authorization ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!issued.has(token)) {
    error(response, 401, 'invalid_token', 'invalid or expired token');
    return;
  }

  if (path === '/auth/logout' && request.method === 'POST') {
    issued.delete(token);
    response.writeHead(204, CORS_HEADERS);
    response.end();
    return;
  }

  if (request.method !== 'GET') {
    error(response, 405, 'method_not_allowed', 'method not allowed');
    return;
  }

  if (path === `/users/${USER_ID}`) {
    sendJson(response, 200, { user_id: USER_ID, name: 'Operador GIDAS', email: EMAIL, role_id: 1, is_active: true });
    return;
  }
  if (path === '/applications') {
    sendJson(response, 200, APPS);
    return;
  }

  const appId = url.searchParams.get('application_id');
  const readPaths = ['/metrics/list', '/metrics/query', '/metrics/probes', '/alerts'];
  if (readPaths.includes(path)) {
    if (appId === null) {
      error(response, 422, 'missing_application_id', 'application_id is required for user reads');
      return;
    }
    if (!APPS.some((app) => app.app_id === appId)) {
      error(response, 404, 'not_found', 'application not found');
      return;
    }
  }

  switch (path) {
    case '/metrics/list':
      sendJson(response, 200, METRIC_TYPES);
      return;
    case '/metrics/query':
      sendJson(response, 200, buildAggregates(url.searchParams, appId));
      return;
    case '/metrics/probes': {
      const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') ?? 50) || 50));
      sendJson(response, 200, buildProbes().slice(0, limit));
      return;
    }
    case '/alerts': {
      const status = url.searchParams.get('status');
      sendJson(
        response,
        200,
        buildAlerts(appId).filter((alert) => status === null || alert.status === status),
      );
      return;
    }
    default:
      error(response, 404, 'not_found', 'not found');
  }
}

const server = createServer((request, response) => {
  handle(request, response).catch(() => error(response, 500, 'stub_error', 'stub failure'));
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`stub-api escuchando en http://127.0.0.1:${PORT}`);
});
