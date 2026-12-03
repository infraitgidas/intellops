import { describe, expect, it } from 'vitest';
import { decodeToken, loadSession, saveSession, TOKEN_STORAGE_KEY } from './session';
import { makeToken, USER_ID } from '../test/stubApi';

describe('sesión del panel', () => {
  it('lee sub, role y exp del JWT', () => {
    const exp = Math.floor(Date.now() / 1000) + 600;
    const session = decodeToken(makeToken({ exp, role: 'Researcher' }));

    expect(session).toMatchObject({ userId: USER_ID, role: 'Researcher', expiresAt: exp * 1000 });
  });

  it('rechaza lo que no es un JWT legible', () => {
    expect(decodeToken('no-es-un-jwt')).toBeNull();
    expect(decodeToken('a.b.c')).toBeNull();
    expect(decodeToken(makeToken({ sub: 42 }))).toBeNull();
  });

  it('guarda el token sólo en sessionStorage', () => {
    const session = decodeToken(makeToken());
    if (session === null) throw new Error('token de prueba inválido');

    saveSession(session);

    expect(window.sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBe(session.token);
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(session.token);
    expect(loadSession()).toMatchObject({ userId: USER_ID });
  });

  it('descarta una sesión guardada que ya venció', () => {
    window.sessionStorage.setItem(TOKEN_STORAGE_KEY, makeToken({ exp: Math.floor(Date.now() / 1000) - 5 }));

    expect(loadSession()).toBeNull();
    expect(window.sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });
});
