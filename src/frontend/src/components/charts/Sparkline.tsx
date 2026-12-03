/** Mini tendencia de una serie para los stat tiles (sin ejes ni hover). */

import type { SeriesPoint } from '../../metrics';

interface SparklineProps {
  points: readonly SeriesPoint[];
  color: string;
  /** Dominio fijo opcional (p. ej. 0..1 para disponibilidad). */
  domain?: [number, number];
}

const WIDTH = 120;
const HEIGHT = 36;
const PAD = 3;

export function Sparkline({ points, color, domain }: SparklineProps) {
  if (points.length < 2) {
    return <svg className="spark" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true" />;
  }
  const values = points.map((point) => point.value);
  const min = domain?.[0] ?? Math.min(...values);
  const max = domain?.[1] ?? Math.max(...values);
  const span = max - min || 1;
  const first = points[0].time;
  const last = points[points.length - 1].time;
  const coords = points.map((point) => [
    ((point.time - first) / (last - first || 1)) * WIDTH,
    HEIGHT - PAD - ((point.value - min) / span) * (HEIGHT - PAD * 2),
  ]);
  const line = coords.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  const area = `${line}L${WIDTH},${HEIGHT}L0,${HEIGHT}Z`;

  return (
    <svg className="spark" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
      <path className="area" d={area} style={{ fill: color }} />
      <path
        className="line series-line"
        d={line}
        style={{ stroke: color }}
        pathLength={1}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
