/** Ingreso con email y contraseña (JWT de la API). */

import { type FormEvent, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import gidasLogo from '../assets/gidas-logo.png';
import { Brand } from '../components/Brand';
import { GidasBackdrop } from '../components/GidasBackdrop';
import { Icon } from '../components/Icon';
import { ThemeToggle } from '../components/ThemeToggle';
import { isApiError } from '../services/api';
import { useTheme } from '../theme/ThemeContext';

function loginErrorMessage(error: unknown): string {
  if (isApiError(error)) {
    if (error.status === 401) return 'Email o contraseña incorrectos.';
    if (error.code === 'user_inactive' || error.status === 403) {
      return 'Tu usuario está desactivado. Pedile a un administrador que lo habilite.';
    }
    if (error.status === 429) return 'Demasiados intentos. Esperá un minuto y probá de nuevo.';
    if (error.status === 0) return 'No se pudo conectar con la API. Revisá la red o la VPN.';
    if (error.status === 422) return 'Revisá el formato del email.';
    return error.message;
  }
  return error instanceof Error ? error.message : 'No se pudo ingresar.';
}

export function LoginView() {
  const { signIn, notice } = useAuth();
  const { theme } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
    } catch (caught) {
      setError(loginErrorMessage(caught));
      setAttempt((current) => current + 1);
      setPending(false);
    }
  };

  return (
    <main className="login">
      <div className="login-tools">
        <ThemeToggle />
      </div>
      {theme === 'light' ? (
        <div className="login-hero">
          <GidasBackdrop />
          <p className="login-hero-title">
            Grupo GIDAS <span>UTN La Plata</span>
          </p>
        </div>
      ) : null}
      <div className="login-grid" aria-hidden="true" />
      <div className="login-glow" aria-hidden="true" />
      <svg className="login-trace" viewBox="0 0 1200 120" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="trace-gradient" x1="0" x2="1">
            <stop offset="0" style={{ stopColor: 'var(--brand-ring-a)', stopOpacity: 0 }} />
            <stop offset="0.5" style={{ stopColor: 'var(--brand-ring-a)', stopOpacity: 0.9 }} />
            <stop offset="1" style={{ stopColor: 'var(--brand-ring-b)', stopOpacity: 0 }} />
          </linearGradient>
        </defs>
        <path
          pathLength={1}
          d="M0 70 H360 L384 70 L398 40 L414 98 L430 22 L446 84 L458 70 H640 L660 70 L672 56 L686 82 L698 70 H1200"
        />
      </svg>

      <section className="login-card" aria-labelledby="login-title">
        {theme === 'light' ? (
          <div className="login-gidas">
            <img src={gidasLogo} alt="GIDAS" width={150} height={45} />
            <p>
              <strong>IntellOps</strong> · Observabilidad de la experiencia
            </p>
          </div>
        ) : (
          <Brand subtitle="Observabilidad de la experiencia" />
        )}
        <h1 id="login-title">Ingresá al panel</h1>
        <p className="lede">Latencias, mapa de calor, sonda y alertas de tus aplicaciones.</p>

        <form
          key={attempt}
          className={`login-form${attempt > 0 && error !== null ? ' shake' : ''}`}
          onSubmit={onSubmit}
          noValidate
        >
          {error !== null ? (
            <div className="notice notice-error" role="alert">
              <Icon name="warning" />
              <span>{error}</span>
            </div>
          ) : notice !== null ? (
            <div className="notice notice-info" role="status">
              <Icon name="info" />
              <span>{notice}</span>
            </div>
          ) : null}

          <div className="field">
            <label htmlFor="login-email">
              <Icon name="user" size={14} />
              Email
            </label>
            <input
              id="login-email"
              className="input"
              type="email"
              autoComplete="username"
              required
              autoFocus
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="login-password">
              <Icon name="lock" size={14} />
              Contraseña
            </label>
            <input
              id="login-password"
              className="input"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={pending || email.trim() === '' || password === ''}
          >
            {pending ? 'Ingresando…' : 'Ingresar'}
          </button>
        </form>

        <p className="login-foot">El acceso es por usuario. La sesión dura 30 minutos y se cierra al cerrar la pestaña.</p>
      </section>
    </main>
  );
}
