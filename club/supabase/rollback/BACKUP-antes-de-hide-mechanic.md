# Copia de seguridad antes de la migración `20261220000000_club_hide_mechanic`

Proyecto: **Club lusitana** (`asnzoseboxzazxsutrad`, us-east-1). Lectura de consulta hecha el 2026-12-19, antes de aplicar nada.

## Qué cambia la migración
- **Una sola función:** `club.card(text, boolean)`. Es la que arma la tarjeta que devuelve la API.
- Con `p_for_staff = false` (teléfono del cliente) y `mechanic_active = false`, la tarjeta omite los movimientos de Mecánicos y la fecha de activación; queda `{"active": false}`.
- Con `p_for_staff = true` (personal) no cambia nada: historial completo.
- **No toca** tablas ni datos (ningún movimiento, sello ni comprobante se borra), permisos, metas, premios, referencias, MFA ni el catálogo.

## Estado de producción antes de aplicarla
- Migraciones registradas: `catalogo_lusitana_inicial`, `catalogo_lusitana_permisos`, `club_lusitana`, `catalogo_lusitana_categorias_marcas_internos`, `club_mfa`, `club_next_visit`.
- Datos: 2 tarjetas, 9 movimientos, 7 comprobantes; catálogo: 36 productos.
- Configuración: `mfa_required = false`, `habituales_same_day_redeem = false`.

| Dato | md5 |
|---|---|
| `club.events` (9 filas) | `13ef40994617ed04522dd05241c8432e` |
| `club.customers` (2 filas) | `3de941202e839392d20f5745085cfcb6` |
| `club.tickets` (7 filas) | `0c96da0fce59c002d3882712f06ce494` |

| Función | md5 antes | md5 esperado después | Permisos (no cambian) |
|---|---|---|---|
| `club.card(text,boolean)` | `b3928486eb7b5e089eef3e2f86cb3a37` | `1810fdbe1e5565a75d2624b29847e11a` | solo `postgres` |
| `public.club_get_card(text)` | `575dc87d416a59a4306b3d70a4356f06` | igual | `authenticated`, `postgres` |
| `public.club_my_cards()` | `d3e3a299f7f07c7e8a0d634db924df92` | igual | `authenticated`, `postgres` |
| `public.club_signup(...)` | `f9243fbbff2f30f2cb3ffe956f67624f` | igual | `authenticated`, `postgres` |
| `public.club_recover(text,text)` | `f416c8a6088cad19cd51bc50800e9dd7` | igual | `authenticated`, `postgres` |
| `public.club_add_event(...)` | `50752c8d87e2e4a0c55318bbb8f6c373` | igual | `authenticated`, `postgres` |

El md5 «antes» coincide con el de una base local con las migraciones 1 a 3 del repositorio; el «después», con una base local con las cuatro.

## Cómo volver atrás
1. Ejecuta `supabase/rollback/20261220000000_club_hide_mechanic.rollback.sql` en el proyecto (SQL Editor de Supabase). Restaura la definición anterior de `club.card`.
2. Comprueba que el md5 de `club.card` vuelve a `b3928486…`, que `supabase/checks/club_permisos.sql` no devuelve filas y que las huellas de los datos de la primera tabla no cambiaron.
3. La web desplegada (Worker versión 8) funciona con las dos versiones de la función: no hay que revertir el Worker.
4. Los datos no se tocan en ningún sentido, así que no hay nada que restaurar: la reversión solo devuelve la forma de la respuesta.

Probado en `test/db/rollback.test.mjs`: tras revertir, funciones y permisos quedan idénticos, la tarjeta del cliente vuelve a ser la de antes, los datos no cambian y la migración se puede reaplicar (también dos veces seguidas).
