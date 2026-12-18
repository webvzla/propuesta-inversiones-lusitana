# Copia de seguridad antes de la migración `20261219000000_club_next_visit`

Proyecto: **Club lusitana** (`asnzoseboxzazxsutrad`, us-east-1). Lectura solo de consulta, hecha antes de aplicar nada.

## Qué cambia la migración
1. Columna nueva `club.config.habituales_same_day_redeem` (boolean, por defecto `false`).
2. Cuatro funciones reemplazadas: `club.config_json`, `club.card`, `public.club_save_config`, `public.club_add_event`.
3. No toca tablas de datos, metas, premios, referencias, permisos ni el catálogo.

## Estado de producción antes de aplicarla
- Migraciones registradas: `catalogo_lusitana_inicial`, `catalogo_lusitana_permisos`, `club_lusitana`, `catalogo_lusitana_categorias_marcas_internos`, `club_mfa`.
- Datos: 2 tarjetas, 9 movimientos, 1 persona del personal, 7 comprobantes; 0 cafés entregados; catálogo: 36 productos.
- Configuración: Habituales 10 · Mecánicos 5 · 5 empacaduras · comprobantes Habituales opcional / Mecánicos obligatorio · sin serie · `mfa_required = false` · referencia autorizada `EMPACADURAS-5`.
- Columnas de `club.config`: `id, habituales_goal, mecanicos_goal, gift_qty, ticket_habituales, ticket_mecanicos, use_series, updated_at, updated_by, mfa_required`.

Huellas de los datos (md5 de todas las filas, para comprobar que no cambian):

| Tabla | md5 |
|---|---|
| `club.events` | `13ef40994617ed04522dd05241c8432e` |
| `club.customers` | `3de941202e839392d20f5745085cfcb6` |
| `club.tickets` | `0c96da0fce59c002d3882712f06ce494` |

Huellas de las funciones que se reemplazan (`md5(pg_get_functiondef(oid))`) y sus permisos:

| Función | md5 | Permisos |
|---|---|---|
| `club.card(text,boolean)` | `4698ab715e53f5534fed56b13c84c4c2` | solo `postgres` |
| `club.config_json(boolean)` | `e0e03eb2aa55c471aa0a9382860cf070` | solo `postgres` |
| `public.club_add_event(text,text,text,text,text,boolean,text,boolean,text,text)` | `299f535d5decc27cf5773aabb981ffdf` | `authenticated`, `postgres` |
| `public.club_save_config(jsonb)` | `0ff4c3c65cf8d5ca4254b9e4eca9c1f2` | `authenticated`, `postgres` |

Estas huellas coinciden con las de una base local construida con las migraciones 1 y 2 del repositorio, y también con lo que queda tras aplicar y revertir la migración 3 (comprobado el 2026-12-19). Por eso el archivo de reversión devuelve exactamente lo que había.

## Cómo volver atrás
1. Ejecuta `supabase/rollback/20261219000000_club_next_visit.rollback.sql` en el proyecto (SQL Editor de Supabase). Restaura las cuatro funciones y sus permisos y borra la columna nueva.
2. Comprueba con `supabase/checks/club_permisos.sql` (no debe devolver filas) y compara las huellas de la tabla de arriba.
3. Vuelve el Worker a la versión anterior (Cloudflare → Workers y Pages → `club-lusitana` → Implementaciones → versión 7 `aa92a633-86b5-4bf4-b096-4dd6eea9ad53` → Revertir).
4. Los movimientos, tarjetas, comprobantes y metas no se tocan en ningún sentido: un café ya entregado con la regla nueva sigue siendo un canje válido para la lógica anterior.

Probado en `test/db/rollback.test.mjs`: tras revertir, funciones, permisos y configuración quedan idénticos, los datos no cambian y la migración se puede reaplicar.
