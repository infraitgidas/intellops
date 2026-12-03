/**
 * Shell del panel v2.
 *
 * Sin sesión sólo se monta el login: ninguna vista consulta la API antes de que
 * el usuario ingrese. Con sesión: sidebar (aplicación + navegación + usuario) y
 * la vista elegida por hash (`#/latencias`), así un recargo vuelve al mismo
 * lugar. Cualquier 401 de las vistas cierra la sesión y vuelve al login.
 */

import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { useAuth } from './auth/AuthContext';
import { Brand } from './components/Brand';
import { Icon, type IconName } from './components/Icon';
import { GidasBackdrop } from './components/GidasBackdrop';
import { Empty } from './components/Panel';
import { Segmented } from './components/Segmented';
import { ThemeToggle } from './components/ThemeToggle';
import { useApi } from './hooks/useApi';
import { REFRESH_MS, type ViewProps } from './hooks/useDashboard';
import { getApplications } from './services/api';
import { useTheme } from './theme/ThemeContext';
import { loadAppId, saveAppId, type Session } from './services/session';
import type { Application } from './services/types';
import { WINDOW_PRESET_ORDER, WINDOW_PRESETS, type WindowPreset } from './services/window';
import { AlertsView } from './views/AlertsView';
import { HeatmapView } from './views/HeatmapView';
import { LatencyView } from './views/LatencyView';
import { LoginView } from './views/LoginView';
import { OverviewView } from './views/OverviewView';
import { ProbeView } from './views/ProbeView';

type RouteId = 'resumen' | 'latencias' | 'heatmap' | 'sonda' | 'alertas';

interface Route {
  id: RouteId;
  label: string;
  title: string;
  icon: IconName;
  /** La vista usa el selector de ventana. */
  windowed: boolean;
  View: (props: ViewProps) => ReactNode;
}

const ROUTES: readonly Route[] = [
  { id: 'resumen', label: 'Resumen', title: 'Resumen', icon: 'overview', windowed: true, View: OverviewView },
  { id: 'latencias', label: 'Latencias', title: 'Latencias RUM', icon: 'latency', windowed: true, View: LatencyView },
  { id: 'heatmap', label: 'Mapa de calor', title: 'Mapa de calor UX', icon: 'heatmap', windowed: true, View: HeatmapView },
  { id: 'sonda', label: 'Sonda', title: 'Sonda HTTP', icon: 'probe', windowed: false, View: ProbeView },
  { id: 'alertas', label: 'Alertas', title: 'Alertas', icon: 'alerts', windowed: false, View: AlertsView },
];

const PRESET_OPTIONS = WINDOW_PRESET_ORDER.map((value) => ({ value, label: WINDOW_PRESETS[value].label }));

function readRoute(): RouteId {
  const id = window.location.hash.replace(/^#\/?/, '');
  return ROUTES.some((route) => route.id === id) ? (id as RouteId) : 'resumen';
}

function useHashRoute(): RouteId {
  const [route, setRoute] = useState<RouteId>(readRoute);
  useEffect(() => {
    const onChange = () => setRoute(readRoute());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : name.slice(0, 2)).toUpperCase();
}

export function App() {
  const { session } = useAuth();
  return session === null ? <LoginView /> : <Dashboard session={session} />;
}

function Dashboard({ session }: { session: Session }) {
  const { user, signOut, handleSessionError } = useAuth();
  const { theme } = useTheme();
  const routeId = useHashRoute();
  const route = ROUTES.find((entry) => entry.id === routeId) ?? ROUTES[0];
  const [preset, setPreset] = useState<WindowPreset>('1h');
  const [chosenAppId, setChosenAppId] = useState<string | null>(loadAppId);

  const applications = useApi(() => getApplications(session.token), [session.token], {
    onSessionError: handleSessionError,
  });

  const apps = useMemo<Application[]>(
    () => (applications.status === 'success' ? applications.data.filter((app) => app.is_active) : []),
    [applications],
  );
  const current = apps.find((app) => app.app_id === chosenAppId) ?? apps[0];

  useEffect(() => {
    document.title = current !== undefined ? `${route.title} · ${current.name} — IntellOps` : 'IntellOps';
  }, [route.title, current]);

  const chooseApp = (appId: string) => {
    saveAppId(appId);
    setChosenAppId(appId);
  };

  const displayName = user?.name ?? 'Usuario';

  let content: ReactNode;
  if (applications.status === 'loading') {
    content = <div className="loading-block" style={{ height: 320 }} aria-label="Cargando aplicaciones" />;
  } else if (applications.status === 'error') {
    content = (
      <section className="card">
        <Empty icon="warning" title="No se pudieron cargar las aplicaciones">
          {applications.error.status === 403
            ? 'Tu rol no tiene acceso al panel. Hace falta el rol Admin o Researcher.'
            : applications.error.message}
        </Empty>
        <div style={{ display: 'flex', justifyContent: 'center', paddingBottom: 24 }}>
          <button type="button" className="btn" onClick={applications.reload}>
            Reintentar
          </button>
        </div>
      </section>
    );
  } else if (current === undefined) {
    content = (
      <section className="card onboarding reveal">
        <h2>Todavía no hay aplicaciones monitoreadas</h2>
        <p className="muted">Para ver datos acá, un Admin tiene que dar de alta el sitio y conectar el agente:</p>
        <ol>
          <li>
            Crear la aplicación con <code>POST /applications</code> (devuelve la API key una sola vez).
          </li>
          <li>
            Instalar el agente RUM en el sitio con esa key en <code>data-api-key</code>.
          </li>
          <li>Opcional: apuntar la sonda HTTP al sitio para medir disponibilidad.</li>
        </ol>
      </section>
    );
  } else {
    const View = route.View;
    content = (
      <View
        key={`${route.id}-${current.app_id}`}
        ctx={{ token: session.token, appId: current.app_id }}
        preset={preset}
        onSessionError={handleSessionError}
      />
    );
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-top">
          <Brand subtitle={theme === 'light' ? 'GIDAS · UTN FRLP' : 'Centro de operaciones'} />
          <ThemeToggle />
        </div>

        {apps.length > 0 ? (
          <div className="app-picker">
            <label htmlFor="app-picker">Aplicación</label>
            <select
              id="app-picker"
              className="select"
              value={current?.app_id ?? ''}
              onChange={(event) => chooseApp(event.target.value)}
            >
              {apps.map((app) => (
                <option key={app.app_id} value={app.app_id}>
                  {app.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <nav className="nav" aria-label="Vistas">
          {ROUTES.map((entry) => (
            <a key={entry.id} href={`#/${entry.id}`} aria-current={entry.id === route.id ? 'page' : undefined}>
              <Icon name={entry.icon} />
              {entry.label}
            </a>
          ))}
        </nav>

        <div className="sidebar-foot">
          <span className="avatar" aria-hidden="true">
            {initials(displayName)}
          </span>
          <div className="who">
            <strong title={user?.email}>{displayName}</strong>
            <span>{session.role}</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => signOut()}
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
          >
            <Icon name="logout" />
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="page-head">
          {theme === 'light' ? <GidasBackdrop /> : null}
          <div>
            <div className="eyebrow">
              <Icon name={route.icon} size={14} />
              {current?.name ?? 'IntellOps'}
            </div>
            <h1>{route.title}</h1>
          </div>
          {current !== undefined ? (
            <div className="toolbar">
              {route.windowed ? (
                <Segmented label="Ventana de tiempo" options={PRESET_OPTIONS} value={preset} onChange={setPreset} />
              ) : null}
              <span className="live" title={`Se actualiza cada ${REFRESH_MS / 1000} s mientras la pestaña está visible`}>
                <span className="live-dot" aria-hidden="true" />
                En vivo
              </span>
            </div>
          ) : null}
        </header>
        {content}
      </main>
    </div>
  );
}
