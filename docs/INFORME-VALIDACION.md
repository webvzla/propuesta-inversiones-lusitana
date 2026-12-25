# Informe de validación previa a producción

Rama `web-completa-optimizada` · Worker de pruebas `lusitana-web-pruebas` · 25-dic-2026

**URL de pruebas:** https://lusitana-web-pruebas.franduartedesousa.workers.dev (con `noindex`)

## Qué se hizo y qué NO se tocó

- Se creó un Worker nuevo, solo de archivos estáticos (sin bindings, sin KV/D1/R2, sin coste adicional), con la rama `web-completa-optimizada`.
- **No se tocó** el Worker de producción (`propuesta-inversiones-lusitana`, sigue en la v5 `df7a0757…`), el Club (`club-lusitana`) ni Supabase. En Supabase solo hubo lecturas del catálogo (GET) y un intento de inicio de sesión con credenciales falsas, rechazado (400). Las escrituras estaban bloqueadas en el propio test.
- Despliegue con un token temporal de Cloudflare limitado a «Workers Scripts: Write». **Revocado al terminar** (ver el final de este documento).

## Versiones del Worker de pruebas

| Versión | ID | Contenido |
|---|---|---|
| v1 | `628df0e3-577b-4fbf-bf7d-7885439e546e` | Rama en `cf3655a` |
| v2 (activa) | `90f83215-c357-46a3-be68-c05be48e8081` | `ab1ec57`: respaldo de fondo para `color-mix()` en Safari antiguo y logo de contacto con carga diferida fiable |

## Comparación con la web actual (producción v5)

Medido contra los dos sitios **desplegados**, alternando las cargas (8 repeticiones, mediana, sin caché), con el catálogo real de Supabase. Archivo: `docs/medicion/ab-remoto.json`.

| Perfil / página | Transferido (KB) | FCP/LCP (ms) | 3D listo (ms) | Bloqueo (TBT, ms) |
|---|---|---|---|---|
| Escritorio · portada | 389 → 327 (−16 %) | 440 → 392 (−11 %) | 6461 → 5717 (−12 %) | 5524 → 4858 (−12 %) |
| Escritorio · molino | 375 → 312 (−17 %) | 412 → 372 (−10 %) | 3386 → 2924 (−14 %) | 2443 → 2388 (−2 %) |
| iPhone emulado (×3, CPU ×4) · portada | 389 → 332 (−15 %) | 676 → 612 (−9 %) | 7788 → 7113 (−9 %) | 6253 → 6032 (−4 %) |
| iPhone emulado · molino | 375 → 312 (−17 %) | 456 → 456 (0 %) | 4678 → 3887 (−17 %) | 3449 → 3231 (−6 %) |

Lectura honesta:

- Lo sólido es el **peso transferido** (−15 a −17 %) y la mejora de la mayoría de tiempos. Son medidas repetibles.
- Los tiempos de «3D listo» y TBT se midieron con renderizado por software (SwiftShader) y CPU limitada artificialmente. Son útiles para comparar entre sí, pero **no equivalen a un iPhone real**, donde la GPU hace ese trabajo y los números absolutos serán mucho menores.
- El número de peticiones sube en +1 en la portada de iPhone (7 → 8) porque el código se parte en trozos con caché de un año; el total transferido baja.
- No se ejecutó Lighthouse contra las URLs remotas (los resultados locales previos están en `docs/medicion/lh-*.json`).

## Cabeceras, caché, compresión (desde Cloudflare)

`tools/medicion/remoto.cjs --pruebas` → **todas las comprobaciones correctas** en la v2. Resultados en `docs/medicion/remoto-pruebas.json` y, para comparar, `remoto-produccion-v5.json`.

| Aspecto | Producción v5 | Pruebas v2 |
|---|---|---|
| CSP | con `'unsafe-inline'` en scripts | sin `'unsafe-inline'` (hashes) |
| HSTS, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy, COOP | presentes | presentes (sin cambios) |
| Compresión | Brotli | Brotli (HTML, JS, JSON) |
| JS/fuentes | `three.module.min.js` y `cafetera.js` sin huella en el nombre | nombres con huella + `max-age=31536000, immutable` |
| Fotos de piezas | `Cache-Control` duplicado | una sola cabecera, `max-age=604800` |
| ETag + `If-None-Match` | ETag en el HTML | ETag y 304 correcto también en los JS con huella |
| `noindex` | no | sí (cabecera, meta y `robots.txt`) |
| `/admin` | `no-store` + `noindex` | `no-store` + `noindex` (sin cambios) |
| TTFB mediano desde el entorno de pruebas | 54 ms | 48–57 ms |

Los TTFB se midieron desde el centro de datos de este entorno, no desde Caracas.

## Pruebas funcionales en el sitio desplegado

`tools/medicion/func.cjs https://lusitana-web-pruebas… remoto` → **44/44 correctas**, con el catálogo real:

- Catálogo: 36 productos desde Supabase (GET 200), todos con foto, contador, buscador (con y sin resultados), filtro por marca, selector de piezas, botones de WhatsApp, modo claro/oscuro.
- Cafetera 3D y molino 3D: arrancan, etiquetas visibles, enlaces de vuelta al catálogo.
- iPhone 390×844 (emulado): sin errores de consola, sin desbordamiento horizontal.
- Panel `/admin`: carga con la CSP completa y sin errores; pantalla de entrada correcta; «Olvidé mi contraseña» cambia de modo; un inicio de sesión con credenciales falsas muestra el error y **no entra** (Supabase responde 400).
- Sin WebGL/ahorro de datos: modo sin 3D, el catálogo sigue funcionando.
- Supabase caído: se muestra el catálogo de respaldo, sin errores de JavaScript.
- Ninguna escritura a Supabase durante toda la prueba.

## Compatibilidad móvil (emulada)

`tools/medicion/moviles.cjs`: 9 tamaños (iPhone SE 320 px, Android 360 px, iPhone 14/15, 15 Pro Max, Pixel 7, iPhone horizontal, iPad vertical y horizontal) × 4 páginas. Archivos: `docs/medicion/moviles-pruebas.json` y `moviles-produccion.json`.

- Pruebas: 0 errores de consola, 0 solapes de etiquetas, sin desbordamiento horizontal en portada, molino ni panel.
- Producción: la portada **desborda 15 px en 5 tamaños de móvil** (anillo giratorio de contacto). Corregido en la versión optimizada.
- `/folleto` desborda en pantallas estrechas en ambas versiones: es un cartel fijo de 1080×1350 px para redes, con `noindex`, no una página móvil. No es un fallo.

## Prueba de recuperación (realizada de verdad)

Sobre el Worker de pruebas: v2 → **v1 → v2**. Tras volver a la v1 el HTML servido era el de la v1 (sin `data-src`); tras avanzar, el de la v2 y `remoto.cjs` volvió a pasar completo. Procedimiento en `docs/RECUPERACION.md`. Historial de despliegues: `0905b186` (v2), `dca697c0` (v1), `4fac4c7c` (v2), `cd22b651` (v1).

## Pendiente o con reservas

1. **Safari/iPhone real.** Todo lo móvil se probó con Chromium emulando iPhone y Android. Este entorno no tiene Safari ni dispositivos. La lista de abajo es la prueba que falta.
2. **Etiquetas en iPhone horizontal.** Dos etiquetas («vapor» y «bandeja») quedan 17 px por debajo del borde en 844×390. Ocurre igual en producción; no se corrigió.
3. **Zonas táctiles pequeñas.** Los enlaces del pie miden unos 20 px de alto y las etiquetas de piezas 31 px (el mínimo recomendado es 32–44 px). Igual en producción; no se corrigió.
4. **Panel de administración con sesión.** Solo se probó la pantalla de entrada y el rechazo de credenciales falsas. Entrar con la cuenta real, crear o editar un producto y subir una foto debe hacerlo el dueño, porque modificaría datos reales.
5. **Dominio.** Aún no hay dominio propio; el Worker de pruebas está en `workers.dev`.

## Comprobaciones manuales sugeridas (iPhone, Safari)

1. Abrir la URL de pruebas desde Safari. Debe cargar en pocos segundos y mostrar la cafetera 3D.
2. Hacer scroll lento por la cafetera: ¿se mueve con fluidez y las etiquetas no se pisan?
3. Tocar una etiqueta de pieza: debe llevar al catálogo con esa pieza filtrada.
4. Abrir `/molino` y repetir los pasos 2 y 3.
5. Catálogo: buscar «bomba», filtrar por marca, abrir una foto y tocar «Cotizar por WhatsApp».
6. Cambiar entre modo claro y oscuro.
7. Girar el teléfono a horizontal en la portada y en el molino.
8. Activar «Ahorro de datos» o «Modo de bajo consumo» y recargar: debe mostrar la versión sin 3D, con el catálogo completo.
9. Abrir `/admin`: debe aparecer la pantalla de entrada. Iniciar sesión **con tu cuenta** (la contraseña la escribes tú) y comprobar que el inventario carga. No modificar nada, o hacerlo solo con un producto de prueba.
10. Comprobar que los datos de contacto y el mapa del pie son correctos.
11. Repetir en un Android con Chrome.
12. Ver el código fuente o inspeccionar: debe haber `noindex` en la cabecera y en `robots.txt`.

## Nada pasó a producción

La versión optimizada no está en el Worker de producción ni en `main`. Para publicarla hace falta tu aprobación explícita y seguir `DESPLIEGUE.md` y `docs/RECUPERACION.md`.
