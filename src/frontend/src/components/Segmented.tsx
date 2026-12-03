/**
 * Control segmentado con indicador deslizante.
 *
 * Cada opción es un `<button aria-pressed>`; el indicador se mide sobre el
 * botón activo y se desliza con una transición CSS (sin librería).
 */

import { useLayoutEffect, useRef, useState } from 'react';

interface Option<T extends string> {
  value: T;
  label: string;
}

interface SegmentedProps<T extends string> {
  label: string;
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
}

export function Segmented<T extends string>({ label, options, value, onChange }: SegmentedProps<T>) {
  const refs = useRef(new Map<T, HTMLButtonElement>());
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const button = refs.current.get(value);
    if (button !== undefined && button.offsetWidth > 0) {
      setThumb({ left: button.offsetLeft, width: button.offsetWidth });
    }
  }, [value, options]);

  return (
    <div className="segmented" role="group" aria-label={label}>
      {thumb !== null ? (
        <span
          className="segmented-thumb"
          aria-hidden="true"
          style={{ width: thumb.width, transform: `translateX(${thumb.left - 3}px)`, left: 3 }}
        />
      ) : null}
      {options.map((option) => (
        <button
          key={option.value}
          ref={(node) => {
            if (node !== null) refs.current.set(option.value, node);
            else refs.current.delete(option.value);
          }}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
