/**
 * Estado de una consulta a la API.
 *
 * - `loading`: todavía no hay datos de esta consulta.
 * - `success`: hay datos; `refreshing` indica que se está pidiendo una versión
 *   más nueva. La vista los sigue mostrando (atenuados) en vez de vaciarse: un
 *   refresco nunca hace saltar el layout.
 * - `error`: la última request falló; `data` conserva lo último que sí llegó.
 *
 * `resetKey` borra los datos al cambiar (p. ej. otra aplicación): nunca se
 * muestran datos de una aplicación bajo el nombre de otra. `refreshMs` repite
 * la consulta mientras la pestaña está visible. Una respuesta vieja nunca pisa
 * a la request vigente.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { type ApiError, isSessionError, toApiError } from '../services/api';

export type ApiState<T> =
  | { status: 'loading'; reload: () => void }
  | { status: 'success'; data: T; refreshing: boolean; updatedAt: number; reload: () => void }
  | { status: 'error'; error: ApiError; data: T | null; reload: () => void };

export interface UseApiOptions {
  /** Se invoca ante un error de sesión (401, usuario inactivo). */
  onSessionError?: (error: ApiError) => void;
  /** Repite la consulta cada N ms con la pestaña visible. */
  refreshMs?: number;
  /** Clave que, al cambiar, descarta los datos actuales. */
  resetKey?: unknown;
}

type Internal<T> = {
  data: T | null;
  error: ApiError | null;
  pending: boolean;
  updatedAt: number;
};

export function useApi<T>(
  load: () => Promise<T>,
  deps: readonly unknown[],
  options: UseApiOptions = {},
): ApiState<T> {
  const { onSessionError, refreshMs, resetKey } = options;
  const [state, setState] = useState<Internal<T>>({
    data: null,
    error: null,
    pending: true,
    updatedAt: 0,
  });
  const [attempt, setAttempt] = useState(0);
  const sessionHandler = useRef(onSessionError);
  const lastResetKey = useRef(resetKey);

  useEffect(() => {
    sessionHandler.current = onSessionError;
  }, [onSessionError]);

  const reload = useCallback(() => setAttempt((current) => current + 1), []);

  useEffect(() => {
    let active = true;
    const reset = !Object.is(lastResetKey.current, resetKey);
    lastResetKey.current = resetKey;
    setState((previous) => ({
      data: reset ? null : previous.data,
      error: null,
      pending: true,
      updatedAt: reset ? 0 : previous.updatedAt,
    }));

    load().then(
      (data) => {
        if (active) {
          setState({ data, error: null, pending: false, updatedAt: Date.now() });
        }
      },
      (error: unknown) => {
        if (!active) {
          return;
        }
        const apiError = toApiError(error);
        if (isSessionError(apiError)) {
          sessionHandler.current?.(apiError);
        }
        setState((previous) => ({ ...previous, error: apiError, pending: false }));
      },
    );

    return () => {
      active = false;
    };
    // `load` se recrea en cada render; el disparo lo definen `deps` + `attempt`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt, resetKey]);

  useEffect(() => {
    if (refreshMs === undefined || refreshMs <= 0) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        reload();
      }
    }, refreshMs);
    return () => window.clearInterval(timer);
  }, [refreshMs, reload]);

  if (state.error !== null && !state.pending) {
    return { status: 'error', error: state.error, data: state.data, reload };
  }
  if (state.data !== null) {
    return {
      status: 'success',
      data: state.data,
      refreshing: state.pending,
      updatedAt: state.updatedAt,
      reload,
    };
  }
  return { status: 'loading', reload };
}
