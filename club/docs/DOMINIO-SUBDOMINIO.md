# Dirección pública del Club: subdominio del dominio de Lusitana

Plan: el dominio definitivo se comprará para la página principal de Lusitana y el Club vivirá en un subdominio, por ejemplo `club.<dominio-de-lusitana>`. **No he comprado ningún dominio ni contratado nada.** Los pasos de abajo los haces tú en los paneles; el nombre `club.` es solo una propuesta.

## Por qué importa decidirlo antes del QR
- El QR impreso lleva escrita la dirección. Si cambia, hay que reimprimirlo. Por eso el QR definitivo se genera **solo cuando el subdominio ya cargue el Club**.
- Una tarjeta se guarda en el teléfono por dirección web. Quien se registre en `…workers.dev` y luego entre por `club.<dominio>` verá una pantalla vacía y tendrá que **recuperar su tarjeta** con el teléfono registrado. Las tarjetas de ahora son de prueba; **los clientes reales deben darse de alta solo en la dirección definitiva**.

## Pasos
1. **Comprar el dominio** (lo haces tú, a nombre de Lusitana). Conviene que el DNS quede en la misma cuenta de Cloudflare que el Worker: así el subdominio se conecta sin tocar registros a mano.
2. **Añadir el dominio a Cloudflare** si aún no está: *Add a domain* y cambiar los servidores de nombres en el registrador. Hasta que Cloudflare lo marque como activo, no sigas.
3. **Conectar el subdominio al Worker del Club**: Workers y Pages → `club-lusitana` → *Settings → Domains & Routes → Add → Custom domain* → `club.<dominio>`. Cloudflare crea el DNS y el certificado HTTPS. No hace falta crear otro Worker ni redesplegar la web.
4. **Supabase** (proyecto `asnzoseboxzazxsutrad`) → *Authentication → URL Configuration*: pon `https://club.<dominio>` como **Site URL** y añádelo a **Redirect URLs**. Deja unos días la dirección `workers.dev` en Redirect URLs si aún hay pruebas.
5. **Turnstile** (cuando actives el CAPTCHA): añade `club.<dominio>` a los dominios del widget. Ver `docs/SEGURIDAD.md` §3-A.
6. **Política de seguridad (CSP):** no cambia. Solo permite el propio sitio y el servidor de Supabase, y ese servidor es el mismo.
7. **Comprobar** en un teléfono: abre `https://club.<dominio>/`, haz un alta de prueba, entra al panel del personal con tu cuenta y registra un sello. Borra la tarjeta de prueba.
8. **Generar y entregar el QR** con la dirección definitiva. Probarlo imprimido, a la distancia del mostrador, con un iPhone y un Android.

## Qué no cambia
- La página principal de Lusitana y el catálogo viven aparte (otro Worker) y no se tocan.
- Las cuentas del personal, las tarjetas y los movimientos están en Supabase y no dependen de la dirección web.
- Mientras decides, `https://club-lusitana.franduartedesousa.workers.dev/` sigue funcionando para pruebas. **No imprimas el QR con esa dirección.**
