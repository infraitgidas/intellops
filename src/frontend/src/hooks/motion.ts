/**
 * Utilidades de movimiento y medida.
 *
 * Todo el movimiento del panel respeta `prefers-reduced-motion`: con la
 * preferencia activa los números aparecen en su valor final y no hay
 * transiciones de entrada.
 */

import { useEffect, useRef, useState } from 'react';

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(REDUCED_QUERY).matches;
}

/** `true` si el usuario pidió reducir el movimiento (reacciona a cambios). */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const query = window.matchMedia(REDUCED_QUERY);
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return reduced;
}

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/**
 * Número que "cuenta" desde el valor anterior hasta `target` (easeOutCubic).
 * Devuelve `null` mientras `target` sea `null`.
 */
export function useCountUp(target: number | null, durationMs = 700): number | null {
  const reduced = useReducedMotion();
  const [value, setValue] = useState<number | null>(target);
  const fromRef = useRef<number | null>(target);

  useEffect(() => {
    if (target === null || !Number.isFinite(target)) {
      fromRef.current = target;
      setValue(target);
      return undefined;
    }
    const from = fromRef.current ?? target * 0.6;
    if (reduced || from === target || typeof window.requestAnimationFrame !== 'function') {
      fromRef.current = target;
      setValue(target);
      return undefined;
    }
    let frame = 0;
    const startedAt = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / durationMs);
      const current = from + (target - from) * easeOutCubic(progress);
      setValue(current);
      fromRef.current = current;
      if (progress < 1) {
        frame = window.requestAnimationFrame(tick);
      }
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [target, durationMs, reduced]);

  return value;
}

/** Ancho en px del elemento (ResizeObserver); `fallback` donde no existe. */
export function useElementWidth<T extends HTMLElement>(fallback = 720) {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(fallback);

  useEffect(() => {
    const element = ref.current;
    if (element === null || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver((entries) => {
      const next = Math.round(entries[0]?.contentRect.width ?? 0);
      if (next > 0) {
        setWidth(next);
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return { ref, width };
}
