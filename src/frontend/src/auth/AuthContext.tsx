/**
 * Sesión de usuario del panel.
 *
 * - `signIn` hace `POST /auth/login`, guarda el JWT en `sessionStorage` y
 *   trae el nombre del usuario (`GET /users/{id}`).
 * - La sesión se cierra sola cuando vence el token y ante cualquier 401 o
 *   usuario desactivado que reporten las vistas (`handleSessionError`); el
 *   motivo queda en `notice` para mostrarlo en la pantalla de ingreso.
 */

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type ApiError, getUser, login, logout } from '../services/api';
import { clearSession, decodeToken, loadSession, saveSession, type Session } from '../services/session';
import type { UserRead } from '../services/types';

export interface AuthValue {
  session: Session | null;
  user: UserRead | null;
  /** Motivo del último cierre de sesión forzado, para la pantalla de ingreso. */
  notice: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: (notice?: string) => void;
  handleSessionError: (error: ApiError) => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export const EXPIRED_NOTICE = 'Tu sesión venció. Ingresá de nuevo para seguir.';
const INACTIVE_NOTICE = 'Tu usuario está desactivado. Pedile a un administrador que lo habilite.';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(loadSession);
  const [user, setUser] = useState<UserRead | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const sessionRef = useRef(session);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const signOut = useCallback((reason?: string) => {
    const current = sessionRef.current;
    if (current !== null) {
      void logout(current.token);
    }
    sessionRef.current = null;
    setSession(null);
    clearSession();
    setUser(null);
    setNotice(reason ?? null);
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const response = await login(email, password);
    const next = decodeToken(response.access_token);
    if (next === null) {
      throw new Error('La API devolvió un token ilegible.');
    }
    saveSession(next);
    setNotice(null);
    setSession(next);
  }, []);

  const handleSessionError = useCallback(
    (error: ApiError) => {
      signOut(error.code === 'user_inactive' ? INACTIVE_NOTICE : EXPIRED_NOTICE);
    },
    [signOut],
  );

  // Nombre del usuario: sólo informativo, un fallo no corta la sesión salvo 401.
  useEffect(() => {
    if (session === null) {
      return undefined;
    }
    let active = true;
    getUser(session.token, session.userId).then(
      (data) => {
        if (active) setUser(data);
      },
      (error: ApiError) => {
        if (active && (error.status === 401 || error.code === 'user_inactive')) {
          handleSessionError(error);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [session, handleSessionError]);

  // Cierre automático al vencer el token (sin esperar al próximo 401).
  useEffect(() => {
    if (session === null) {
      return undefined;
    }
    const remaining = session.expiresAt - Date.now();
    const timer = window.setTimeout(() => signOut(EXPIRED_NOTICE), Math.max(0, remaining));
    return () => window.clearTimeout(timer);
  }, [session, signOut]);

  const value = useMemo<AuthValue>(
    () => ({ session, user, notice, signIn, signOut, handleSessionError }),
    [session, user, notice, signIn, signOut, handleSessionError],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (value === null) {
    throw new Error('useAuth requiere <AuthProvider>.');
  }
  return value;
}
