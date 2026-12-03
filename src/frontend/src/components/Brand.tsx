/** Marca de IntellOps: anillo de observación que gira + pulso. */
export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="brand-ring" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#22d3ee" />
          <stop offset="1" stopColor="#338ced" />
        </linearGradient>
      </defs>
      <circle cx="16" cy="16" r="15" fill="#0f1c24" />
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
        stroke="#e6edf5"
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
