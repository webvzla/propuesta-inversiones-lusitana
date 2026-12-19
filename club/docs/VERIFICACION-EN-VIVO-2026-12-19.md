# Verificación en el proyecto real tras aplicar `club_hide_mechanic`

Proyecto **Club lusitana** (`asnzoseboxzazxsutrad`, us-east-1). Fecha: 2026-12-19. La migración `20261220000000_club_hide_mechanic.sql` se aplicó con autorización expresa, solo en ese proyecto (registrada como `20261219002323:club_hide_mechanic`). Copia y reversión: `supabase/rollback/BACKUP-antes-de-hide-mechanic.md`.

## Estructura
- `club.card(text,boolean)`: md5 `1810fdbe1e5565a75d2624b29847e11a`, el mismo que en la base local con las cuatro migraciones. Permisos sin cambios (solo `postgres`).
- Las funciones `club_get_card`, `club_my_cards`, `club_signup`, `club_recover` y `club_add_event`: md5 y permisos idénticos a los de antes.
- Script `supabase/checks/club_permisos.sql` (equivalente): 0 problemas. Ninguna función interna es ejecutable por `anon` ni `authenticated`.
- Datos intactos: `events` `13ef4099…` (9), `customers` `3de94120…` (2), `tickets` `0c96da0f…` (7), 1 persona del personal, 36 productos. Los dos triggers que hacen inmutables los movimientos siguen activos.
- Avisos de seguridad de Supabase: los mismos de antes (los del catálogo y los esperados de las funciones del Club).

## Prueba funcional (una transacción que se deshace sola; dos clientes y una caja de prueba)
| Caso | Resultado |
|---|---|
| Mismo comprobante en otra tarjeta | `TICKET_OTHER_CARD` |
| Café el mismo día del décimo sello | `SAME_VISIT` |
| Café otro día | entregado; tarjeta en 0; la compra del canje se consume (`consumedPurchase`) y no suma al ciclo nuevo |
| Repetir el comprobante tras el canje de Habituales | `DUPLICATE_TICKET` |
| Mecánicos: 5 compras + canje en la sexta con la referencia autorizada | 5 empacaduras, tarjeta en 0 |
| Repetir el comprobante del canje de Mecánicos | `DUPLICATE_TICKET` |
| Cliente intenta sumarse un sello | `NOT_STAFF` |
| Compra de Mecánicos sin acceso | `NO_ACCESS` |
| Cliente con acceso: ¿referencia de empacadura en su tarjeta? | no (`giftRef`, `giftLabel` ausentes); el personal sí la ve |
| Cliente sin acceso: `club_get_card` y `club_my_cards` | `mechanic = {"active": false}`, 0 movimientos de Mecánicos, la palabra «mecanicos» no aparece; Habituales intacto |
| Personal, con el acceso retirado | historial completo de Mecánicos (8 movimientos) y fecha de activación |
| Acceso devuelto | el cliente vuelve a ver sus 5 compras y el canje |

Después: mismas huellas y conteos que antes (nada quedó guardado).

## Pruebas automáticas (locales, antes de aplicar)
156 pruebas de reglas, base de datos, seguridad y reversión; demo, dos navegadores, seguridad, CSP, auditoría móvil y visual (iPhone SE, iPhone 13, Pixel 7, Galaxy S9+). Todo con Chromium y perfiles de dispositivo, no con Safari ni Android reales.
