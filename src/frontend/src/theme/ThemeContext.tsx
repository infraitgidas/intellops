/**
 * Tema claro / oscuro del panel.
 *
 * El tema vive en `data-theme` de `<html>`, y `styles.css` sólo redefine tokens
 * para `[data-theme='light']`. La elección se recuerda en localStorage (no es
 * un dato sensible). Si nunca se eligió, se sigue la preferencia del sistema.
 *
 * El cambio usa la View Transitions API cuando existe: el tema nuevo se revela
 * con un círculo que crece desde el botón. Con "reducir movimiento", o en un
 * navegador sin la API, el cambio es inmediato.
 */

import { createContext, type ReactNode, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';

export type Theme = 'dark' | 'light';

const STORAGE_KEY = 'intellops.theme';

/** Color de la barra del navegador (meta theme-color) para cada tema. */
const THEME_COLOR: Record<Theme, string> = { dark: '#0b0f14', light: '#f4f4f4' };

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function initialTheme(): Theme {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // localStorage bloqueado: se sigue la preferencia del sistema.
  }
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';
}

/** Aplica el tema al documento. Se llama también antes del primer render. */
export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
}

function saveTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Sin persistencia: el tema dura lo que la pestaña.
  }
}

interface ThemeContextValue {
  theme: Theme;
  /** Alterna el tema. `origin` es el punto (en px de viewport) desde donde se revela. */
  toggleTheme: (origin?: { x: number; y: number }) => void;
}

const ThemeContext = createContext<ThemeContextValue>({ theme: 'dark', toggleTheme: () => undefined });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(initialTheme);

  useLayoutEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const toggleTheme = useCallback(
    (origin?: { x: number; y: number }) => {
      const next: Theme = theme === 'dark' ? 'light' : 'dark';
      const commit = () => {
        flushSync(() => setTheme(next));
        applyTheme(next);
      };
      saveTheme(next);

      if (typeof document.startViewTransition !== 'function' || prefersReducedMotion()) {
        commit();
        return;
      }

      const x = origin?.x ?? window.innerWidth / 2;
      const y = origin?.y ?? window.innerHeight / 2;
      const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
      const transition = document.startViewTransition(commit);
      transition.ready
        .then(() => {
          document.documentElement.animate(
            { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
            { duration: 560, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', pseudoElement: '::view-transition-new(root)' },
          );
        })
        .catch(() => undefined);
    },
    [theme],
  );

  const value = useMemo(() => ({ theme, toggleTheme }), [theme, toggleTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
