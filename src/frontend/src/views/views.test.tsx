import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ViewProps } from '../hooks/useDashboard';
import {
  APP_ID,
  CTX,
  jsonResponse,
  makeAggregate,
  makeAlert,
  makeMetricType,
  makeProbe,
  neverResolves,
  requestsTo,
  stubApi,
} from '../test/stubApi';
import { AlertsView } from './AlertsView';
import { HeatmapView } from './HeatmapView';
import { LatencyView } from './LatencyView';
import { OverviewView } from './OverviewView';
import { ProbeView } from './ProbeView';

const catalog = [
  makeMetricType({ metric_type_id: 1, name: 'TTFB' }),
  makeMetricType({ metric_type_id: 2, name: 'FCP' }),
  makeMetricType({ metric_type_id: 3, name: 'JS_EXCEPTION_RATE' }),
];

// Desordenadas a propósito: la vista ordena por tiempo.
const aggregates = [
  makeAggregate({ metric_type_id: 1, timestamp: '2026-01-01T10:02:00Z', value: 300, session_count: 20 }),
  makeAggregate({ metric_type_id: 1, timestamp: '2026-01-01T10:00:00Z', value: 100, session_count: 10 }),
  makeAggregate({ metric_type_id: 1, timestamp: '2026-01-01T10:01:00Z', value: 200, session_count: 10 }),
  makeAggregate({ metric_type_id: 2, timestamp: '2026-01-01T10:00:00Z', value: 900, session_count: 10 }),
  makeAggregate({ metric_type_id: 2, timestamp: '2026-01-01T10:01:00Z', value: 1100, session_count: 10 }),
  makeAggregate({ metric_type_id: 3, timestamp: '2026-01-01T10:00:00Z', value: 0, session_count: 10 }),
  makeAggregate({ metric_type_id: 3, timestamp: '2026-01-01T10:01:00Z', value: 4, session_count: 10 }),
];

const probes = [
  makeProbe({ timestamp: '2026-01-01T10:02:00Z' }),
  makeProbe({ timestamp: '2026-01-01T10:01:00Z', available: false, http_status: 503, latency_ms: 1500 }),
  makeProbe({ timestamp: '2026-01-01T10:00:00Z' }),
  makeProbe({ timestamp: '2026-01-01T09:59:00Z' }),
];

function props(overrides: Partial<ViewProps> = {}): ViewProps {
  return { ctx: CTX, preset: '1h', onSessionError: vi.fn(), ...overrides };
}

function stubAll() {
  return stubApi({
    types: () => jsonResponse(catalog),
    metrics: () => jsonResponse(aggregates),
    probes: () => jsonResponse(probes),
    alerts: () => jsonResponse([makeAlert()]),
  });
}

function windowSeconds(url: URL | undefined): number {
  const start = Date.parse(url?.searchParams.get('start') ?? '');
  const end = Date.parse(url?.searchParams.get('end') ?? '');
  return Math.round((end - start) / 1000);
}

describe('LatencyView', () => {
  it('muestra el bloque de carga mientras espera la API', () => {
    stubApi({ types: neverResolves, metrics: neverResolves });

    render(<LatencyView {...props()} />);

    expect(screen.getAllByLabelText('Cargando').length).toBeGreaterThan(0);
  });

  it('consulta la ventana del preset y dibuja una línea por métrica con leyenda', async () => {
    const fetchMock = stubAll();

    const { container } = render(<LatencyView {...props({ preset: '6h' })} />);

    await screen.findByRole('img', { name: /latencias de las últimas 6 h/i });
    const query = requestsTo(fetchMock, '/metrics/query')[0];
    expect(query?.searchParams.get('application_id')).toBe(APP_ID);
    expect(query?.searchParams.get('bucket_seconds')).toBe('300');
    expect(windowSeconds(query)).toBe(21_600);

    expect(container.querySelectorAll('path.series-line')).toHaveLength(2);
    const legend = screen.getByLabelText('Series');
    expect(within(legend).getByRole('button', { name: 'TTFB' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(legend).getByRole('button', { name: 'FCP' })).toBeInTheDocument();
  });

  it('ocultar una serie desde la leyenda la saca del gráfico', async () => {
    const user = userEvent.setup();
    stubAll();
    const { container } = render(<LatencyView {...props()} />);
    await screen.findByLabelText('Series');

    await user.click(screen.getByRole('button', { name: 'FCP' }));

    expect(screen.getByRole('button', { name: 'FCP' })).toHaveAttribute('aria-pressed', 'false');
    expect(container.querySelectorAll('path.series-line')).toHaveLength(1);
  });

  it('el teclado recorre los buckets y muestra el tooltip con todas las series', async () => {
    stubAll();
    render(<LatencyView {...props()} />);
    const chart = await screen.findByRole('img', { name: /latencias/i });

    fireEvent.keyDown(chart, { key: 'ArrowRight' });

    const tooltip = screen.getByRole('status');
    expect(tooltip).toHaveTextContent('TTFB');
    expect(tooltip).toHaveTextContent('100 ms');
    expect(tooltip).toHaveTextContent('900 ms');
  });

  it('la vista de tabla lista los buckets del más nuevo al más viejo', async () => {
    const user = userEvent.setup();
    stubAll();
    render(<LatencyView {...props()} />);
    await screen.findByLabelText('Series');

    await user.click(screen.getByRole('button', { name: 'Tabla' }));

    const table = screen.getByRole('table', { name: /latencias por bucket/i });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(4);
    expect(rows[1]).toHaveTextContent('300 ms');
    expect(rows[3]).toHaveTextContent('100 ms');
  });

  it('sin datos muestra el estado vacío', async () => {
    stubApi({ types: () => jsonResponse(catalog), metrics: () => jsonResponse([]) });

    render(<LatencyView {...props()} />);

    expect((await screen.findAllByText(/sin métricas en esta ventana/i)).length).toBeGreaterThan(0);
  });

  it('un 401 avisa a la sesión', async () => {
    const onSessionError = vi.fn();
    stubApi({
      types: () => jsonResponse({ error: { code: 'invalid_token', message: 'vencido' } }, 401),
      metrics: () => jsonResponse([]),
    });

    render(<LatencyView {...props({ onSessionError })} />);

    await waitFor(() => expect(onSessionError).toHaveBeenCalled());
  });

  it('un error con datos de reintento muestra el mensaje y permite reintentar', async () => {
    const user = userEvent.setup();
    let fail = true;
    stubApi({
      types: () => jsonResponse(catalog),
      metrics: () =>
        fail ? jsonResponse({ error: { code: 'boom', message: 'La base no responde' } }, 500) : jsonResponse(aggregates),
    });
    render(<LatencyView {...props()} />);

    const [alert] = await screen.findAllByRole('alert');
    expect(alert).toHaveTextContent('La base no responde');

    fail = false;
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));

    await screen.findByLabelText('Series');
  });
});

describe('HeatmapView', () => {
  it('pinta una fila por métrica y una celda por bucket, con el valor en el aria-label', async () => {
    const fetchMock = stubAll();

    render(<HeatmapView {...props()} />);

    const ttfb = await screen.findByRole('group', { name: 'Tiempo al primer byte' });
    const cells = within(ttfb).getAllByRole('button');
    expect(cells).toHaveLength(3);
    expect(cells[2]).toHaveAccessibleName(/300 ms/);
    expect(screen.getByRole('group', { name: 'Errores de JavaScript' })).toBeInTheDocument();
    expect(requestsTo(fetchMock, '/metrics/query')[0]?.searchParams.has('metric_type')).toBe(false);
  });

  it('cada fila se normaliza contra sí misma: el máximo de cada una es el tono más claro', async () => {
    stubAll();
    render(<HeatmapView {...props()} />);

    const ttfb = within(await screen.findByRole('group', { name: 'Tiempo al primer byte' })).getAllByRole('button');
    const errors = within(screen.getByRole('group', { name: 'Errores de JavaScript' })).getAllByRole('button');

    expect(ttfb[2].style.background).toBe(errors[1].style.background);
    expect(ttfb[0].style.background).toBe(errors[0].style.background);
  });

  it('un bucket sin dato se marca como "sin datos"', async () => {
    stubAll();
    render(<HeatmapView {...props()} />);

    const fcp = within(await screen.findByRole('group', { name: 'Primer contenido visible' })).getAllByRole('button');

    expect(fcp[2]).toHaveAccessibleName(/sin datos/);
  });
});

describe('OverviewView', () => {
  it('muestra KPIs ponderados, alertas recientes y la franja de la sonda', async () => {
    const fetchMock = stubAll();

    render(<OverviewView {...props()} />);

    // TTFB ponderado por sesiones: (100·10 + 200·10 + 300·20) / 40 = 225.
    expect(await screen.findByLabelText('225 ms')).toBeInTheDocument();
    expect(screen.getByLabelText('75,00 %')).toBeInTheDocument();
    expect(await screen.findByText('TTFB 3,2× sobre lo esperado')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem', { name: /caído/ })).toHaveLength(1);
    expect(requestsTo(fetchMock, '/alerts')[0]?.searchParams.get('limit')).toBe('5');
  });
});

describe('ProbeView', () => {
  it('calcula la disponibilidad y lista las corridas con estado en texto', async () => {
    stubAll();

    render(<ProbeView {...props()} />);

    expect(await screen.findByText('75,00 %')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getAllByText('Caído')).toHaveLength(1);
    expect(within(table).getByText('503')).toBeInTheDocument();
  });

  it('sin corridas explica cómo activar la sonda', async () => {
    stubApi({ probes: () => jsonResponse([]) });

    render(<ProbeView {...props()} />);

    expect((await screen.findAllByText(/la sonda todavía no corrió/i)).length).toBeGreaterThan(0);
  });
});

describe('AlertsView', () => {
  it('filtra por estado del envío y por período', async () => {
    const user = userEvent.setup();
    const fetchMock = stubApi({
      alerts: () =>
        jsonResponse([
          makeAlert({ alert_id: 'a1', severity: 'critical', status: 'failed', message: 'Sitio caído' }),
        ]),
    });

    render(<AlertsView {...props()} />);

    expect(await screen.findByText('Sitio caído')).toBeInTheDocument();
    expect(screen.getByText('Crítica')).toBeInTheDocument();
    expect(screen.getByText('Falló el envío')).toBeInTheDocument();
    expect(windowSeconds(requestsTo(fetchMock, '/alerts')[0])).toBe(86_400);

    await user.click(screen.getByRole('button', { name: 'Fallidas' }));
    await waitFor(() => expect(requestsTo(fetchMock, '/alerts').at(-1)?.searchParams.get('status')).toBe('failed'));

    await user.click(screen.getByRole('button', { name: '7 días' }));
    await waitFor(() => expect(windowSeconds(requestsTo(fetchMock, '/alerts').at(-1))).toBe(604_800));
  });

  it('sin alertas muestra el estado vacío', async () => {
    stubApi({ alerts: () => jsonResponse([]) });

    render(<AlertsView {...props()} />);

    expect(await screen.findByText(/no hay alertas con estos filtros/i)).toBeInTheDocument();
  });
});
