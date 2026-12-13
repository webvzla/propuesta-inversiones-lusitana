# «Guardar en Apple Wallet» y «Guardar en Google Wallet»

**Decisión: los botones no están en la demo.** Ninguno de los dos funciona sin cuentas y
credenciales que hoy no existen, y sin un servidor que firme las tarjetas. Un botón que no
guarda nada confundiría al cliente.

Lo de abajo es lo que sé de cómo funcionan ambos sistemas. Apple y Google cambian sus
requisitos y precios: hay que confirmarlo en su documentación oficial antes de contratar.

## Lo que comparten

- **Un servidor que firme.** Las claves privadas no pueden ir en la página. Cada tarjeta se
  firma en el servidor (ver `BACKEND.md`) y el botón solo abre el resultado.
- **Una cuenta de empresa a nombre de Lusitana o de quien la administre.** Quién es el
  titular importa: si la cuenta es de un proveedor, Lusitana no podría llevarse el sistema.
- **El código de la tarjeta como código de barras QR del pase**, para que el personal lo
  escanee igual que en la página.
- **Actualizar el progreso en el teléfono** (que el pase muestre «5 de 8») requiere
  trabajo extra del servidor en ambos casos. Sin eso, el pase muestra datos fijos.

## Apple Wallet

Hace falta:

1. Cuenta en el **Apple Developer Program** (de pago anual; el titular necesita un
   identificador de empresa D-U-N-S si se inscribe como organización).
2. Un **Pass Type ID** y su certificado de firma, más el certificado intermedio de Apple (WWDR).
3. En el servidor, generar el archivo `.pkpass` (un zip con `pass.json`, imágenes y un
   manifiesto firmado) y servirlo con el tipo `application/vnd.apple.pkpass`.
4. Para que el progreso se actualice solo: un servicio web que implemente el protocolo de
   registro de dispositivos de Wallet y envíe notificaciones push a Apple (APNs).
5. Un iPhone para probar. El botón oficial «Añadir a Apple Wallet» se usa con sus reglas de marca.

## Google Wallet

Hace falta:

1. Cuenta en la **consola de Google Pay y Wallet** como emisor (se solicita y Google lo
   aprueba; al principio funciona en modo de prueba con usuarios autorizados).
2. Un **proyecto en Google Cloud** con la API de Google Wallet activada y una **cuenta de
   servicio** con su clave.
3. Crear en la API una **clase** de tarjeta de fidelización y un **objeto** por cliente.
4. En el servidor, firmar un enlace «Guardar en Google Wallet» (un token JWT firmado con la
   clave de la cuenta de servicio) para cada cliente.
5. Para actualizar el progreso: llamar a la API para modificar el objeto del cliente.
6. Un teléfono Android para probar.

## Con dos tarjetas

Serían dos pases distintos por cliente: uno de Habituales (10 sellos) y, solo si el personal activó
el acceso, uno de Mecánicos (5 sellos). Cada uno necesita su propia clase de pase en Apple y en
Google. Desactivar el acceso de mecánico tendría que retirar o invalidar ese pase.

## Qué decidir y qué pedir

| Pendiente | Quién |
| --- | --- |
| ¿Se hace Wallet en el piloto o después? Recomendación: después, cuando la tarjeta web ya funcione en el mostrador | Lusitana y tú |
| Titular de las cuentas de Apple y Google | Lusitana |
| Presupuesto para la cuenta de Apple | Lusitana |
| Servidor del piloto en marcha (`BACKEND.md`) | Desarrollo |
| Imágenes del pase (logo y fondo) en los tamaños que piden Apple y Google | Diseño |

Cuando existan las credenciales, se añaden dos botones a la tarjeta que llevan a
`/wallet/apple` y `/wallet/google` del servidor. Mientras tanto la tarjeta web, con la opción
«Añadir a pantalla de inicio», hace el mismo trabajo en cualquier teléfono.
