import { expect, type Page, test } from '@playwright/test';

/**
 * Smoke E2E del panel v2 sobre el build real.
 *
 * La API es el stub de `e2e/stub-api.mjs`: login con usuario y contraseña,
 * lecturas con Bearer + `application_id`, 4 métricas × 3 buckets, 20 corridas
 * de la sonda (una caída) y 2 alertas. Playwright emula `prefers-color-scheme:
 * light`, así que salvo el bloque de tema los tests corren en el tema claro.
 */

const EMAIL = 'ops@gidas.test';
const PASSWORD = 'clave-de-prueba';
const TOKEN_STORAGE = 'intellops.token';

/** Falla cualquier excepción o `console.error` de la página. */
function trackConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text());
    }
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

async function logIn(page: Page, password = PASSWORD): Promise<void> {
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Ingresar' }).click();
}

test('el login aparece primero y no se consulta ninguna lectura', async ({ page }) => {
  const reads: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/metrics/') || path === '/alerts' || path === '/applications') {
      reads.push(request.url());
    }
  });

  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Ingresá al panel' })).toBeVisible();
  await expect(page.getByLabel('Contraseña')).toHaveAttribute('type', 'password');
  await page.waitForTimeout(500);
  expect(reads).toEqual([]);
});

test('una contraseña incorrecta muestra el error y no guarda sesión', async ({ page }) => {
  await page.goto('/');
  await logIn(page, 'otra');

  await expect(page.getByRole('alert')).toContainText('Email o contraseña incorrectos.');
  expect(await page.evaluate((key) => window.sessionStorage.getItem(key), TOKEN_STORAGE)).toBeNull();
});

test('con login válido el resumen pinta KPIs, latencias, alertas y la sonda', async ({ page }) => {
  const consoleErrors = trackConsoleErrors(page);

  await page.goto('/');
  await logIn(page);

  await expect(page.getByRole('heading', { name: 'Resumen', level: 1 })).toBeVisible();
  await expect(page.getByText('Operador GIDAS')).toBeVisible();
  await expect(page.getByLabel('Aplicación')).toHaveValue('11111111-2222-3333-4444-555555555555');

  await expect(page.locator('.chart path.series-line')).toHaveCount(3);
  await expect(page.getByText('TTFB 3,4× por encima de lo esperado')).toBeVisible();
  await expect(page.locator('.strip-cell')).toHaveCount(20);
  await expect(page.locator('.strip-cell.is-down')).toHaveCount(1);
  await expect(page.getByLabel('95,00 %')).toBeVisible();

  expect(consoleErrors).toEqual([]);
});

test('el heatmap pinta una fila por métrica y el tooltip muestra el valor', async ({ page }) => {
  const consoleErrors = trackConsoleErrors(page);

  await page.goto('/');
  await logIn(page);
  await page.getByRole('link', { name: 'Mapa de calor' }).click();

  await expect(page.getByRole('heading', { name: 'Mapa de calor UX', level: 1 })).toBeVisible();
  const ttfb = page.getByRole('group', { name: 'Tiempo al primer byte' });
  await expect(ttfb).toBeVisible();
  await expect(page.getByRole('group', { name: 'Errores de JavaScript' })).toBeVisible();

  await ttfb.getByRole('button', { name: /260 ms/ }).hover();
  await expect(page.getByRole('status')).toContainText('260 ms');

  expect(consoleErrors).toEqual([]);
});

test('las alertas se filtran por estado del envío', async ({ page }) => {
  await page.goto('/');
  await logIn(page);
  await page.getByRole('link', { name: 'Alertas' }).click();

  await expect(page.locator('.alert-item')).toHaveCount(2);
  await page.getByRole('button', { name: 'Fallidas' }).click();
  await expect(page.locator('.alert-item')).toHaveCount(1);
  await expect(page.locator('.alert-item')).toContainText('Falló el envío');
});

test('la sesión sobrevive a una recarga, el token no queda en localStorage y salir lo borra', async ({ page }) => {
  await page.goto('/');
  await logIn(page);
  await expect(page.getByRole('heading', { name: 'Resumen', level: 1 })).toBeVisible();

  await page.reload();

  await expect(page.getByRole('heading', { name: 'Resumen', level: 1 })).toBeVisible();
  const token = await page.evaluate((key) => window.sessionStorage.getItem(key), TOKEN_STORAGE);
  expect(token).not.toBeNull();
  expect(await page.evaluate(() => JSON.stringify({ ...window.localStorage }))).not.toContain(token ?? '');

  await page.getByRole('button', { name: 'Cerrar sesión' }).click();

  await expect(page.getByRole('heading', { name: 'Ingresá al panel' })).toBeVisible();
  expect(await page.evaluate((key) => window.sessionStorage.getItem(key), TOKEN_STORAGE)).toBeNull();
});

test.describe('tema', () => {
  test.use({ colorScheme: 'dark' });

  test('el tema claro se elige en el login, se recuerda al recargar y usa la identidad de GIDAS', async ({ page }) => {
    const consoleErrors = trackConsoleErrors(page);
    const html = page.locator('html');

    await page.goto('/');
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('img', { name: 'GIDAS' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Cambiar a tema claro' }).click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('img', { name: 'GIDAS' })).toBeVisible();

    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'light');

    await logIn(page);
    await expect(page.getByText('GIDAS · UTN FRLP')).toBeVisible();
    await page.getByRole('button', { name: 'Cambiar a tema oscuro' }).click();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByText('Centro de operaciones')).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });
});
