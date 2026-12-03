/** Escalas y ticks mínimos para los gráficos SVG del panel. */

export type Scale = (value: number) => number;

export function linear(domain: [number, number], range: [number, number]): Scale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0 || 1;
  return (value) => r0 + ((value - d0) / span) * (r1 - r0);
}

/** Paso "lindo" (1, 2, 2.5, 5 × 10^n) para ~`count` ticks entre 0 y `max`. */
export function niceStep(max: number, count = 4): number {
  if (!(max > 0)) {
    return 1;
  }
  const raw = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const nice = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  return nice * magnitude;
}

/** Ticks desde 0 hasta cubrir `max` (el dominio arranca en la línea base). */
export function niceTicks(max: number, count = 4): number[] {
  const step = niceStep(max, count);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks: number[] = [];
  for (let value = 0; value <= top + step / 2; value += step) {
    ticks.push(Number(value.toFixed(6)));
  }
  return ticks;
}

/**
 * Hasta `count` instantes repartidos en [start, end], alineados a minutos,
 * sin repetidos y siempre dentro del rango.
 */
export function timeTicks(start: number, end: number, count = 5): number[] {
  if (!(end > start)) {
    return [start];
  }
  const ticks: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const value = start + ((end - start) * index) / (count - 1);
    const rounded = Math.min(end, Math.max(start, Math.round(value / 60_000) * 60_000));
    if (!ticks.includes(rounded)) ticks.push(rounded);
  }
  return ticks;
}

/** Descarta ticks que quedarían a menos de `minGap` px del anterior. */
export function spacedTicks(ticks: readonly number[], x: Scale, minGap: number): number[] {
  const kept: number[] = [];
  for (const tick of ticks) {
    const previous = kept[kept.length - 1];
    if (previous === undefined || x(tick) - x(previous) >= minGap) kept.push(tick);
  }
  return kept;
}

/** Índice del valor de `sorted` más cercano a `target` (búsqueda binaria). */
export function nearestIndex(sorted: readonly number[], target: number): number {
  if (sorted.length === 0) {
    return -1;
  }
  let low = 0;
  let high = sorted.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sorted[mid] < target) low = mid + 1;
    else high = mid;
  }
  if (low > 0 && Math.abs(sorted[low - 1] - target) <= Math.abs(sorted[low] - target)) {
    return low - 1;
  }
  return low;
}

/** Paso típico entre puntos (mediana), para cortar la línea en huecos. */
export function typicalStep(times: readonly number[]): number {
  if (times.length < 2) {
    return Number.POSITIVE_INFINITY;
  }
  const gaps = times.slice(1).map((time, index) => time - times[index]).sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

/** Path SVG de una serie; corta la línea donde falta más de 2,5 pasos. */
export function linePath(
  points: readonly { x: number; y: number; time: number }[],
  step: number,
): string {
  let path = '';
  points.forEach((point, index) => {
    const gap = index > 0 ? point.time - points[index - 1].time : 0;
    const command = index === 0 || gap > step * 2.5 ? 'M' : 'L';
    path += `${command}${point.x.toFixed(1)},${point.y.toFixed(1)}`;
  });
  return path;
}

/** Interpolación lineal en una rampa de colores hex (t en 0..1). */
export function rampColor(stops: readonly string[], t: number): string {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0));
  const position = clamped * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(position));
  const local = position - index;
  const from = hexToRgb(stops[index]);
  const to = hexToRgb(stops[index + 1]);
  const mix = from.map((channel, i) => Math.round(channel + (to[i] - channel) * local));
  return `rgb(${mix[0]}, ${mix[1]}, ${mix[2]})`;
}

function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/**
 * Rampas secuenciales azules del heatmap, una por tema. En los dos casos "poco"
 * es el paso más cercano a la superficie y "mucho" el más contrastado:
 * - oscuro: oscuro → claro;
 * - claro: pasos 100 → 700 de la rampa azul de dataviz.
 */
export const HEAT_RAMPS = {
  dark: ['#15283f', '#173b63', '#1b4f88', '#2366b3', '#338ced', '#6aabf1', '#b6d5f8'],
  light: ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'],
} as const satisfies Record<'dark' | 'light', readonly string[]>;
