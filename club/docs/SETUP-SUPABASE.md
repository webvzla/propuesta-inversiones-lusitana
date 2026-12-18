# Conectar el Club al proyecto de Supabase de Lusitana

Esto es todo lo que falta para pasar de la demo a una prueba real entre dos teléfonos. Lo marcado con 🔑 es algo
que solo puede hacer o dar el dueño de la cuenta.

## 1. Acceso que falta 🔑

1. **Una organización de Supabase para Lusitana** (supabase.com/dashboard → *New organization*). Hoy la cuenta
   conectada solo tiene la organización «Forja», que contiene otros proyectos; se decidió no mezclar los datos de
   Lusitana ahí. Cuando exista, hay que **volver a autorizar el conector de Supabase** para que esa organización
   aparezca en la sesión (el conector solo ve las organizaciones que se autorizaron).
2. **Plan y facturación** de esa organización. El plan gratuito pausa los proyectos que no se usan durante un tiempo,
   y un mostrador no puede quedarse sin servidor: para el piloto real conviene un plan de pago. Confirmar condiciones y
   precio vigentes en supabase.com/pricing antes de decidir.
3. Con eso, yo creo el proyecto (región elegida: Virginia, `us-east-1`; no se puede cambiar después), aplico la
   migración y dejo la configuración hecha. El servidor pedirá confirmar el coste de crear el proyecto.

## 2. Ajustes que solo se hacen en el panel de Supabase 🔑

El conector no puede cambiarlos; son unos minutos en *Authentication*:

- **Sign In / Providers → Anonymous Sign-Ins: activar** (los clientes usan una sesión anónima).
- **Email: activado**, con *Confirm email* activado. Las cuentas del personal se crean desde *Users → Add user*
  marcando *Auto Confirm User*; nadie del personal se registra por su cuenta.
- **Contraseñas:** longitud mínima alta (12+) y activar la comprobación de contraseñas filtradas si el plan lo permite.
- **Protección contra bots (CAPTCHA):** activar Cloudflare Turnstile o hCaptcha. Hace falta una cuenta en ese servicio y
  pasar su clave a la web. Sin esto, cualquiera puede crear sesiones anónimas en masa (Supabase las limita por IP,
  pero no impide el abuso).
- **URL Configuration → Site URL:** la dirección definitiva del Club.
- Recomendado: **autenticación en dos pasos (MFA) para el administrador.**

## 3. Datos que necesito de Lusitana

- **Cuentas del personal:** correo y nombre de cada persona, y quién es *administrador* (cambia metas, regalo y
  referencias; borra clientes) y quién es *personal* (registra compras y canjes, activa mecánicos). Se dan de alta con:

  ```sql
  select club.add_staff('caja@ejemplo.com', 'Nombre', 'staff');   -- o 'admin'
  select club.deactivate_staff('caja@ejemplo.com');               -- al dejar de trabajar allí
  ```
- **Cómo son sus comprobantes:** qué documento se entrega en cada compra (ticket de caja, factura, nota de entrega),
  si se distinguen por **serie o caja** (entonces se activa en Ajustes) y si las compras pequeñas de Habituales
  (chucherías, refrescos) llevan comprobante. De eso depende que se pueda exigir en cada club. Un comprobante solo vale para una tarjeta: si dos clientes
  comparten una factura (p. ej. una compra de un taller para dos mecánicos), uno de los dos registros se rechaza; hay que
  acordar cómo se maneja ese caso.
- **Referencias de empacaduras autorizadas** (las carga el administrador en Ajustes).
- **Meta y regalo definitivos**, **aviso de privacidad** y **tiempo de conservación** de los datos.
- **Dirección estable** (p. ej. `club.<dominio>`) y dónde se aloja la carpeta publicada.

## 4. Pasos técnicos (cuando exista el proyecto)

```bash
# 1. Base de datos: aplicar supabase/migrations/20261213000000_club_lusitana.sql al proyecto
# 2. Cuentas: crear los usuarios (Auto Confirm) y ejecutar club.add_staff(...) para cada uno
# 3. Carpeta publicable, con la URL y la clave PUBLISHABLE del proyecto (nunca la secreta)
node club/tools/build-site.mjs --url https://<proyecto>.supabase.co --key sb_publishable_xxx
# 4. Publicar club-dist/ en Cloudflare Pages (ver abajo) y comprobar:
node club/tools/make-qr.mjs --url https://club.<dominio>/      # QR definitivo, solo con la URL estable
```

### Cloudflare Pages (alojamiento de la prueba en HTTPS)

`club-dist/` ya incluye `_headers`, que Cloudflare Pages aplica solo: política de seguridad (la página solo puede hablar con
su propio dominio, el proyecto de Supabase y las tipografías), cámara permitida solo para esta página, sin caché en la
portada, los scripts y los estilos (así los teléfonos reciben cada cambio) y sin indexar. Está probado con
`node test/csp-smoke.cjs` (alta, panel, sello y tarjeta con la política activa).

Pasos, con una cuenta de Cloudflare de Lusitana (o la del desarrollador, traspasable después):
1. Crear el proyecto de Pages de subida directa, p. ej. `club-lusitana`; la dirección de prueba será
   `https://club-lusitana.pages.dev` (la definitiva puede ser un dominio propio, p. ej. `club.<dominio>`).
2. Subir la carpeta: `npx wrangler pages deploy club-dist --project-name club-lusitana --branch main`, con un token de API
   de Cloudflare limitado a «Cloudflare Pages: Editar», o arrastrando la carpeta en el panel de Cloudflare.
3. En Supabase (Authentication → URL Configuration) poner esa dirección como *Site URL*.
4. Cada vez que cambie el código: `build-site` de nuevo y volver a subir.

Desde esta sesión de nube hay que permitir el acceso a `api.cloudflare.com` (y guardar el token como credencial del entorno,
nunca en el repositorio) antes de poder subir la carpeta.

> **Antes de abrir al público:** aplicar `20261218000000_club_mfa.sql` (con autorización), activar CAPTCHA y segundo factor siguiendo el orden de `SEGURIDAD.md` §3, y completar el aviso de privacidad. La lista de pruebas con dos teléfonos, más completa que la de abajo, está en `PRUEBA-DOS-TELEFONOS.md`.

## 5. Lista de comprobación con dos teléfonos reales

Antes de imprimir el QR definitivo (un teléfono hace de cliente, otro de mostrador):

1. Alta en el teléfono del cliente desde el QR; el panel encuentra la tarjeta por código, nombre y teléfono.
2. Sello en el panel → el cliente abre o actualiza la tarjeta y lo ve.
3. Escaneo del QR con la cámara en iPhone (Safari) y en Android (Chrome).
4. Café en la décima compra, entrega y vuelta a cero.
5. Activar mecánico, cinco sellos, canje en la sexta compra con una referencia autorizada, vuelta a cero.
6. Doble toque y corte de conexión en mitad de una acción: nada duplicado.
7. Recuperación en un tercer teléfono con el código enviado por WhatsApp al número registrado.
8. Con una cuenta dada de baja: el panel deja de funcionar al instante.
9. Con la sesión de un cliente: intentar sumar sellos o ver otras tarjetas debe fallar (`NOT_STAFF`).
10. Aviso de privacidad visible y botón de borrado probado.

## 6. Mejora opcional: recuperación automática

Sustituir el envío manual por WhatsApp/SMS automático: cuenta de Twilio (o similar) con remitente de WhatsApp aprobado,
activar *Phone* en Supabase Auth y adaptar `recoverCard` en `js/store-api.js`. Tiene coste por mensaje y requiere esas
credenciales; el flujo actual con el personal ya verifica el teléfono sin ellas.
