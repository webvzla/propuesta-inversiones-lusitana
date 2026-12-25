# Recuperar la versión anterior de la web

La web es solo archivos estáticos: **volver atrás no toca datos** (el catálogo y los usuarios viven en
Supabase y no cambian al desplegar). Cada despliegue de Cloudflare crea una *versión*; recuperar es
apuntar el Worker otra vez a la versión anterior, y tarda segundos.

## Datos de referencia

| | Worker | Versión buena conocida |
| --- | --- | --- |
| Producción | `propuesta-inversiones-lusitana` | **v5** `df7a0757-799d-4662-9f8d-223bcced1a95` (despliegue `8825d7f6-0895-478e-b810-922e29d7c940`, 2026-12-19) |
| Pruebas | `lusitana-web-pruebas` | la que figure como anterior en *Implementaciones* |

Versiones anteriores de producción, por si hiciera falta ir más atrás: v4 `477bbe97-3a4e-4828-9f62-158523220c61`,
v3 `7590adfa-6489-47e8-9a13-2b7fc0a1e97a`.

## Opción 1 · Desde el panel de Cloudflare (la más sencilla, sirve desde el iPhone)

1. Cloudflare → **Workers y Pages** → el Worker (`propuesta-inversiones-lusitana` o `lusitana-web-pruebas`).
2. Pestaña **Implementaciones** (*Deployments*) → en la lista de versiones, la anterior → **Revertir** (*Rollback*) y confirmar.
3. Esperar unos segundos y abrir la web en una pestaña privada. Comprobar con la lista de abajo.

## Opción 2 · Desde la API / `wrangler`

```
npx wrangler rollback df7a0757-799d-4662-9f8d-223bcced1a95 -c wrangler.jsonc          # producción, a la v5
npx wrangler rollback <id-de-version>            -c wrangler.pruebas.jsonc             # pruebas
```

Equivale a `POST /accounts/{cuenta}/workers/scripts/{worker}/deployments` con
`{"strategy":"percentage","versions":[{"version_id":"<id>","percentage":100}]}`.

## Opción 3 · Reconstruir desde Git (si las versiones ya no estuvieran disponibles)

Cloudflare solo conserva las versiones más recientes. La copia permanente es la rama
**`web-completa-produccion`** (commit `6a69dc9`, idéntica a la v5 salvo `assets/og-lusitana.jpg`, que está en la rama optimizada):

```
git checkout web-completa-produccion
npx wrangler deploy        # usa el wrangler.jsonc de esa rama (name: propuesta-inversiones-lusitana)
```

⚠️ Esto **sobrescribe producción**: hacerlo solo para recuperar, y avisando antes.

## Después de recuperar: comprobar

1. `NODE_USE_ENV_PROXY=1 node tools/medicion/remoto.cjs https://<host> recuperacion` (cabeceras, caché, compresión).
2. Abrir portada, molino, catálogo y `/admin` (pantalla de entrada) en el iPhone.
3. Si se recuperó producción, confirmar que la versión activa es la esperada en *Implementaciones*.

## Qué NO hay que hacer

- Desplegar con `npx wrangler deploy` desde la rama optimizada **sin `-c wrangler.pruebas.jsonc`**: el
  `wrangler.jsonc` de la raíz tiene el nombre de producción y lo sobrescribiría.
- Tocar Supabase para «arreglar» un problema de la web: la web no escribe en el catálogo salvo desde `/admin`.
