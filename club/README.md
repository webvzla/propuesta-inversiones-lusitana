# Club de Talleres Lusitana

Dos tarjetas digitales para el móvil, sin app. Un solo QR fijo en el mostrador abre la página del
Club; el cliente obtiene su tarjeta y la vuelve a ver cuando quiera. Solo el personal suma sellos y
entrega premios, desde un panel con PIN.

| Tarjeta | Quién | Cómo suma | Premio |
| --- | --- | --- | --- |
| **Club Clientes Habituales** | Cualquier cliente | Cada visita con compra en la tienda (chucherías, refrescos, ferretería u otros): 1 sello. **10 espacios** | El décimo sello **desbloquea el café gratis**; se entrega en la **undécima compra** (aunque sea el mismo día), siempre con un **comprobante distinto y válido**; no con la misma operación del décimo sello. Esa compra se usa para el café y **no suma sello**: la tarjeta vuelve a cero. El premio se conserva (sin más sellos) hasta que el personal confirme la entrega |
| **Club Mecánicos** | Solo mecánicos que el personal activó | Cada compra con repuestos de máquinas de café o rebanadoras: 1 sello. **5 espacios** | Con los cinco sellos la tarjeta dice «En tu próxima compra de repuestos te regalamos 5 empacaduras de portafiltro». En la **sexta compra válida** el personal registra la entrega; esa compra se gasta en el premio y **no suma** al ciclo nuevo, que empieza en cero |

Los descuentos habituales en repuestos y el café de cortesía de los mecánicos se siguen manejando
aparte: no pasan por esta página.

**Estado: demostración publicada + servidor escrito y probado en local.** La página publicada sigue en modo
demostración (datos solo en el navegador, PIN `1234`), así que el móvil del cliente y el panel del mostrador
**todavía no comparten el progreso**. El servidor real (Supabase: base de datos compartida, cuentas del personal,
permisos validados en el servidor, recuperación verificada por teléfono) ya está en el repositorio y pasa sus
pruebas, pero **aún no está conectado a un proyecto**: falta crear la organización de Lusitana en Supabase.
Ver [`docs/SETUP-SUPABASE.md`](docs/SETUP-SUPABASE.md) y [`docs/BACKEND.md`](docs/BACKEND.md).

## Probar la demo

1. Escanea el QR de prueba (`qr/prueba/cartel.png`) o abre la vista previa. Haz el alta: obtienes la
   tarjeta Habituales con su QR y su código `LUS-XXXX-XXXX`.
2. Toca **Abrir el panel del personal** (barra superior), PIN `1234`, y busca el código.
3. **Habituales:** pulsa *Sumar sello* diez veces. En la décima la tarjeta del cliente muestra «Café gratis
   desbloqueado» y el botón del café queda desactivado hasta que escribas un comprobante distinto al de los
   sellos. Escríbelo (aunque sea el mismo día) y pulsa *Entregar el café*: la tarjeta vuelve a cero y esa
   compra no suma sello. Si repites un comprobante ya usado, el servidor lo rechaza.
4. **Mecánicos:** pulsa *Activar tarjeta Club Mecánicos*. En el teléfono aparece la pestaña
   *Mecánicos*. Marca «incluye repuestos de máquinas de café o rebanadoras» y suma cinco sellos. En la
   sexta compra, el panel ofrece *Entregar 5 empacaduras*: elige la referencia y confirma.
5. *Clientes → Cargar clientes de prueba* crea cuatro clientes en distintas etapas. En *Ajustes* se
   cambian las metas, la cantidad de empacaduras y las **referencias autorizadas**.

La **cámara del panel no funciona en la vista previa** (el visor la bloquea): allí usa el código
escrito o *Foto del QR*. En un sitio web normal con HTTPS debería funcionar, pero está pendiente de
probar en teléfonos reales.

## Cómo está resuelto

- **Un código por cliente**, compartido por sus dos tarjetas. El QR de la tarjeta solo contiene ese código.
- **Acceso de mecánico:** lo activa y desactiva el personal (queda anotado). Sin activación, el cliente
  no ve la tarjeta de Mecánicos. Al desactivar, los sellos se conservan por si se reactiva.
- **Doble pulsación y reintentos:** cada acción lleva su identificador. Repetirla no duplica sellos ni
  canjes; además el panel se bloquea 0,8 s tras cada acción. La misma regla tiene que cumplirla el
  servidor real (`docs/BACKEND.md`).
- **Anular** el último movimiento de un club (también un canje) deja rastro en el historial.
- **Cambio de teléfono:** el cliente entra al QR del mostrador, pulsa «Escribe tu código» y recupera
  tarjetas y progreso. Si perdió el código, el personal lo busca por nombre o teléfono y lo reenvía por
  WhatsApp al número registrado (botón en la ficha). Con almacenamiento local esto solo se puede
  *simular*; con servidor funciona entre teléfonos.
- **Datos de la versión anterior** (una sola tarjeta) se migran solos a Habituales.

## Qué hay aquí

| Ruta | Qué es |
| --- | --- |
| `index.html` | Única página: tarjetas del cliente (`/`) y panel del personal (`#personal`) |
| `js/core.js` | Reglas de los dos clubes. 54 pruebas en `test/core.test.js` |
| `js/store-local.js` | Almacenamiento de demostración (navegador) |
| `js/store-api.js` | Almacenamiento real contra Supabase (mismo contrato), CAPTCHA (Turnstile) y segundo factor. `js/store.js` elige uno u otro según `storage` |
| `js/privacidad.js` | Aviso de privacidad **editable** (borrador) → página `#privacidad` y `docs/AVISO-PRIVACIDAD.md` |
| `js/config.js` | Nombre, metas iniciales, PIN de demo, contacto, `demo` y `storage: 'local' \| 'api'`, datos del servidor |
| `supabase/migrations/` | Base de datos, reglas y permisos del servidor: `…club_lusitana.sql`, `…club_mfa.sql` (segundo factor), `…club_next_visit.sql` (café en la visita siguiente, sin referencias al cliente) y `…club_hide_mechanic.sql` (sin acceso de Mecánicos el servidor no envía nada de ese club al cliente); cada una con su reversión en `supabase/rollback/` |
| `tools/build-site.mjs` | Prepara la carpeta que se publica, con la URL y la clave pública del proyecto |
| `tools/make-qr.mjs` | Genera el QR fijo y el cartel imprimible |
| `qr/prueba/` | QR y cartel de prueba (no se han tocado: siguen apuntando a la misma vista previa) |
| `docs/BACKEND.md` | Cómo está construido el servidor, permisos, recuperación, qué no está probado |
| `docs/SETUP-SUPABASE.md` | Accesos y pasos que faltan para conectar el proyecto de Lusitana |
| `docs/SEGURIDAD.md` | Revisión de seguridad, riesgos que quedan y qué activar a mano (CAPTCHA, MFA, contraseñas) |
| `docs/PRUEBA-DOS-TELEFONOS.md` | Pruebas obligatorias con dos teléfonos físicos, paso a paso |
| `docs/PREGUNTAS-LUSITANA.md` | Preguntas y decisiones para presentar a Lusitana |
| `docs/AVISO-PRIVACIDAD.md` | El aviso de privacidad en texto (se genera desde `js/privacidad.js`) |
| `docs/WALLET.md` | Requisitos para Apple Wallet y Google Wallet |

No toca la web principal, la cafetera 3D ni el catálogo.

## Comandos

```bash
node --test club/test/core.test.js     # reglas (54 pruebas)
python3 -m http.server -d club 8765 &  # la demo en local
node club/test/e2e.cjs                 # flujo completo en móvil, modo demo (necesita Playwright)

# Servidor real, en local (necesita postgresql-16, el binario de PostgREST y Playwright)
cd club && npm i
node test/csp-smoke.cjs                                          # la política de seguridad de _headers no rompe la página
node --test test/db/db.test.mjs test/db/security.test.mjs       # base de datos: permisos, RLS, reglas, duplicados, comprobantes, recuperación, MFA
PGRST_BIN=/ruta/postgrest node test/e2e-security.cjs            # CAPTCHA, segundo factor, aviso de privacidad y borrado
PGRST_BIN=/ruta/postgrest node test/mobile-audit.cjs            # revisión móvil: desbordes, toques de 44 px, letra de 16 px
node tools/privacy-doc.mjs --check                              # el aviso en texto coincide con js/privacidad.js
PGRST_BIN=/ruta/postgrest node test/e2e-api.cjs                  # dos navegadores independientes contra Postgres + PostgREST
node tools/build-site.mjs --url https://<proyecto>.supabase.co --key sb_publishable_xxx [--captcha-site-key 0x…]   # carpeta publicable

# QR fijo y cartel (A4, A5 y PNG si hay Playwright)
node club/tools/make-qr.mjs --url https://club.ejemplo.com/ --prueba   # de prueba, con banda roja
node club/tools/make-qr.mjs --url https://club.ejemplo.com/            # definitivo
```

## Decisiones tomadas (revisables)

- Un cliente nunca recibe la tarjeta de Mecánicos sin que el personal la active.
- El personal suma la compra en cada club por separado: una compra de repuestos de un mecánico puede
  sumar en Mecánicos, en Habituales, en ambos o en ninguno.
- Con el café pendiente (10 de 10) no se suman más sellos hasta confirmar la entrega, que se hace en la undécima compra, el mismo día si hace falta, con un comprobante distinto y válido (siempre obligatorio para el café). En Ajustes el administrador puede volver a exigir otro día natural (hora de Caracas).
- Para entregar las empacaduras hay que elegir una referencia de la lista autorizada. La demo trae
  una de ejemplo (`EJEMPLO-1`); **Lusitana debe cargar las reales** en Ajustes.
- Meta, cantidad de empacaduras y referencias se cambian desde Ajustes sin tocar código.
- Cada compra lleva el número de su comprobante. **Un comprobante solo vale para una tarjeta** (gana el primer
  registro, aunque lo envíen dos empleados a la vez) y suma **una vez por club** de esa tarjeta: puede contar en
  Habituales y en Mecánicos si la compra cumple las reglas de ambos. Obligatorio en Mecánicos y opcional en Habituales por defecto; la serie o caja
  se activa en Ajustes si Lusitana la usa. Ver `docs/BACKEND.md`.

## Pendiente antes de usarlo en el local

1. **Crear la organización y el proyecto de Supabase de Lusitana**, aplicar la migración, dar de alta al personal y
   publicar con `build-site.mjs` (`docs/SETUP-SUPABASE.md`). Sin esto el progreso no se comparte entre teléfonos.
2. Probar contra el Auth real de Supabase y con dos teléfonos físicos (las pruebas actuales usan navegadores
   simulados y una pasarela que imita las cuentas).
3. Dominio estable para el QR impreso y generar el definitivo con `tools/make-qr.mjs`.
4. Referencias reales de empacaduras y quién del personal es administrador o personal normal.
5. Aviso de privacidad y probar la cámara en iPhone y Android reales.
6. Opcional: envío automático del código de recuperación por WhatsApp/SMS (hoy lo envía el personal).
