# Club de Talleres Lusitana

Tarjeta digital de fidelización para técnicos, talleres y cafeterías que compran repuestos
Faema, Astoria y Rancilio. Página móvil independiente, sin app: el cliente escanea un QR,
obtiene su tarjeta y la vuelve a ver desde el teléfono. El personal registra compras y
canjes desde un panel con PIN.

**Estado: demostración.** Los datos de prueba se guardan solo en el navegador de quien la
usa. Sirve para enseñar el flujo y acordar meta y beneficio. **Todavía no sirve para el
mostrador**, porque el móvil del cliente y el panel del personal no comparten datos. Lo que
falta está en [`docs/BACKEND.md`](docs/BACKEND.md).

## Probar la demo

1. Escanea el QR de prueba (`qr/prueba/cartel.png`) con la cámara del teléfono.
2. Rellena el alta. Obtienes la tarjeta con su QR y su código `LUS-XXXX-XXXX`.
3. Toca **Abrir el panel del personal** (barra superior), entra con el PIN `1234`,
   escribe el código y pulsa **Registrar compra**.
4. Vuelve a **Ver la tarjeta del cliente**: el sello aparece. Al llegar a la meta
   aparece **Canjear beneficio** en el panel.
5. En **Ajustes** cambias la meta y el beneficio; en **Clientes** hay un botón para cargar
   clientes de prueba.

Dónde probar cada cosa: alta, tarjeta, panel, compras, canje, anulación y ajustes funcionan en
el visor de la vista previa. La **cámara del panel no funciona allí** (el visor la bloquea): usa
el código escrito o **Foto del QR**. En un sitio web normal con HTTPS debería funcionar (Chrome en Android
y Safari en iPhone), pero está pendiente de probar en teléfonos reales.

## Qué hay aquí

| Ruta | Qué es |
| --- | --- |
| `index.html` | Única página: tarjeta del cliente (`/`) y panel del personal (`#personal`) |
| `js/core.js` | Reglas: códigos, progreso, canje, anulación. Con pruebas en `test/` |
| `js/store-local.js` | Almacenamiento de demostración. Se sustituye por `store-api.js` en el piloto |
| `js/config.js` | Nombre, meta y beneficio iniciales, PIN de demo, contacto, `demo: true/false` |
| `tools/make-qr.mjs` | Genera el QR fijo y el cartel imprimible |
| `qr/prueba/` | QR y cartel de prueba (apuntan a la vista previa privada) |
| `docs/BACKEND.md` | Qué falta para guardar compras reales de forma segura |
| `docs/WALLET.md` | Requisitos para Apple Wallet y Google Wallet |

No toca `index.html` de la raíz, la cafetera 3D, el catálogo ni las fotos del cliente.
Cuando se quiera, basta con añadir un enlace a `club/` en el pie de la web.

## Comandos

```bash
node --test club/test/core.test.js            # pruebas de las reglas (18)
node club/test/e2e.cjs                        # flujo completo en un navegador (necesita Playwright y la demo en local)
python3 -m http.server -d club 8000           # verla en local: http://localhost:8000

# QR fijo y cartel (A4, A5 y PNG si hay Playwright instalado)
node club/tools/make-qr.mjs --url https://club.ejemplo.com/ --prueba     # de prueba, con banda roja
node club/tools/make-qr.mjs --url https://club.ejemplo.com/              # definitivo
```

La herramienta rechaza URLs `http://` y, en modo definitivo, direcciones provisionales.
El QR usa corrección de errores nivel Q. Para imprimir: mínimo 3 × 3 cm de QR, tinta oscura
sobre fondo claro, sin recortar el margen blanco.

## Decisiones pendientes con Lusitana

- Nombre definitivo del programa (hoy «Club de Talleres Lusitana»).
- Meta (hoy 8 compras) y beneficio (hoy un texto de prueba). Se cambian desde **Ajustes**.
- Qué cuenta como compra: hoy, un sello por compra, sin importe mínimo.
- Dominio estable para el QR (ver `docs/BACKEND.md`) y quién administra el hosting.
- Quién del personal usará el panel y cómo se dan de alta o baja esas personas.
- Texto de privacidad: qué datos se guardan, cuánto tiempo y cómo se borran.
