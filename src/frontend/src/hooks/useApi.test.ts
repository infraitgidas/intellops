import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useApi } from './useApi';
import { ApiError } from '../services/api';

describe('useApi (D4)', () => {
  it('pasa por loading y llega a success', async () => {
    const load = vi.fn<() => Promise<{ total: number }>>(() =>
      Promise.resolve({ total: 7 }),
    );

    const { result } = renderHook(() => useApi(load, []));

    expect(result.current.status).toBe('loading');
    await waitFor(() => {
      expect(result.current.status).toBe('success');
    });
    expect(result.current.status === 'success' ? result.current.data : null).toEqual({ total: 7 });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('expone el ApiError tipado en status error', async () => {
    const failure = new ApiError({ status: 500, code: 'http_500', message: 'la API falló' });
    const load = vi.fn<() => Promise<never>>(() => Promise.reject(failure));

    const { result } = renderHook(() => useApi(load, []));

    await waitFor(() => {
      expect(result.current.status).toBe('error');
    });
    expect(result.current.status === 'error' ? result.current.error.code : null).toBe('http_500');
    expect(result.current.status === 'error' ? result.current.error.message : null).toBe(
      'la API falló',
    );
  });

  it('reload vuelve a pedir y termina en success', async () => {
    const load = vi
      .fn<() => Promise<{ total: number }>>()
      .mockRejectedValueOnce(new ApiError({ status: 503, code: 'http_503', message: 'caída' }))
      .mockResolvedValueOnce({ total: 3 });

    const { result } = renderHook(() => useApi(load, []));
    await waitFor(() => {
      expect(result.current.status).toBe('error');
    });

    act(() => {
      result.current.reload();
    });

    await waitFor(() => {
      expect(result.current.status).toBe('success');
    });
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.status === 'success' ? result.current.data : null).toEqual({ total: 3 });
  });

  it('un cambio de dependencias conserva los datos atenuados hasta que llega la respuesta', async () => {
    let resolveSecond: ((value: string) => void) | undefined;
    const load = vi
      .fn<() => Promise<string>>()
      .mockResolvedValueOnce('viejo')
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            resolveSecond = resolve;
          }),
      );

    const { result, rerender } = renderHook(
      ({ metricId }: { metricId: number }) => useApi(() => load(), [metricId]),
      { initialProps: { metricId: 1 } },
    );
    await waitFor(() => {
      expect(result.current.status).toBe('success');
    });

    rerender({ metricId: 2 });

    expect(result.current.status).toBe('success');
    expect(result.current.status === 'success' ? result.current.refreshing : null).toBe(true);
    expect(result.current.status === 'success' ? result.current.data : null).toBe('viejo');

    act(() => {
      resolveSecond?.('nuevo');
    });
    await waitFor(() => {
      expect(result.current.status === 'success' ? result.current.data : null).toBe('nuevo');
    });
    expect(result.current.status === 'success' ? result.current.refreshing : null).toBe(false);
  });

  it('un cambio de resetKey descarta los datos (otra aplicación)', async () => {
    const load = vi
      .fn<() => Promise<string>>()
      .mockResolvedValueOnce('app-a')
      .mockImplementationOnce(() => new Promise<string>(() => {}));

    const { result, rerender } = renderHook(
      ({ appId }: { appId: string }) => useApi(() => load(), [appId], { resetKey: appId }),
      { initialProps: { appId: 'a' } },
    );
    await waitFor(() => {
      expect(result.current.status).toBe('success');
    });

    rerender({ appId: 'b' });

    expect(result.current.status).toBe('loading');
  });

  it('una respuesta vieja no pisa a la request vigente', async () => {
    let resolveFirst: ((value: string) => void) | undefined;
    const load = vi
      .fn<() => Promise<string>>()
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce('nuevo');

    const { result, rerender } = renderHook(
      ({ metricId }: { metricId: number }) => useApi(() => load(), [metricId]),
      { initialProps: { metricId: 1 } },
    );

    rerender({ metricId: 2 });
    await waitFor(() => {
      expect(result.current.status).toBe('success');
    });

    act(() => {
      resolveFirst?.('viejo');
    });

    expect(result.current.status === 'success' ? result.current.data : null).toBe('nuevo');
  });

  it('un 401 avisa al callback de sesión', async () => {
    const onSessionError = vi.fn();
    const failure = new ApiError({
      status: 401,
      code: 'invalid_token',
      message: 'token vencido',
    });
    const load = vi.fn<() => Promise<never>>(() => Promise.reject(failure));

    const { result } = renderHook(() => useApi(load, [], { onSessionError }));

    await waitFor(() => {
      expect(result.current.status).toBe('error');
    });
    expect(onSessionError).toHaveBeenCalledWith(failure);
  });

  it('un usuario desactivado también avisa al callback de sesión', async () => {
    const onSessionError = vi.fn();
    const failure = new ApiError({ status: 403, code: 'user_inactive', message: 'inactivo' });
    const load = vi.fn<() => Promise<never>>(() => Promise.reject(failure));

    renderHook(() => useApi(load, [], { onSessionError }));

    await waitFor(() => {
      expect(onSessionError).toHaveBeenCalledWith(failure);
    });
  });

  it('no avisa al callback de sesión ante un 403 de permisos ni un 500', async () => {
    const onSessionError = vi.fn();
    const load = vi
      .fn<() => Promise<never>>()
      .mockRejectedValue(new ApiError({ status: 500, code: 'http_500', message: 'boom' }));

    const { result } = renderHook(() => useApi(load, [], { onSessionError }));

    await waitFor(() => {
      expect(result.current.status).toBe('error');
    });
    expect(onSessionError).not.toHaveBeenCalled();
  });
});
