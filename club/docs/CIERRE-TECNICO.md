# Cierre técnico del Club Lusitana

Estado a 2026-12-19. Rama `claude/club-talleres-demo`. Proyecto Supabase **Club lusitana** (`asnzoseboxzazxsutrad`, us-east-1). Web: Worker `club-lusitana` en Cloudflare, versión n.º 9.

## Qué está hecho y probado
- Dos tarjetas con casilla de regalo aparte: **Habituales** (10 sellos; el café se entrega en la **undécima compra**, también el mismo día, con un comprobante distinto y válido) y **Mecánicos** (5 sellos; 5 empacaduras en la sexta compra válida, con referencia autorizada). La compra del canje nunca suma al ciclo siguiente.
- **Comprobante obligatorio en ambos clubes** (ajuste vivo `ticket_habituales = required`, `ticket_mecanicos = required`). El administrador puede cambiarlo en Panel → Ajustes. El canje del café lo exige siempre, aunque se apague en las compras normales.
- Alta del cliente sin cuenta de Claude, recuperación en otro teléfono verificando el teléfono registrado, cuentas reales del personal validadas en el servidor, MFA preparado (apagado), CAPTCHA preparado (apagado).
- Protecciones en la base de datos: identificador de acción único, un comprobante pertenece a una sola tarjeta (también con dos cajas a la vez), sellos y canjes no se duplican, movimientos inmutables.
- Un cliente sin acceso de Mecánicos no recibe nada de ese club; el personal ve el historial completo; las referencias de empacadura solo las ve el personal.
- **Las cinco migraciones están aplicadas** en el proyecto real, cada una con reversión y copia de seguridad en `supabase/rollback/`. La quinta (café en la undécima compra) se aplicó el 2026-12-19.
- Pruebas automáticas: reglas, base de datos, seguridad, reversiones, demo, dos navegadores, CSP, auditoría móvil y visual (iPhone SE, iPhone 13, Pixel 7, Galaxy S9+; todo con Chromium, **no** Safari ni Android reales).

## Imprescindible antes de la entrega comercial
1. **Prueba con dos teléfonos físicos** (`docs/PRUEBA-DOS-TELEFONOS.md`): alta, sello visible en la tarjeta, comprobante repetido en otra tarjeta, café en la undécima compra, canje de empacaduras, activar y retirar Mecánicos. Es la única prueba que falta y no puedo hacerla desde aquí.
2. **Referencias reales de empacaduras** que autorice Lusitana (Panel → Ajustes). Hoy hay una de prueba, `EMPACADURAS-5`.
3. **Datos del aviso de privacidad**: razón social, RIF y plazo de conservación, con revisión de un asesor legal (`js/privacidad.js`, `docs/AVISO-PRIVACIDAD.md`).
4. **Cuentas del personal**: una por persona, contraseña de 12 caracteres o más, y la del administrador guardada en un gestor de contraseñas (`docs/SEGURIDAD.md` §3-C).
5. **Plan de pago de Supabase** (copias de seguridad y sin pausa por inactividad). Confirma el precio vigente; yo no he visto ni confirmado ningún cargo y no contraté nada.
6. **Limpieza**: borrar las 2 tarjetas de prueba (9 movimientos, 7 comprobantes) desde el administrador y comprobar que las metas siguen en 10 y 5.
7. **Dirección pública estable** (subdominio del Club, ver `docs/DOMINIO-SUBDOMINIO.md`) y, solo entonces, el **QR definitivo** («Escanea y únete al Club de Talleres Lusitana»).

La decisión de pedir siempre el comprobante en Habituales ya está tomada y aplicada; queda por confirmar con Lusitana cómo registra las compras muy pequeñas.

No son imprescindibles para entregar (se pueden hacer después): segundo factor del administrador, CAPTCHA, Apple Wallet y Google Wallet. Recomendado: hacerlos antes de abrir el Club a mucha gente.

## Estado de producción (2026-12-19)
| Elemento | Valor |
|---|---|
| Worker del Club | `club-lusitana`, versión 9 `8475f4c9-17a7-4b12-9e94-d7b8ab1763f7`, despliegue `9176d340-1022-4eb9-ad07-4b4546356f1d` |
| Versión anterior (para volver) | versión 8 `fc936f17-516c-43d3-b89d-512def59ca56`, despliegue `32245496-6814-4a39-9b01-b0644b222582` |
| URL pública actual | `https://club-lusitana.franduartedesousa.workers.dev/` |
| Metas | Habituales 10, Mecánicos 5, 5 empacaduras de regalo |
| Comprobante | obligatorio en ambos clubes (configurable) |
| Café el mismo día | permitido (configurable) |
| MFA obligatorio | apagado |
| CAPTCHA | apagado |
| Catálogo | 36 productos; Worker `propuesta-inversiones-lusitana` sin cambios por este trabajo |

Cómo volver atrás: Cloudflare → Workers y Pages → `club-lusitana` → Implementaciones → versión 8 → Revertir. La base de datos nueva admite la web anterior. Para revertir también la base, `supabase/rollback/20261221000000_club_same_day_redeem.rollback.sql`.
