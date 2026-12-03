import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

// Los tests corren con "reducir movimiento": los números aparecen en su valor
// final sin esperar a la animación.
beforeEach(() => {
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  );
});

// Cada test arranca con el DOM limpio, sin stubs globales y sin sesión guardada
// (D5: `fetch` se stubbea con `vi.stubGlobal` por test, sin MSW).
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.location.hash = '';
});
