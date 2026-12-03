/**
 * Marca de IntellOps: anillo de observación que gira + pulso.
 * Los colores salen de los tokens `--brand-*` (cambian con el tema); van en
 * `style` porque los atributos de presentación SVG no resuelven `var()`.
 */
export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="brand-ring" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--brand-ring-a)' }} />
          <stop offset="1" style={{ stopColor: 'var(--brand-ring-b)' }} />
        </linearGradient>
      </defs>
      <circle cx="16" cy="16" r="15" style={{ fill: 'var(--brand-bg)' }} />
      <circle
        className="ring"
        cx="16"
        cy="16"
        r="11.5"
        fill="none"
        stroke="url(#brand-ring)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="54 18"
      />
      <path
        d="M8.5 16.5h3.2l2-4.5 3.2 8 2-3.5h4.6"
        fill="none"
        style={{ stroke: 'var(--brand-ink)' }}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Brand({ subtitle }: { subtitle?: string }) {
  return (
    <div className="brand">
      <BrandMark />
      <div>
        IntellOps
        {subtitle !== undefined ? <small>{subtitle}</small> : null}
      </div>
    </div>
  );
}
