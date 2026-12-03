/**
 * Tarjeta que sabe mostrar un `ApiState`.
 *
 * - Primera carga: bloque con shimmer del alto del contenido final.
 * - Refresco: el contenido queda en su lugar, atenuado (nunca se vacía).
 * - Error con datos previos: aviso arriba + los datos viejos debajo.
 * - Error sin datos: mensaje y botón para reintentar.
 */

import type { ReactNode } from 'react';
import type { ApiState } from '../hooks/useApi';
import { Icon } from './Icon';

interface PanelProps<T> {
  title: string;
  subtitle?: ReactNode;
  /** Controles a la derecha del título. */
  actions?: ReactNode;
  state: ApiState<T>;
  /** Alto del bloque de carga, para que el layout no salte. */
  loadingHeight?: number;
  /** Orden de aparición (stagger de entrada). */
  index?: number;
  className?: string;
  children: (data: T) => ReactNode;
}

export function Panel<T>({
  title,
  subtitle,
  actions,
  state,
  loadingHeight = 200,
  index = 0,
  className,
  children,
}: PanelProps<T>) {
  const data = state.status === 'loading' ? null : state.data;
  const refreshing = state.status === 'success' && state.refreshing;

  return (
    <section
      className={`card reveal${className !== undefined ? ` ${className}` : ''}`}
      style={{ ['--i' as string]: index }}
      aria-busy={state.status === 'loading' || refreshing}
    >
      <header className="card-head">
        <div>
          <h2>{title}</h2>
          {subtitle !== undefined ? <p>{subtitle}</p> : null}
        </div>
        {actions}
      </header>
      <div className={`card-body${refreshing ? ' is-refreshing' : ''}`}>
        {state.status === 'error' ? (
          <div className="notice notice-error inline-error" role="alert">
            <span style={{ display: 'flex', gap: 10 }}>
              <Icon name="warning" />
              {state.error.message}
            </span>
            <button type="button" className="btn btn-sm btn-ghost" onClick={state.reload}>
              Reintentar
            </button>
          </div>
        ) : null}
        {state.status === 'loading' ? (
          <div className="loading-block" style={{ height: loadingHeight }} aria-label="Cargando" />
        ) : data !== null ? (
          children(data)
        ) : null}
      </div>
    </section>
  );
}

interface EmptyProps {
  icon?: Parameters<typeof Icon>[0]['name'];
  title: string;
  children?: ReactNode;
}

export function Empty({ icon = 'inbox', title, children }: EmptyProps) {
  return (
    <div className="empty">
      <Icon name={icon} size={22} />
      <strong>{title}</strong>
      {children !== undefined ? <p>{children}</p> : null}
    </div>
  );
}
