/** Botón para alternar entre tema claro y oscuro. */

import type { MouseEvent } from 'react';
import { useTheme } from '../theme/ThemeContext';
import { Icon } from './Icon';

export function ThemeToggle({ className = '' }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const label = theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro';

  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    toggleTheme({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
  };

  return (
    <button
      type="button"
      className={`btn btn-ghost btn-sm theme-toggle ${className}`.trim()}
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <Icon key={theme} name={theme === 'dark' ? 'sun' : 'moon'} />
    </button>
  );
}
