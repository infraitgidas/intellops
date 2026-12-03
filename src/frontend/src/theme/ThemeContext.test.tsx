import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeToggle } from '../components/ThemeToggle';
import { initialTheme, ThemeProvider } from './ThemeContext';

function stubColorScheme(light: boolean) {
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: query.includes('prefers-reduced-motion') || (light && query.includes('prefers-color-scheme: light')),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  );
}

afterEach(() => {
  delete document.documentElement.dataset.theme;
});

describe('initialTheme', () => {
  it('sin elección guardada sigue la preferencia del sistema', () => {
    expect(initialTheme()).toBe('dark');
    stubColorScheme(true);
    expect(initialTheme()).toBe('light');
  });

  it('la elección guardada gana sobre el sistema', () => {
    stubColorScheme(true);
    window.localStorage.setItem('intellops.theme', 'dark');
    expect(initialTheme()).toBe('dark');
  });

  it('ignora valores guardados inválidos', () => {
    window.localStorage.setItem('intellops.theme', 'sepia');
    expect(initialTheme()).toBe('dark');
  });
});

describe('ThemeToggle', () => {
  it('alterna el tema del documento y recuerda la elección', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );

    expect(document.documentElement.dataset.theme).toBe('dark');
    await user.click(screen.getByRole('button', { name: 'Cambiar a tema claro' }));

    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem('intellops.theme')).toBe('light');
    await user.click(screen.getByRole('button', { name: 'Cambiar a tema oscuro' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('actualiza el meta theme-color', async () => {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Cambiar a tema claro' }));
    expect(meta.content).toBe('#f4f4f4');
    meta.remove();
  });
});
