import { describe, expect, it } from 'vitest';
import { HEAT_RAMPS, linePath, nearestIndex, niceTicks, rampColor, typicalStep } from './scale';

describe('escalas de los gráficos', () => {
  it('niceTicks arranca en 0 y cubre el máximo con pasos redondos', () => {
    expect(niceTicks(870)).toEqual([0, 250, 500, 750, 1000]);
    expect(niceTicks(0.7)).toEqual([0, 0.2, 0.4, 0.6, 0.8]);
    expect(niceTicks(0)[0]).toBe(0);
  });

  it('nearestIndex encuentra el bucket más cercano', () => {
    const xs = [0, 10, 20, 30];
    expect(nearestIndex(xs, 14)).toBe(1);
    expect(nearestIndex(xs, 16)).toBe(2);
    expect(nearestIndex(xs, -5)).toBe(0);
    expect(nearestIndex(xs, 99)).toBe(3);
    expect(nearestIndex([], 1)).toBe(-1);
  });

  it('linePath corta la línea donde faltan buckets', () => {
    const points = [0, 60, 120, 600, 660].map((time) => ({ x: time, y: 1, time }));
    const step = typicalStep(points.map((p) => p.time));

    expect(step).toBe(60);
    expect(linePath(points, step).match(/M/g)).toHaveLength(2);
  });

  it('rampColor va de oscuro a claro y tolera valores fuera de rango', () => {
    const ramp = HEAT_RAMPS.dark;
    expect(rampColor(ramp, 0)).toBe('rgb(21, 40, 63)');
    expect(rampColor(ramp, 1)).toBe('rgb(182, 213, 248)');
    expect(rampColor(ramp, 7)).toBe(rampColor(ramp, 1));
    expect(rampColor(ramp, Number.NaN)).toBe(rampColor(ramp, 0));
  });
});
