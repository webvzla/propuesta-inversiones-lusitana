# Servidor del Club (Supabase)

**Estado:** el servidor está escrito y probado en local, pero **todavía no está conectado a un proyecto de Supabase**
(no existe aún el proyecto de Lusitana). Hasta entonces la página sigue en modo demostración
(`storage: 'local'`, datos solo en el navegador). Los pasos para conectarlo están en
[`SETUP-SUPABASE.md`](SETUP-SUPABASE.md).

Qué hay en el repositorio:

| Pieza | Archivo |
| --- | --- |
| Base de datos, reglas y permisos | `supabase/migrations/20261213000000_club_lusitana.sql` |
| Almacenamiento de la interfaz contra el servidor | `js/store-api.js` (mismo contrato que `js/store-local.js`) |
| Elige local o servidor | `js/store.js` + `storage` en `js/config.js` |
| Carpeta publicable, con la clave pública | `tools/build-site.mjs` |
| Pruebas de la base de datos | `test/db/db.test.mjs` (40) |
| Prueba de extremo a extremo con dos navegadores | `test/e2e-api.cjs` |

## Cómo está construido

- **Tablas en un esquema privado.** `club.customers`, `club.events`, `club.config`, `club.authorized_refs`,
  `club.staff`, `club.devices`, `club.recovery_codes`, `club.audit`. El esquema `club` no está expuesto por la
  API de Supabase y las tablas tienen RLS activada sin políticas: nadie las lee ni escribe directamente.
- **Todo pasa por 13 funciones `public.club_*`** (`SECURITY DEFINER`, `search_path` vacío) que comprueban en el
  servidor quién llama. Solo `club_get_config` es ejecutable sin sesión; ninguna lo es por `PUBLIC`
  (hay una prueba que lo verifica).
- **Dos tipos de sesión de Supabase Auth**, guardadas por separado en el navegador:
  - *Cliente:* sesión anónima creada al darse de alta. La tarjeta queda vinculada a esa sesión (`club.devices`).
  - *Personal:* correo y contraseña. Solo cuenta si hay una fila activa en `club.staff`; se comprueba en cada llamada,
    así que dar de baja a alguien le quita el acceso al instante.
- **Los movimientos solo se añaden.** Un disparador impide editarlos o borrarlos (salvo al borrar a un cliente a su
  petición). Cada uno guarda la hora del servidor, quién lo hizo y los sellos que quedaron.

### Quién puede qué

| Operación | Quién |
| --- | --- |
| Leer metas y mensaje del premio | Cualquiera (sin las referencias de empacaduras) |
| Crear tarjeta | Una sesión de cliente (máx. 3 tarjetas por sesión) |
| Ver una tarjeta | Su dueño (sesión vinculada) o el personal. Conocer el código **no** da acceso |
| Sumar sello, canjear, anular, activar/desactivar mecánico | Personal activo |
| Buscar clientes, ver actividad reciente, generar código de recuperación | Personal activo |
| Cambiar metas, regalo y referencias autorizadas; borrar a un cliente | Administrador |

## Reglas y protección contra duplicados

Las reglas de `js/core.js` están repetidas en el servidor y una prueba compara 400 operaciones al azar en ambos
(mismos errores, mismos sellos). Habituales: 10 sellos, café disponible al registrar el décimo, sin más sellos
hasta entregarlo. Mecánicos: acceso activado, compra con repuestos de café o rebanadoras, 5 sellos, y la **sexta
compra válida es el canje** (referencia autorizada, no suma al ciclo siguiente).

Cada acción lleva un identificador generado en el panel (`opId`). En `club.events` el par `(code, id)` es clave
primaria: **la base de datos** rechaza repetirlo, y la función responde `duplicate: true` sin hacer nada. Además
se bloquea la fila del cliente mientras se atiende una acción, así que dos pulsaciones simultáneas con
identificadores distintos se resuelven una tras otra (la segunda recibe `REWARD_READY` o `NOT_READY`).
Probado en base de datos (8 canjes a la vez → 1) y en navegador (respuesta de red perdida + reintento → 1 sello).

## Comprobantes: un ticket solo suma una vez

Antes la base de datos solo impedía repetir **la misma acción** (mismo identificador). Dos empleados podían registrar el
mismo ticket con identificadores distintos y sumar dos sellos (comprobado). Ahora cada compra lleva el número de su
comprobante y `club.tickets` tiene clave primaria `(tarjeta, club, serie, número)`: la base de datos rechaza repetirlo
(`DUPLICATE_TICKET`), también cuando llega desde dos cajas a la vez (se atienden una tras otra por el bloqueo de la
tarjeta, y la clave primaria lo garantiza aunque algo se saltara la función).

- El número se normaliza: sin espacios, en mayúsculas y sin ceros a la izquierda (`000123`, `123` y ` 123 ` son el mismo).
- **Serie o caja:** si Lusitana distingue sus comprobantes así, se activa en Ajustes y entonces el número solo es único
  dentro de su serie (`A-50` y `B-50` son distintos). Apagado por defecto: no sabemos si Lusitana la usa.
- **Modo por club** (Ajustes, solo administrador): obligatorio, opcional o no se pide. Por defecto Mecánicos
  **obligatorio** y Habituales **opcional** (una compra de chucherías puede no tener comprobante; sin comprobante no hay
  nada con lo que detectar el duplicado). Es una decisión pendiente de acordar con Lusitana.
- **Canje:** el canje de Mecánicos se hace en una compra y lleva su comprobante. Se comprueba antes que los sellos, así
  que repetir el ticket del canje **no** suma el sello 1 del ciclo siguiente ni entrega un segundo premio. El café de
  Habituales no es una compra y no gasta comprobante.
- **Anular** un movimiento libera su comprobante (para registrarlo bien). Anular un canje devuelve el premio.
- La misma compra puede sumar en Habituales **y** en Mecánicos de la misma tarjeta (cada club tiene su propio
  registro); el mismo comprobante en dos tarjetas distintas **no** se bloquea. Si Lusitana quiere que un comprobante
  solo valga para un cliente, hay que decidirlo y añadir una restricción global.
- El cliente no ve los comprobantes; el personal sí, en el historial de la ficha.

Probado: 600 operaciones al azar (con comprobantes repetidos, anulaciones y canjes) dan el mismo resultado en el
servidor y en `js/core.js`; 12 envíos simultáneos del mismo ticket desde dos cuentas → uno; y, en navegador, dos
cajas pulsando a la vez → un sello, y la otra ve el aviso con quién y cuándo lo registró.

## Recuperar la tarjeta en otro teléfono

El código `LUS-XXXX-XXXX` **solo identifica** la tarjeta (el personal lo lee o lo escanea). Para recuperarla se
exige demostrar que se tiene el teléfono registrado:

1. El cliente pide su código (por WhatsApp o en el mostrador).
2. El personal abre la ficha → «Recuperar la tarjeta en otro teléfono» → genera un código de **8 dígitos, de un solo
   uso, válido 15 minutos**. El panel abre WhatsApp **al número registrado** con el mensaje listo.
3. El cliente escribe su teléfono y ese código en su teléfono nuevo. Hay 5 intentos por código; después queda anulado.
4. Opción «Perdió el teléfono»: cierra la tarjeta en los demás teléfonos.

Los fallos no distinguen entre teléfono desconocido, código malo o caducado. El código se guarda con hash.
Procedimiento para el personal: enviarlo **solo** por WhatsApp al número de la ficha; nunca dictarlo ni entregarlo
en persona.

**Límite actual:** el envío lo hace una persona. Para que sea automático (SMS o WhatsApp al instante) hace falta una
cuenta de mensajería (p. ej. Twilio con WhatsApp Business) y activar el teléfono como método de acceso en Supabase
Auth; tiene coste por mensaje. No se ha hecho porque faltan esas credenciales.

## Seguridad y privacidad

- Código de tarjeta: 8 caracteres al azar sin letras confusas (≈ 8,5 × 10¹¹ combinaciones), generado en el servidor.
- La hora de cada movimiento la pone el servidor.
- Queda constancia (`club.audit`) de ajustes, activaciones, códigos de recuperación y borrados.
- Se guardan nombre, negocio, teléfono y fecha de consentimiento. Hace falta un aviso de privacidad, decidir cuánto
  tiempo se conservan y atender borrados (`club_admin_delete_customer`).
- Un teléfono ya registrado se avisa al darse de alta (`PHONE_EXISTS`): permite averiguar si un número tiene tarjeta.
  Es el coste de evitar tarjetas duplicadas; el riesgo es bajo y se limita con el límite de altas anónimas de Supabase
  y con un captcha (ver `SETUP-SUPABASE.md`).
- Alguien podría registrar el teléfono de otra persona antes que ella. Esa persona lo resuelve con el código de
  recuperación (se vincula a su teléfono real), y el personal puede borrar la ficha falsa.

## Qué NO está probado

- Contra un proyecto real de Supabase (no existe aún): la pasarela de pruebas imita Auth, así que falta verificar con
  el Auth de verdad el alta anónima, el inicio de sesión del personal y la renovación de sesiones.
- En teléfonos físicos: las pruebas usan navegadores simulados (iPhone 13 y Pixel 7), no dispositivos reales.
- Carga: no se han medido tiempos con muchos clientes a la vez (el piloto de un mostrador no lo necesita).

## Opciones de servidor que se descartaron para el piloto

Cloudflare Workers + D1 (habría que escribir las cuentas del personal a mano) y un servidor propio (hay que mantenerlo
y respaldarlo). Supabase en un **proyecto dedicado a Lusitana**, dentro de una organización de Lusitana para poder
traspasarla.
