# Prueba con dos teléfonos físicos · paso a paso

**Esto no lo puede hacer nadie por ti:** las pruebas automáticas usan teléfonos *simulados* (iPhone 13/SE, Pixel 7, Galaxy S9+) y una pasarela de cuentas simulada. Lo que solo se ve en teléfonos reales y con el servidor real es la **cámara**, el **teclado**, el **inicio de sesión de Supabase**, **Turnstile** y la **red móvil**.

## Antes de empezar
- Web nueva subida (la de `club-dist.zip` generado con esta versión) y, si vas a probar MFA, la migración 2 aplicada.
- **Teléfono A = cliente** (de preferencia un iPhone con Safari). **Teléfono B = caja** (de preferencia Android con Chrome). Repite la prueba intercambiando si tienes otro par.
- Una cuenta de personal con su contraseña (y su aplicación de autenticación si activas MFA).
- Dirección de prueba: `https://club-lusitana.franduartedesousa.workers.dev/` (panel: la misma con `#personal` al final).
- Para no hacer 10 compras: en el panel, **Ajustes**, pon temporalmente **meta Habituales = 3** y **meta Mecánicos = 2**, y añade una referencia de prueba de empacaduras (por ejemplo `PRUEBA-1 | Empacadura de prueba`). **Al terminar vuelve a 10 y 5 y borra la referencia de prueba.**
- Anota en cada fallo: hora, modelo del teléfono, navegador, qué pulsaste y el texto exacto del mensaje (o una captura).

## Pruebas obligatorias

| # | Dónde | Qué haces | Qué debe pasar |
|---|---|---|---|
| 1 | A | Abre la dirección. Rellena nombre, negocio y teléfono, marca el consentimiento, pulsa **Obtener mi tarjeta**. | Sale la tarjeta con código `LUS-XXXX-XXXX` y QR. El enlace «Aviso de privacidad» abre aparte sin perder lo escrito. |
| 2 | A | Cierra el navegador por completo y vuelve a abrir la dirección. | La tarjeta sigue ahí (la sesión se guardó). Anota el código. |
| 3 | B | Abre `…/#personal`, entra con tu cuenta (y el código de la aplicación si hay MFA). | Entra al panel. Con una contraseña mal puesta, mensaje claro y no entra. |
| 4 | B | **Registrar**: escribe el código de A a mano y pulsa Buscar. | Aparece la tarjeta de A con sus dos clubes. |
| 5 | B | Pulsa **Escanear con la cámara** y apunta al QR del teléfono A. Si el navegador pide permiso de cámara, acéptalo. | Reconoce el QR y abre la tarjeta. Si no, prueba **Foto del QR** y anota qué falló. |
| 6 | B | En Habituales escribe el comprobante `7001` y pulsa **Sumar sello**. | Toast de éxito y 1 sello. |
| 7 | A | Vuelve a abrir la pestaña o desliza para recargar (también se actualiza sola cada ~20 s). | **La tarjeta de A muestra 1 sello.** ← prueba principal |
| 8 | B | Pulsa **dos veces rápido** Sumar sello con otro comprobante `7002`. | Un solo sello nuevo (total 2), no dos. |
| 9 | A (2.ª tarjeta) | En A, abre una ventana privada y haz el alta de **otra tarjeta con otro teléfono** (p. ej. 0414 000 1111). Anota su código. | Segunda tarjeta creada. |
| 10 | B | Abre la 2.ª tarjeta y registra el comprobante `7001` con **Sumar sello** (también prueba ` 07001 `). | **Rechazado en rojo:** «ya se registró en la tarjeta de…» con nombre y hora. La 2.ª tarjeta queda con 0 sellos. ← prueba principal |
| 11 | B | En la tarjeta de A intenta otra vez `7001` en Habituales. | Rechazado como duplicado de la misma tarjeta. |
| 12 | B | Habituales (meta 3): suma una tercera compra a A con `7003`. | Se completa la tarjeta: «café gratis desbloqueado». |
| 13 | B | Intenta sumar otra compra con `7004`. | No suma mientras el café esté pendiente. |
| 14 | B | Mira el botón del café. | Está desactivado hasta que escribas un comprobante: la undécima compra lo entrega. No se exige otro día. |
| 14b | B | Escribe en comprobante el **mismo número** del último sello y pulsa **Entregar el café**. Luego escribe uno **distinto** y vuelve a pulsar. | El primero se rechaza («ya se registró»). Con el distinto, la tarjeta de A vuelve a 0 (tras recargar en A) y esa compra no suma sello. |
| 15 | B | Mecánicos de A: **Activar tarjeta Club Mecánicos**, y suma 2 compras de repuestos con comprobantes distintos (`8001`, `8002`). | En A aparece la tarjeta Mecánicos con 2/2 y el mensaje «En tu próxima compra de repuestos te regalamos 5 empacaduras de portafiltro». |
| 16 | B | Sexta compra (la siguiente): comprobante `8003`, elige la referencia `PRUEBA-1`, pulsa **Entregar 5 empacaduras**. | Canje registrado, Mecánicos vuelve a 0 y **el canje no suma sello**. |
| 16b | B | Con la tarjeta Mecánicos de A ya con acceso: **Desactivar Club Mecánicos para este cliente**. En A, actualiza o vuelve a abrir la tarjeta. | La pestaña Mecánicos desaparece y A solo ve Habituales. |
| 16c | B | Reactiva con **Activar tarjeta Club Mecánicos**. Actualiza A. | Vuelven las dos pestañas con los mismos sellos de antes. En B, el historial completo de Mecánicos nunca desapareció. |
| 17 | B | Repite el comprobante `8003` como compra. | Rechazado (ya usado): no suma sello al ciclo nuevo. |
| 18 | A | En otro navegador o teléfono, abre la web y pulsa **Escribe tu código**; en B, abre la tarjeta de A y pulsa **Recuperar la tarjeta en otro teléfono… → Generar código de recuperación** (marca «cerrar la tarjeta en los demás teléfonos» en una segunda vuelta); escribe el teléfono de A y el código de 8 cifras. | La tarjeta de A y su progreso aparecen en el otro navegador. Con un código mal puesto, mensaje claro. Con «cerrar sesión en otros teléfonos», el teléfono anterior pierde la tarjeta. |
| 19 | A | Abre `…/#personal` desde el teléfono del cliente. | Solo ve la pantalla de acceso. No puede hacer nada sin cuenta del personal. |
| 20 | A | Activa el modo avión y trata de recargar la tarjeta y de registrar algo en B sin red. | Mensaje de «sin conexión», sin sellos fantasma. Al volver la red, todo cuadra. |
| 21 | B (si hay MFA) | Cierra sesión y entra de nuevo; recarga la página en la pantalla del código. | Pide el código siempre; recargar no se salta el paso. |
| 22 | A y B (si hay CAPTCHA) | Haz un alta nueva y una entrada del personal. | Normalmente no se ve nada; si aparece la verificación, se completa y sigue. |
| 23 | B (admin) | **Ajustes**: restaura metas 10 y 5, borra la referencia de prueba y guarda. Abre cada tarjeta de prueba y pulsa **Borrar esta tarjeta y todos sus datos** (solo aparece al administrador). | Los datos de prueba desaparecen con sus movimientos. |

## Después de la prueba
Envíame: qué pruebas pasaron, cuáles fallaron (con la nota de arriba), modelo y versión de iPhone/Android y navegador. Yo reviso la base de datos y corrijo. **El QR definitivo se genera solo cuando todo esto pase, la dirección pública esté confirmada y Lusitana haya dado las referencias reales de empacaduras.**
