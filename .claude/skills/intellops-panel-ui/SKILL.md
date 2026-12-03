---
name: intellops-panel-ui
description: Sistema de diseño del panel de IntellOps (src/frontend). Usala antes de crear o cambiar cualquier vista, componente, gráfico, color, tipografía o animación del panel, para que todo siga el estilo "Centro de operaciones" y las reglas de dataviz del proyecto.
---

# Panel IntellOps: sistema de diseño

El panel es una SPA en React 19, Vite y TypeScript, sin librerías de UI ni de gráficos.
Los gráficos son SVG propios en `src/components/charts/`. Mantené esto así: el presupuesto
del build es menor a 1 MB raw (`npm run check-size`).

## Estilo: "Centro de operaciones"

- **Tema oscuro.** Los tokens están en `:root` de `src/styles.css`. No uses hex sueltos
  en los componentes: siempre `var(--token)`.
  - Planos: `--bg #0b0f14`, `--surface #10161e`, `--surface-2`, `--surface-3`.
  - Tinta: `--text`, `--text-2`, `--text-3`.
  - Bordes: `--hairline` y `--border`.
- **Acento cian `--accent #22d3ee`.** Solo va en la interfaz: foco, selección, marca,
  botón primario. **Nunca en datos.**
- **Tipografía Geist (UI) + Geist Mono (ejes, horas, URLs).** Son
  `@fontsource-variable`, solo el subconjunto latino normal. Los números van con la
  clase `.tabular`.
- **Textos en castellano rioplatense** ("Ingresá", "Probá"). El formato es `es-AR`
  con reloj de 24 h; todo pasa por `src/format.ts`.

## Reglas de datos (no negociables)

1. **El color sigue a la entidad.** Se define en `src/metrics.ts`:
   - TTFB = `--series-1` (azul).
   - FCP = `--series-2` (naranja).
   - XHR = `--series-3` (verde azulado).

   Un filtro nunca re-pinta las series que quedan.
2. **Los colores de estado están reservados**: `--status-good`, `--status-warning`,
   `--status-serious`, `--status-critical`. Siempre van con ícono + texto (`Badges.tsx`),
   nunca color solo. No se usan para series.
3. **El heatmap usa una rampa secuencial de un solo tono** (`HEAT_RAMP` en
   `charts/scale.ts`), normalizada por fila. El valor real viaja en `aria-label`.
4. **Un solo eje Y, desde 0.** Nada de doble eje: dos magnitudes distintas van en dos
   gráficos.
5. **Líneas de 2 px y grilla hairline.**
   - Con 2 o más series, la leyenda está siempre y también hay etiqueta al final de
     cada línea (se omite si choca con otra).
   - El área bajo la curva va solo con una serie.
6. **Hover obligatorio.**
   - Crosshair que se ajusta al bucket, con un tooltip que muestra todas las series.
   - Navegación con teclado (flechas, Esc).
   - Vista de tabla alternativa.
7. **El texto nunca usa el color de la serie.** El swatch (`.line-key`, `.stat-key`)
   lleva la identidad.
8. **Paletas nuevas:** antes de agregar una serie o cambiar un color, corré el validador
   de la skill `dataviz` contra la superficie oscura (`--surface #10161e`).

## Estados de datos

Toda lectura pasa por `useApi` (`src/hooks/useApi.ts`) y se muestra con `<Panel>`:

- **Primera carga:** `.loading-block` con shimmer, del mismo alto que el contenido final.
- **Refresco** (cada 30 s, `REFRESH_MS`): el contenido queda atenuado
  (`.is-refreshing`), sin vaciarse ni saltar.
- **Cambio de aplicación:** `resetKey` descarta los datos. Nunca se muestran datos de
  una app bajo el nombre de otra.
- **Error:** aviso con "Reintentar". Si hay datos previos, quedan debajo.
- **Vacío:** `<Empty>` con un texto que explica cómo conseguir datos.

## Movimiento

- **Curvas:** `--ease-out` (`cubic-bezier(0.16, 1, 0.3, 1)`) para entradas;
  `--ease-in-out` para loops suaves.
- **Entradas en cascada:** clase `.reveal` con `--i` (70 ms por ítem). Las celdas usan
  `--c` y `--r`.
- **Trazos de línea:** `pathLength={1}` + `stroke-dasharray: 1` + `@keyframes draw`. Solo
  se animan al montar, no en cada refresco.
- **Números:** `useCountUp` (easeOutCubic, 700 ms).
- **Accesibilidad:** todo respeta `prefers-reduced-motion`. El bloque al final de
  `styles.css` lo desactiva. Animaciones nuevas: agregalas ahí si son loops.
- **Animá solo `transform`, `opacity` y `stroke-dashoffset`.** Nada de `width`, `height`
  o `top`.

## Seguridad del panel

- **Login con usuario** (`POST /auth/login`). El JWT vive solo en `sessionStorage`
  (`src/services/session.ts`), nunca en `localStorage`, la URL ni el bundle.
- **Lecturas:** `Authorization: Bearer` + `application_id`. Este es el *read path dual*
  de `require_app_reader` en la API. La API key es solo para la ingesta (agente, sonda).
- **Un 401 o `user_inactive`** cierra la sesión y vuelve al login con un aviso
  (`AuthContext`).

## Checklist antes de commitear

```bash
cd src/frontend
npx tsc --noEmit && npm run lint && npm test && npm run build && npm run check-size
# E2E (en Windows, con el Edge del sistema):
VITE_API_BASE_URL=http://127.0.0.1:8099 npx vite build --outDir dist-e2e
PLAYWRIGHT_CHROMIUM_PATH="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" npx playwright test
```

Mirá el resultado renderizado (capturas con Playwright) antes de darlo por terminado.
El validador de colores no detecta colisiones de etiquetas ni desbordes.
