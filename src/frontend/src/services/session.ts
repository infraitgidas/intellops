/**
 * Sesión del panel: el JWT del usuario y la aplicación elegida.
 *
 * El token vive SÓLO en `sessionStorage`: muere al cerrar la pestaña y nunca va
 * a `localStorage`, a la URL ni al bundle. La aplicación elegida no es secreta y
 * se recuerda en `localStorage` para volver a abrirla en la próxima sesión.
 *
 * El payload del JWT se lee sin verificar la firma: sólo sirve para saber
 * quién es el usuario y cuándo vence el token. La autorización la decide la API.
 */

export const TOKEN_STORAGE_KEY = 'intellops.token';
export const APP_STORAGE_KEY = 'intellops.app_id';

export interface Session {
  token: string;
  userId: string;
  role: string;
  /** Vencimiento del token en epoch ms. */
  expiresAt: number;
}

function decodeBase64Url(segment: string): string {
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** Lee `sub`, `role` y `exp` del token; `null` si no es un JWT legible. */
export function decodeToken(token: string): Session | null {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }
  try {
    const payload: unknown = JSON.parse(decodeBase64Url(parts[1]));
    if (typeof payload !== 'object' || payload === null) {
      return null;
    }
    const { sub, role, exp } = payload as Record<string, unknown>;
    if (typeof sub !== 'string' || typeof exp !== 'number') {
      return null;
    }
    return {
      token,
      userId: sub,
      role: typeof role === 'string' ? role : '',
      expiresAt: exp * 1000,
    };
  } catch {
    return null;
  }
}

export function isExpired(session: Session, now: number = Date.now()): boolean {
  return session.expiresAt <= now;
}

/** Sesión guardada y vigente; descarta la guardada si venció o es ilegible. */
export function loadSession(): Session | null {
  const token = readStorage(window.sessionStorage, TOKEN_STORAGE_KEY);
  if (token === null) {
    return null;
  }
  const session = decodeToken(token);
  if (session === null || isExpired(session)) {
    clearSession();
    return null;
  }
  return session;
}

export function saveSession(session: Session): void {
  writeStorage(window.sessionStorage, TOKEN_STORAGE_KEY, session.token);
}

export function clearSession(): void {
  try {
    window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // storage bloqueado: no hay nada que limpiar
  }
}

export function loadAppId(): string | null {
  return readStorage(window.localStorage, APP_STORAGE_KEY);
}

export function saveAppId(appId: string): void {
  writeStorage(window.localStorage, APP_STORAGE_KEY, appId);
}

function readStorage(storage: Storage, key: string): string | null {
  try {
    const value = storage.getItem(key);
    return value !== null && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

function writeStorage(storage: Storage, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    // modo privado o cuota llena: la sesión sigue en memoria
  }
}
