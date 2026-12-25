# Web de Inversiones Lusitana (producción)

Copia del código que sirve el Worker de Cloudflare **`propuesta-inversiones-lusitana`**
(versión 5, subida con `wrangler` el 2026-12-19). Es un sitio estático: no hay
servidor propio ni paso de compilación. Los archivos de esta rama son los mismos
que estaban publicados cuando se copiaron (comprobado con SHA-256, archivo por archivo).

URL publicada: https://propuesta-inversiones-lusitana.franduartedesousa.workers.dev/

## Qué contiene

| Ruta | Qué es |
| --- | --- |
| `index.html` | Portada con la cafetera 3D y el catálogo. Lee el catálogo de Supabase. |
| `molino.html` | Página del molino 3D (la escena está dentro del propio archivo). |
| `admin.html` | Panel de administración del catálogo e inventario (inicio de sesión con Supabase Auth). |
| `folleto.html`, `logo.jpg` | Folleto imprimible y logo. |
| `robots.txt`, `sitemap.xml` | SEO. |
| `assets/cafetera.js` | Modelo 3D de la cafetera (lo usan la portada y el molino). |
| `assets/vendor/` | Three.js y supabase-js alojados en la web, sin CDN. |
| `assets/fonts/` | Tipografías propias. |
| `assets/piezas/` | 36 fotografías de piezas. |
| `assets/catalogo-respaldo.json` | Catálogo de respaldo si Supabase no responde. |
| `_headers` | Cabeceras de seguridad y caché. |

Las URLs son limpias: `/molino`, `/admin` y `/folleto` sirven los `.html` correspondientes.

## Supabase

El catálogo y el panel usan el proyecto `asnzoseboxzazxsutrad` (el mismo proyecto que el Club).
En el código solo hay la clave pública `sb_publishable_…`, pensada para el navegador. La
seguridad depende de las políticas RLS de la base de datos y del inicio de sesión del panel.

**Nunca** se debe añadir a esta carpeta la clave `service_role` / `sb_secret_…`, contraseñas
ni tokens: todo lo que hay aquí se publica tal cual.

No están en este repositorio: las tablas `catalogo_*` y sus políticas, los usuarios del
panel y las imágenes que se suban a Supabase Storage (viven en Supabase).

## Archivos reconstruidos

`wrangler.jsonc`, `.assetsignore` y `_headers` no se podían descargar del Worker, así que se
reconstruyeron desde la configuración que Cloudflare guarda de la versión 5 (las reglas de
`_headers` son las guardadas, tal cual). El ensayo `wrangler deploy --dry-run` valida la
configuración, pero **no se ha desplegado desde este repositorio**. Antes de usarlo en
producción conviene comprobar que `wrangler.jsonc` coincide con el original de quien despliega.

## Desplegar

```
npx wrangler deploy
```

Esto reemplaza la web publicada. Hazlo solo cuando quieras publicar de verdad.
