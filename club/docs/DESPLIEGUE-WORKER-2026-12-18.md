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

---

# Segunda actualización, 2026-12-18 (casilla de regalo y ajustes visuales)

Mismo Worker `club-lusitana`, misma URL. No se creó ningún Worker nuevo, no se tocó Supabase ni el catálogo.

| | Versión | Despliegue |
|---|---|---|
| Antes (la de arriba, commit `dff8c50`) | `dc5fa76a-d9e8-4b67-9043-477649afc6ed` (n.º 6) | `63f5f963-4da8-4388-8d1d-9ba79ab0afda` |
| Ahora (commit `fc77508`) | `aa92a633-86b5-4bf4-b096-4dd6eea9ad53` (n.º 7) | `2aadf23d-11f3-4c58-b0f6-1039fd4f08ff` |

Copia estable previa a los cambios: rama `claude/club-estable-2026-12-18b` (`a3b3c59`).

Cambiaron 4 archivos: `club.css`, `js/ui.js`, `js/cliente.js`, `js/personal.js`. Las reglas (`core.js`), la base de datos y las migraciones no cambian.

## Volver a la versión anterior
Panel de Cloudflare → Workers y Pages → `club-lusitana` → Implementaciones → versión n.º 6 → «Revertir». Por API: `POST …/workers/scripts/club-lusitana/deployments` con `{"strategy":"percentage","versions":[{"version_id":"dc5fa76a-d9e8-4b67-9043-477649afc6ed","percentage":100}]}`.

## Qué se comprobó
- Los 24 archivos públicos del Worker coinciden bit a bit (SHA-256) con `club-dist` del commit `fc77508`; `/_headers` y una ruta inexistente dan 404; `/index.html` redirige a `/`; cabeceras de seguridad presentes.
- El Worker del catálogo sigue en su despliegue del 2026-12-16 (`5d216ef8…`).
- Desde el servidor de pruebas no se pudo abrir la página real en un navegador (la red de esta sesión no llega a Supabase). Lo visual y funcional se probó con una base PostgreSQL local y navegadores simulados (ver el resumen de pruebas).

---

# Tercera actualización, 2026-12-19 (café en la undécima visita y referencias fuera del cliente)

Mismo Worker `club-lusitana`, misma URL. No se creó ningún Worker nuevo ni se tocó el catálogo.

| | Versión | Despliegue |
|---|---|---|
| Antes (commit `fc77508`) | `aa92a633-86b5-4bf4-b096-4dd6eea9ad53` (n.º 7) | `2aadf23d-11f3-4c58-b0f6-1039fd4f08ff` |
| Ahora | `fc936f17-516c-43d3-b89d-512def59ca56` (n.º 8) | `32245496-6814-4a39-9b01-b0644b222582` |

Copia estable previa: rama `claude/club-estable-2026-12-19` (`970e830`). Cambiaron 5 archivos: `js/core.js`, `js/ui.js`, `js/personal.js`, `js/store-api.js`, `js/store-local.js`.

## Orden seguido
1. Copia de seguridad de la base y procedimiento de reversión (`supabase/rollback/BACKUP-antes-de-next-visit.md`).
2. Migración `20261219000000_club_next_visit` aplicada en el proyecto `asnzoseboxzazxsutrad` (registrada como `20261218221935`).
3. Verificación en vivo (permisos, datos, prueba funcional deshecha).
4. Despliegue del Worker.

Entre 2 y 4 la web de la versión 7 siguió funcionando con la base nueva: el servidor solo añade una regla (`SAME_VISIT`) y quita campos de la tarjeta del cliente que esa web ya no mostraba.

## Volver atrás
- **Web:** Cloudflare → Workers y Pages → `club-lusitana` → Implementaciones → versión n.º 7 → «Revertir».
- **Base de datos:** `supabase/rollback/20261219000000_club_next_visit.rollback.sql`, y comprobar las huellas de `BACKUP-antes-de-next-visit.md`.
- Si se revierte solo la base y no la web, el panel mostraría el interruptor del café pero el servidor lo ignoraría. Revierte ambas.

## Qué se comprobó
- Los 24 archivos servidos coinciden bit a bit (SHA-256) con `club-dist`; `/_headers` y una ruta inexistente dan 404; cabeceras de seguridad presentes.
- El Worker del catálogo sigue en su despliegue del 2026-12-16 (`5d216ef8…`).
- En la base real: las cuatro funciones coinciden con las del repositorio, el script de permisos devuelve 0 problemas, las huellas de eventos, tarjetas y comprobantes no cambiaron, el catálogo sigue con 36 productos y no quedó ningún dato de prueba.
