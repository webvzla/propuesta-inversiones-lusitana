# Qué falta para guardar compras reales

La demo guarda todo en el `localStorage` del navegador. Eso significa:

- El teléfono del cliente y el panel del personal **no comparten datos**: una compra
  registrada en el panel no aparece en el teléfono del cliente.
- Si el cliente borra los datos del navegador o cambia de teléfono, su tarjeta desaparece.
- El PIN se compara en el navegador: cualquiera que abra las herramientas del navegador lo ve.

Para el piloto en el mostrador hacen falta **cuatro piezas**. La interfaz ya está preparada:
solo hay que escribir `js/store-api.js` con el mismo contrato que `js/store-local.js`, poner
`storage: 'api'` y `demo: false` en `js/config.js`.

## 1. Dirección estable (lo que va en el QR impreso)

Un QR impreso no se puede cambiar. Debe apuntar a una dirección que Lusitana controle, por
ejemplo `https://club.<dominio-de-lusitana>/`, y no a la de un servicio concreto. Si algún día
cambia el alojamiento, se redirige esa dirección y los carteles siguen sirviendo.

Falta: un dominio o subdominio del cliente, y un alojamiento estático con HTTPS para la
carpeta `club/` (Cloudflare Pages, Netlify o GitHub Pages sirven). La web actual no hace falta
tocarla.

## 2. Servidor y base de datos

Cuatro tablas bastan:

| Tabla | Campos |
| --- | --- |
| `customers` | `code` (clave), `name`, `business`, `phone` (único), `created_at`, `mechanic_active`, `mechanic_since` |
| `events` | `id` (único por cliente), `code`, `program` (`habituales` o `mecanicos`), `type` (`purchase`, `redeem`, `void`, `access`), `ts`, `note`, `ref`, `staff_id`, `after_stamps`, `valid`, `consumed_purchase`, `goal`, `gift_qty`, `gift_ref`, `gift_label`, `active` |
| `config` | `habituales_goal`, `mecanicos_goal`, `gift_qty` (una sola fila) |
| `authorized_refs` | `ref` (único, sin distinguir mayúsculas), `label` |

Los movimientos solo se añaden, nunca se editan ni se borran: anular crea un movimiento `void`.
Cada movimiento guarda los sellos que quedaron (`after_stamps`), así cambiar la meta después no
reescribe el pasado. Las reglas de `js/core.js` deben repetirse en el servidor, que es quien manda:

- Habituales: la compra suma un sello; al llegar a la meta el café queda disponible; con el premio
  pendiente **no** se suman más sellos; el canje pone la tarjeta en cero.
- Mecánicos: hay que tener el acceso activado; la compra solo suma si incluye repuestos de café o
  rebanadoras; con la meta completa no se suma, se canjea; el canje exige compra válida y una
  referencia autorizada, **no suma** al ciclo siguiente y deja la tarjeta en cero.

### Doble pulsación y reintentos

Cada acción del panel llega con un identificador (`opId`) generado en el panel. En `events`, `id` es
único por cliente: si llega un identificador que ya existe, el servidor **no hace nada** y responde
como si hubiera salido bien (`duplicate: true`). Un reintento tras un fallo de conexión reutiliza el
mismo identificador. Esto tiene que ser una restricción de la base de datos, no solo del panel.

Operaciones que necesita la API (mismo contrato que `store-local.js`):

| Operación | Quién puede |
| --- | --- |
| Crear cliente → devuelve el código | Cualquiera, con límite de frecuencia y antibots |
| Ver las tarjetas de un cliente por código | Quien conoce el código, con límite de frecuencia |
| Sumar sello, entregar premio, anular, activar o desactivar mecánico | Solo personal con sesión |
| Buscar clientes, ver y cambiar la configuración y las referencias | Solo personal con sesión |

## 3. Acceso del personal de verdad

Sustituir el PIN de demo por cuentas reales validadas en el servidor (correo y contraseña, o
enlace por correo), con la sesión en una cookie segura. Cada movimiento guarda quién lo hizo.
Hay que decidir quién tiene cuenta y cómo se da de baja a alguien que ya no trabaja allí.

## 4. Seguridad y privacidad

- Código de tarjeta: 8 caracteres al azar sin letras confusas (≈ 8,5 × 10¹¹ combinaciones).
  Es el «secreto» del cliente, así que el servidor limita los intentos por dirección IP.
- La hora de cada movimiento la pone el servidor, no el navegador.
- Las tablas no se leen directamente desde fuera: solo a través de las operaciones de arriba.
- Se guardan nombre, negocio y teléfono: hace falta un aviso de privacidad, saber cuánto
  tiempo se conservan y poder borrar a un cliente que lo pida.
- Recuperar la tarjeta con solo el teléfono sería una fuga de datos. Con servidor, el cliente que
  cambia de teléfono entra al QR y escribe su código: recupera sus dos tarjetas y su progreso. Si
  perdió el código, el personal lo busca por nombre o teléfono y se lo reenvía por WhatsApp al número
  registrado (ya está en la ficha del panel). Más adelante se puede automatizar con un código por
  WhatsApp, que tiene coste por mensaje.

## Opciones de servidor

| Opción | A favor | En contra |
| --- | --- | --- |
| **Supabase (proyecto propio de Lusitana)** | Base de datos, cuentas del personal y funciones del servidor en un solo sitio; plan gratuito suficiente para un piloto | Hay que crear la cuenta o proyecto y configurar permisos con cuidado. Un proyecto gratuito se pausa si no se usa |
| **Cloudflare Workers + D1** | Muy barato, sin pausas | Hay que escribir las cuentas del personal a mano |
| **Servidor propio (Node + Postgres/SQLite)** | Control total | Hay que mantenerlo y respaldarlo |

Recomendación para el piloto: Supabase en un proyecto **dedicado a Lusitana**, no
compartido con otros clientes, porque guarda datos personales de sus clientes y la propiedad
de la cuenta debe poder traspasarse.

## Antes de abrirlo al mostrador

1. Dominio y alojamiento con HTTPS.
2. Servidor, tablas, cuentas del personal y límites de frecuencia.
3. `store-api.js` y pruebas con dos teléfonos reales (uno como cliente, otro como personal), incluida la recuperación en un teléfono distinto y el reintento con el mismo identificador.
4. Prueba de seguridad básica: intentar leer o escribir sin sesión, adivinar códigos, repetir
   un canje.
5. Referencias reales de empacaduras, metas y texto de privacidad acordados con Lusitana.
6. Generar el QR definitivo con `tools/make-qr.mjs` (sin `--prueba`) y probarlo impreso.
