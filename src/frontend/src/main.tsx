import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { AuthProvider } from './auth/AuthContext';
import { applyTheme, initialTheme, ThemeProvider } from './theme/ThemeContext';
import './styles.css';

// Antes del primer render, para que no parpadee el tema equivocado.
applyTheme(initialTheme());

const container = document.getElementById('root');
if (container === null) {
  throw new Error('Falta el contenedor #root en index.html');
}

createRoot(container).render(
  <StrictMode>
    <ThemeProvider>
      <AuthProvider>
        <App />
      </AuthProvider>
    </ThemeProvider>
  </StrictMode>,
);
