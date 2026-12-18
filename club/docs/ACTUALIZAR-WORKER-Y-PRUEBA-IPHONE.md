# Actualizar el Worker del Club y probar desde el iPhone

**Estado hoy (comprobado):** el Worker `club-lusitana` sirve la versión anterior (sin `privacidad.js`; los archivos no coinciden con el `club-dist.zip` nuevo). La base de datos ya tiene la migración, y la web antigua funciona con ella (probado). Nada urgente: actualizar solo añade el aviso de privacidad, el borrado, el CAPTCHA preparado y el segundo factor.

## A. Subir la versión nueva (elige una)

**Opción 1 — recomendada: que lo haga el chat que desplegó el Worker con Wrangler.** Ese despliegue fue por Wrangler (`source: wrangler`), así que ese chat ya tiene el acceso. Dale este mensaje y el `club-dist.zip` que te envié:
> Descomprime `club-dist.zip` y despliega esa carpeta como los archivos estáticos del Worker `club-lusitana` (la misma cuenta y el mismo nombre; mismo `compatibility_date`). La carpeta incluye `_headers`; debe quedar en la raíz de los archivos estáticos. No toques el Worker del catálogo `propuesta-inversiones-lusitana`. Cuando termine, dime la hora y el identificador del despliegue.

**Opción 2 — desde un ordenador** (no hace falta desde el iPhone): descomprime el zip, abre una terminal en esa carpeta y ejecuta
`npx wrangler deploy --assets . --name club-lusitana --compatibility-date 2026-12-16`
(pide iniciar sesión en Cloudflare en el navegador). Si Wrangler pregunta por un archivo de configuración, indica que no hay. No he podido probar este comando desde aquí.

**Opción 3 — solo iPhone, con otra dirección:** Cloudflare → Workers y Pages → proyecto **Pages** `club-lusitana` (ya existe, vacío) → *Crear implementación* → sube el zip. Queda en `https://club-lusitana.pages.dev`, **otra dirección** distinta de la del Worker; la prueba se haría ahí y luego habría que elegir una sola. No la recomiendo salvo que no puedas usar 1 ni 2.

**Cuando esté subida, dímelo** y compruebo desde aquí que el Worker sirve exactamente los archivos nuevos (comparo huellas, incluidas las cabeceras de seguridad) antes de que pruebes.

## B. Preparar el iPhone
1. Safari, **sin** modo privado salvo para la segunda tarjeta (paso 9 de la guía).
2. Abre `https://club-lusitana.franduartedesousa.workers.dev/`. Si ves lo antiguo, cierra la pestaña y vuelve a abrirla (los archivos no se guardan en caché, pero Safari puede conservar la pestaña).
3. Comprueba la versión: al final del formulario de alta debe verse el enlace **Aviso de privacidad**.
4. Opcional: *Compartir → Añadir a pantalla de inicio* para tener la tarjeta como icono.
5. Cámara: la primera vez que uses «Escanear con la cámara» en el panel, Safari pide permiso; pulsa *Permitir*. Si lo negaste, *Ajustes del iPhone → Safari → Cámara*.

## C. La prueba
Sigue `docs/PRUEBA-DOS-TELEFONOS.md` (23 pasos). Para el iPhone:
- **iPhone = cliente (teléfono A)** y otro teléfono o un ordenador como caja (B). Si solo tienes el iPhone, usa dos navegadores distintos (Safari y Chrome para iOS) con **sesiones separadas**: uno como cliente y otro como panel.
- **No actives el segundo factor todavía.** El MFA obligatorio sigue apagado y no hace falta para esta prueba. La inscripción del administrador se hace después, en una sesión aparte:
  1. Supabase → Authentication → Sign In / Providers → **Multi-Factor**: confirmar que TOTP está activo.
  2. Panel → pestaña **Seguridad** → *Activar verificación en dos pasos*.
  3. En el iPhone no puedes escanear un QR que está en la misma pantalla: abre **«No puedo escanearlo»**, copia la clave, y en Google/Microsoft Authenticator elige *Introducir clave de configuración*.
  4. Escribe el código de 6 cifras. Cierra sesión y entra de nuevo: debe pedir el código.
  5. Solo cuando el administrador haya entrado con código al menos dos veces, y los demás hayan inscrito el suyo, se plantea `mfa_required`. **No se enciende en esta fase.**
- Anota por cada fallo: hora, iPhone y versión de iOS, navegador, y el texto exacto del mensaje.
