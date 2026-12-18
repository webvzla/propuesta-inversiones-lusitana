# Despliegue del Club en Cloudflare, 2026-12-18

Worker `club-lusitana` (solo archivos estáticos), cuenta de Cloudflare de Lusitana. **Misma URL**: `https://club-lusitana.franduartedesousa.workers.dev/`. No se creó ningún Worker nuevo.

| | Versión | Despliegue |
|---|---|---|
| Antes (copia guardada) | `1608e10a-c16a-4b3d-84de-d4edbb26ddff` (n.º 3) | `1ca4ea86-b837-4bac-ae7f-4e974c22f4d3` |
| Ahora | `dc5fa76a-d9e8-4b67-9043-477649afc6ed` (n.º 6) | `63f5f963-4da8-4388-8d1d-9ba79ab0afda` |

Contenido: commit `dff8c50`, compilado con `tools/build-site.mjs` para el proyecto `asnzoseboxzazxsutrad`, **sin** CAPTCHA (`siteKey` vacío). Cambiaron 9 archivos respecto a lo anterior: `club.css`, `js/app.js`, `js/cliente.js`, `js/config.js`, `js/personal.js`, `js/store-api.js`, `js/store-local.js`, el nuevo `js/privacidad.js` y la configuración de cabeceras. Las versiones 4 y 5 son intentos intermedios (la 4 salió sin cabeceras y nunca se desplegó; la 5 se desplegó unos segundos y publicaba `/_headers`).

## Cómo volver a la versión anterior
Cloudflare conserva las versiones. En el panel: Workers y Pages → `club-lusitana` → Implementaciones (Deployments) → versión n.º 3 → «Revertir / Rollback». Por API: `POST /accounts/{cuenta}/workers/scripts/club-lusitana/deployments` con `{"strategy":"percentage","versions":[{"version_id":"1608e10a-c16a-4b3d-84de-d4edbb26ddff","percentage":100}]}`. La base de datos no cambia con esto: la versión anterior funciona con ella.

## Qué se comprobó
- Los 24 archivos públicos que sirve el Worker coinciden bit a bit (SHA-256) con `club-dist` del commit `dff8c50`. `/_headers` da 404, una ruta inexistente da 404 y `/index.html` redirige (307) a `/`, como antes.
- Cabeceras de seguridad presentes (CSP con `connect-src` solo hacia el proyecto de Supabase, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` con cámara solo propia, `no-cache`).
- Presentes en lo servido: enlace al aviso de privacidad, pestaña Seguridad (MFA opcional), borrado de tarjeta para el administrador. `demo: false`, `storage: 'api'`, `captcha.siteKey` vacío.
- El Worker del catálogo (`propuesta-inversiones-lusitana`) no se tocó: su último despliegue sigue siendo el del 2026-12-16 16:30 UTC.
- Esta comprobación fue por HTTP desde el servidor de pruebas. No se probó el inicio de sesión real ni nada en teléfonos físicos.
