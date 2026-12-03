/**
 * Fondo decorativo del tema claro, inspirado en el banner del sitio de GIDAS:
 * campo de ceros y unos en perspectiva que deriva lento, y dos olas abajo. La
 * ola de adelante tiene el color de `--bg`, así la banda roja "se derrama"
 * sobre el contenido. Es puramente decorativo (`aria-hidden`).
 */

/** Filas de dígitos deterministas (LCG): el dibujo no cambia entre renders. */
function binaryRows(count: number, length: number): string[] {
  let seed = 1101;
  const next = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  return Array.from({ length: count }, () =>
    Array.from({ length }, () => (next() > 0.5 ? '1' : '0')).join(' '),
  );
}

const ROWS = binaryRows(6, 70);
/** Tamaño de fuente por fila: crece hacia abajo para dar perspectiva. */
const SIZES = [18, 24, 32, 44, 60, 82];

export function GidasBackdrop({ className = '' }: { className?: string }) {
  let y = 0;
  return (
    <div className={`gidas-backdrop ${className}`.trim()} aria-hidden="true">
      <svg className="gidas-binary" viewBox="0 0 1200 320" preserveAspectRatio="xMidYMid slice">
        <g>
          {ROWS.map((row, index) => {
            const size = SIZES[index];
            y += size * 1.15;
            return (
              <text key={index} x={-40 - index * 37} y={y} style={{ fontSize: size, opacity: 0.35 + index * 0.1 }}>
                {row}
              </text>
            );
          })}
        </g>
      </svg>
      <svg className="gidas-wave" viewBox="0 0 1440 120" preserveAspectRatio="none">
        <path className="gidas-wave-back" d="M-80 64 C200 16 500 24 760 58 S1240 106 1520 28 V120 H-80 Z" />
        <path className="gidas-wave-front" d="M0 96 C320 54 600 62 860 90 S1260 114 1440 74 V120 H0 Z" />
      </svg>
    </div>
  );
}
