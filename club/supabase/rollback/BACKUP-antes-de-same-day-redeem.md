# Copia de seguridad antes de la migración `20261221000000_club_same_day_redeem`

Proyecto: **Club lusitana** (`asnzoseboxzazxsutrad`, us-east-1). Lectura de consulta hecha el 2026-12-19, antes de aplicar nada.

## Qué cambia la migración
1. **Una función:** `public.club_add_event(...)`. El canje del café de Habituales exige siempre comprobante (y serie si se usa) y se valida/reserva como los demás.
2. **Un ajuste:** `club.config.habituales_same_day_redeem` pasa a `true` (valor por defecto de la columna y fila actual). Antes era `false`.
3. **No toca** tablas, datos de clientes, movimientos, comprobantes, metas, premios, permisos, MFA ni el catálogo.

## Estado de producción antes de aplicarla
- Migraciones del Club registradas: `club_lusitana`, `club_mfa`, `club_next_visit`, `club_hide_mechanic`.
- Datos: 2 tarjetas, 9 movimientos, 7 comprobantes; catálogo: 36 productos.
- Configuración: `habituales_same_day_redeem = false` (valor por defecto de la columna: `false`), `mfa_required = false`, comprobantes Habituales opcional / Mecánicos obligatorio, sin serie.

| Dato | md5 |
|---|---|
| `club.events` (9 filas) | `13ef40994617ed04522dd05241c8432e` |
| `club.customers` (2 filas) | `3de941202e839392d20f5745085cfcb6` |
| `club.tickets` (7 filas) | `0c96da0fce59c002d3882712f06ce494` |

| Función | md5 antes | md5 esperado después | Permisos (no cambian) |
|---|---|---|---|
| `public.club_add_event(...)` | `50752c8d87e2e4a0c55318bbb8f6c373` | `4276f7f7c6787baba641e8a179641cda` | `authenticated`, `postgres` |
| `club.card(text,boolean)` | `1810fdbe1e5565a75d2624b29847e11a` | igual | solo `postgres` |
| `club.config_json(boolean)` | `e581dc650d6e1cfb9008cb6019b88548` | igual | solo `postgres` |
| `public.club_save_config(jsonb)` | `d076f2bec052a527ba23089c96857408` | igual | `authenticated`, `postgres` |
| `public.club_get_config()` | `34d9c515e91b3d129f3a24889876adcf` | igual | `anon`, `authenticated`, `postgres` |

El md5 «antes» coincide con el de una base local con las migraciones 1 a 4; el «después», con una con las cinco.

## Cómo volver atrás
1. Ejecuta `supabase/rollback/20261221000000_club_same_day_redeem.rollback.sql` en el proyecto (SQL Editor de Supabase). Restaura `club_add_event`, pone el ajuste y su valor por defecto en `false`.
2. Comprueba que el md5 de `club_add_event` vuelve a `50752c8d…`, que `supabase/checks/club_permisos.sql` no devuelve filas y que las huellas de los datos de la primera tabla solo difieren si ya se entregó algún café nuevo (esos movimientos se conservan).
3. Vuelve el Worker a la versión anterior (Cloudflare → `club-lusitana` → Implementaciones → versión 8 `fc936f17-516c-43d3-b89d-512def59ca56` → Revertir).
4. Los datos no se tocan en ningún sentido.

Probado en `test/db/rollback.test.mjs`: tras revertir, función, permisos y ajuste quedan idénticos; el café ya entregado se conserva; la migración se puede reaplicar (también dos veces seguidas).
