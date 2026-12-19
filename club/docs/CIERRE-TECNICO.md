# Cierre técnico del Club Lusitana

Estado a 2026-12-19. Rama `claude/club-talleres-demo`. Proyecto Supabase **Club lusitana** (`asnzoseboxzazxsutrad`, us-east-1). Web: Worker `club-lusitana` en Cloudflare.

## Qué está hecho y probado
- Dos tarjetas con casilla de regalo aparte: **Habituales** (10 sellos; el café se entrega en la **undécima compra**, también el mismo día, con comprobante distinto y válido) y **Mecánicos** (5 sellos; 5 empacaduras en la sexta compra válida, con referencia autorizada). La compra del canje nunca suma al ciclo siguiente.
- Alta del cliente sin cuenta de Claude, recuperación en otro teléfono verificando el teléfono registrado, cuentas reales del personal validadas en el servidor, MFA preparado (apagado), CAPTCHA preparado (apagado).
- Protecciones en la base de datos: identificador de acción único, un comprobante pertenece a una sola tarjeta (también con dos cajas a la vez), sellos y canjes no se duplican, movimientos inmutables.
- Un cliente sin acceso de Mecánicos no recibe nada de ese club; el personal ve el historial completo; las referencias de empacadura solo las ve el personal.
- Migraciones 1–4 aplicadas en el proyecto real; la 5 (café en la undécima compra) está lista y **pendiente de aplicar con autorización**. Cada una con reversión y copia de seguridad en `supabase/rollback/`.
- Pruebas automáticas: reglas, base de datos, seguridad, reversiones, demo, dos navegadores, CSP, auditoría móvil y visual (iPhone SE, iPhone 13, Pixel 7, Galaxy S9+; todo con Chromium, no Safari ni Android reales).

## Imprescindible antes de entregarlo a Lusitana
1. **Aplicar la migración 5 y actualizar el Worker** (misma URL). Lo hago yo con tu autorización.
2. **Prueba con dos teléfonos físicos**: `docs/PRUEBA-DOS-TELEFONOS.md` (alta, sello visible en la tarjeta, comprobante repetido en otra tarjeta, café en la undécima compra, canje de empacaduras, activar y retirar Mecánicos).
3. **Referencias reales de empacaduras** que autorice Lusitana (Panel → Ajustes).
4. **Datos del aviso de privacidad**: razón social, RIF y plazo de conservación, con revisión de un asesor legal (`js/privacidad.js`).
5. **Cuentas del personal**: una por persona, contraseña de 12 caracteres o más, y la del administrador en un gestor de contraseñas.
6. **Plan de pago de Supabase** (copias de seguridad y sin pausa por inactividad). Confirma el precio vigente; yo no he visto ni confirmado ningún cargo.
7. **Decisión de Lusitana sobre los comprobantes de Habituales**: pedirlos siempre. Sin ellos, el café exige uno, pero no se puede comprobar que sea distinto al del décimo sello.
8. **Limpieza**: borrar las tarjetas de prueba desde el administrador y dejar las metas en 10 y 5.
9. **URL pública estable** y, solo entonces, el **QR definitivo** («Escanea y únete al Club de Talleres Lusitana»). Si se cambia de dirección, actualizar la Site URL en Supabase.

No son imprescindibles para entregar (se pueden hacer después): activar el segundo factor del administrador, activar CAPTCHA, Apple Wallet y Google Wallet.
