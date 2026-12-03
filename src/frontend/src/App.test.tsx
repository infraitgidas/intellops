import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { AuthProvider } from './auth/AuthContext';
import { APP_STORAGE_KEY, TOKEN_STORAGE_KEY } from './services/session';
import {
  APP_ID,
  headersOf,
  jsonResponse,
  makeApplication,
  makeMetricType,
  makeToken,
  makeUser,
  requestsTo,
  stubApi,
  type ApiStubHandlers,
} from './test/stubApi';

const OTHER_APP = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

function renderApp() {
  return render(
    <AuthProvider>
      <App />
    </AuthProvider>,
  );
}

function dashboardHandlers(overrides: ApiStubHandlers = {}): ApiStubHandlers {
  return {
    login: () => jsonResponse({ access_token: makeToken(), token_type: 'bearer', expires_in: 1800 }),
    user: () => jsonResponse(makeUser()),
    applications: () =>
      jsonResponse([makeApplication(), makeApplication({ app_id: OTHER_APP, name: 'Sitio B' })]),
    types: () => jsonResponse([makeMetricType()]),
    metrics: () => jsonResponse([]),
    probes: () => jsonResponse([]),
    alerts: () => jsonResponse([]),
    ...overrides,
  };
}

async function logIn() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Email'), 'ada@example.org');
  await user.type(screen.getByLabelText('Contraseña'), 'secreta');
  await user.click(screen.getByRole('button', { name: 'Ingresar' }));
  return user;
}

describe('App: login y shell', () => {
  it('sin sesión muestra el login y no consulta ninguna vista', () => {
    const fetchMock = stubApi(dashboardHandlers());

    renderApp();

    expect(screen.getByRole('heading', { name: 'Ingresá al panel' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('credenciales inválidas muestran el error sin guardar nada', async () => {
    stubApi(
      dashboardHandlers({
        login: () => jsonResponse({ error: { code: 'invalid_credentials', message: 'x' } }, 401),
      }),
    );
    renderApp();

    await logIn();

    expect(await screen.findByRole('alert')).toHaveTextContent('Email o contraseña incorrectos.');
    expect(window.sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });

  it('el login guarda el JWT en sessionStorage y abre el resumen con el nombre del usuario', async () => {
    const fetchMock = stubApi(dashboardHandlers());
    renderApp();

    await logIn();

    expect(await screen.findByRole('heading', { name: 'Resumen', level: 1 })).toBeInTheDocument();
    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    expect(window.sessionStorage.getItem(TOKEN_STORAGE_KEY)).not.toBeNull();
    expect(window.localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    await waitFor(() => expect(requestsTo(fetchMock, '/metrics/query').length).toBeGreaterThan(0));
    expect(requestsTo(fetchMock, '/metrics/query')[0]?.searchParams.get('application_id')).toBe(APP_ID);
    expect(headersOf(fetchMock, '/metrics/query').Authorization).toMatch(/^Bearer /);
  });

  it('elegir otra aplicación la recuerda y consulta con su id', async () => {
    const fetchMock = stubApi(dashboardHandlers());
    renderApp();
    const user = await logIn();

    await user.selectOptions(await screen.findByLabelText('Aplicación'), OTHER_APP);

    await waitFor(() =>
      expect(requestsTo(fetchMock, '/metrics/query').at(-1)?.searchParams.get('application_id')).toBe(OTHER_APP),
    );
    expect(window.localStorage.getItem(APP_STORAGE_KEY)).toBe(OTHER_APP);
  });

  it('la navegación por hash cambia de vista', async () => {
    stubApi(dashboardHandlers());
    renderApp();
    const user = await logIn();
    await screen.findByRole('heading', { name: 'Resumen', level: 1 });

    await user.click(screen.getByRole('link', { name: 'Alertas' }));

    expect(await screen.findByRole('heading', { name: 'Alertas', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Alertas' })).toHaveAttribute('aria-current', 'page');
  });

  it('sin aplicaciones muestra el onboarding', async () => {
    stubApi(dashboardHandlers({ applications: () => jsonResponse([]) }));
    renderApp();

    await logIn();

    expect(await screen.findByText('Todavía no hay aplicaciones monitoreadas')).toBeInTheDocument();
  });

  it('un 401 en una vista cierra la sesión y vuelve al login con el aviso', async () => {
    stubApi(
      dashboardHandlers({
        metrics: () => jsonResponse({ error: { code: 'invalid_token', message: 'vencido' } }, 401),
      }),
    );
    renderApp();

    await logIn();

    expect(await screen.findByText(/tu sesión venció/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ingresá al panel' })).toBeInTheDocument();
    expect(window.sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });

  it('cerrar sesión borra el token', async () => {
    stubApi(dashboardHandlers());
    renderApp();
    const user = await logIn();
    await screen.findByRole('heading', { name: 'Resumen', level: 1 });

    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }));

    expect(screen.getByRole('heading', { name: 'Ingresá al panel' })).toBeInTheDocument();
    expect(window.sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });
});
