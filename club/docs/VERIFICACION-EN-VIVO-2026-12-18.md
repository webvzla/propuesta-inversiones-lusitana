# Verificación en el proyecto real tras aplicar `club_mfa`

Proyecto **Club lusitana** (`asnzoseboxzazxsutrad`, us-east-1). Fecha: 2026-12-18. La migración `20261218000000_club_mfa.sql` se aplicó con autorización expresa, solo en ese proyecto.

**Método.** Cada prueba funcional fue un bloque `DO` pequeño que actúa con las sesiones reales (rol `authenticated`/`anon` y las mismas claims que firma Supabase Auth) y **termina siempre con un error que deshace la transacción**: no deja nada. Se partió en 6 transacciones tras un intento único que agotó el tiempo. Solo se usó al administrador real (`lusitanaimport@gmail.com`) y clientes anónimos temporales.

**Datos antes y después (idénticos):** 1 cliente · 1 movimiento · 0 comprobantes · 1 dispositivo · 1 auditoría · 1 persona del personal · referencia `EMPACADURAS-5` · 3 usuarios (2 anónimos) · 0 factores · ajustes 10/5/5, comprobantes optional/required, sin series · `mfa_required = false` · catálogo 36/19/6/3/1.

| Prueba | Resultado |
|---|---|
| Administrador real, sesión de contraseña | `staff` y `admin` verdaderos, `mfa: off`; guarda ajustes (con la referencia de prueba, deshecho) |
| Alta de dos clientes | Códigos `LUS-…` creados; teléfono repetido → `PHONE_EXISTS` |
| Cliente intenta sellar, buscar o guardar ajustes | `NOT_STAFF` / `NOT_STAFF` / `NOT_ADMIN` |
| Cliente ve su tarjeta, no la ajena; no ve comprobantes | Correcto |
| Mecánicos sin activar | `NO_ACCESS` |
| Mismo comprobante en Habituales y Mecánicos de la **misma** tarjeta | Aceptado en ambos |
| Mismo comprobante en la **misma** tarjeta/club | `DUPLICATE_TICKET` |
| `7001` en una tarjeta y ` 07001 ` en otra (también en Mecánicos) | `TICKET_OTHER_CARD` |
| Reintento con el mismo identificador | `duplicate = true`, sin sello nuevo |
| Mecánicos: 5 sellos, sexta compra como compra | `REWARD_READY` |
| Canje con referencia no autorizada / sin comprobante | `BAD_REF` / `TICKET_REQUIRED` |
| Canje correcto, repetirlo, y usar su comprobante como compra | 1 canje; `DUPLICATE_TICKET` en ambos; 5 compras en total y 0 sellos del ciclo nuevo |
| Habituales: 10 sellos, undécima compra, café, segundo café | `REWARD_READY`; 10 sellos; entrega → 0; `NOT_READY` |
| Recuperación: código del personal, 8 cifras | Teléfono ajeno → `BAD_CODE` (sin acceso); teléfono + código → `ok`; segunda vez → `false`; un cliente no emite códigos (`NOT_STAFF`) |
| MFA: factor verificado simulado, sesión `aal1` | `staff: false`, `mfa: needs_verify`; buscar → `NOT_STAFF`; ajustes → `NOT_ADMIN` |
| MFA: misma cuenta, sesión `aal2` | `staff` y `admin` verdaderos |
| MFA obligatorio encendido (deshecho) sin factor | `needs_enroll`, sin permisos |
| Visitante sin sesión | Solo `club_get_config` (refs ocultas); whoami, mis tarjetas, alta y tablas → permiso denegado |
| Catálogo como visitante | 36 productos, 19 categorías, 6 marcas legibles; `catalogo_internos` y `catalogo_admins` cerradas |
| `club_permisos.sql` | 0 problemas |
| Residuos | Ninguno |

**No se pudo probar en vivo:** dos envíos realmente simultáneos (necesitan dos sesiones HTTP a la vez; la restricción `tickets_one_card` existe y la carrera se prueba en local con 12 cajeros), la cámara, el inicio de sesión real de Supabase con MFA, Turnstile y la red móvil. Eso es la prueba con teléfonos.
