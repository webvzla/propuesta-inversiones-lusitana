# Web de Inversiones Lusitana

Sitio estático (portada con cafetera 3D, molino 3D, catálogo y panel de administración)
que sirve el Worker de Cloudflare **`propuesta-inversiones-lusitana`**.
URL publicada: https://propuesta-inversiones-lusitana.franduartedesousa.workers.dev/

> **Esta rama (`web-completa-optimizada`) NO está desplegada.** La web publicada sigue siendo
> la versión 5 del Worker, idéntica a la rama de respaldo `web-completa-produccion`.

## Cómo está organizado

| Carpeta | Qué es | ¿Se edita? |
| --- | --- | --- |
| `src/` | Páginas (`index.html`, `molino.html`, `admin.html`, `folleto.html`) y JavaScript legible (`src/js/`: modelo 3D, portada, molino, catálogo). | Sí |
| `public/` | Archivos que se publican tal cual: fotos de piezas, tipografías, logos, `supabase.js`, `_headers`, `robots.txt`, `sitemap.xml`. | Sí |
| `tools/build.mjs` | Compilación (esbuild): empaqueta y minifica el 3D, pone hash en los nombres, calcula la CSP. | Solo si cambia el proceso |
| `tools/check.mjs` | Comprobaciones previas al despliegue. | Rara vez |
| `dist/` | **Resultado de la compilación; es lo que se despliega.** Está en Git para poder revisar y volver atrás. | **No, se regenera** |

## Flujo de trabajo

```
npm ci            # una vez: instala esbuild y three (solo para compilar)
npm run build     # src/ + public/  →  dist/
npm run check     # referencias, hosts externos, CSP y secretos en dist/
```

Si se cambia cualquier archivo de `src/` o `public/`, hay que volver a ejecutar `npm run build`
y subir `dist/` junto con el cambio. La compilación pone hash en los nombres de los `.js`
(`inicio-XXXX.js`), así que el navegador los guarda un año sin riesgo de servir uno antiguo.
La CSP de `dist/_headers` se calcula sola: no editarla a mano en `dist/` (se edita `public/_headers`).

## Supabase

El catálogo y el panel usan el proyecto `asnzoseboxzazxsutrad` (el mismo que el Club).
En el código solo hay la clave pública `sb_publishable_…`, pensada para el navegador. La
seguridad depende de las políticas RLS y del inicio de sesión del panel. Esta optimización
**no toca** la base de datos, los usuarios, las políticas ni el almacenamiento.

**Nunca** se debe añadir al repositorio la clave `service_role` / `sb_secret_…`, contraseñas
ni tokens. `npm run check` lo vigila.

## Desplegar (solo cuando se decida publicar)

`wrangler.jsonc` apunta a `./dist`. Antes de publicar:

1. `npm run build && npm run check` sin errores.
2. Probar la vista previa en el iPhone y en un Android.
3. Anotar el id de la versión actual del Worker (para volver atrás): Cloudflare → Workers →
   `propuesta-inversiones-lusitana` → Implementaciones. La versión 5 es `df7a0757-799d-4662-9f8d-223bcced1a95`.
4. `npx wrangler deploy` (reemplaza la web publicada).
5. Si algo falla: en Cloudflare, Implementaciones → versión 5 → «Revertir».

Archivos reconstruidos: `wrangler.jsonc` y `public/_headers` no se podían descargar del Worker;
se reconstruyeron de la configuración que Cloudflare guarda de la versión 5.

## Dominio definitivo

La web lleva `noindex` mientras esté en `workers.dev`. Al pasar al dominio propio hay que
quitar `<meta name="robots" content="noindex,nofollow">` de `src/index.html` y `src/molino.html`,
cambiar las URL de `canonical`, `og:` y `sitemap.xml`, y volver a compilar.
