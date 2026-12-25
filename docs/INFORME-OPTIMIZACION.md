# Informe de optimización de la web de Lusitana

Rama `web-completa-optimizada` (parte de `web-completa-produccion`, que queda intacta como respaldo).
**Nada de esto está desplegado.** La web publicada sigue en la versión 5 del Worker.

## Cómo se midió (y sus límites)

Chromium con GL por software (SwiftShader). «iPhone» y «Pixel» son emulaciones (tamaño, DPR, CPU ×4, 4G lenta),
**no Safari ni una GPU real**. Con SwiftShader la mayor parte del tiempo de «3D listo» y del TBT es la CPU
emulando la tarjeta gráfica, así que esos dos números **no se pueden extrapolar a un iPhone real**. Lo que sí
es fiable: bytes, peticiones, llamadas de dibujo, errores, accesibilidad, SEO y cabeceras.
Supabase no es alcanzable desde el entorno de pruebas: se simuló con el catálogo de respaldo.
Scripts y resultados: `tools/medicion/` y `docs/medicion/`.

## Resultados

| | Antes | Después |
| --- | --- | --- |
| Peso de la portada (descarga) | 362 KB | **305 KB** (−16 %) |
| Peso del molino | 348 KB | **292 KB** (−16 %) |
| JavaScript de la portada | 170 KB | 142 KB |
| Imágenes en la carga inicial | 31 KB | 12 KB |
| Llamadas de dibujo por fotograma (portada, móvil/equipo modesto) | 640 | **457** (−29 %) |
| Llamadas de dibujo por fotograma (molino) | 258 | **162** (−37 %) |
| «3D listo», iPhone emulado, 4G lenta (mediana de 5) | 7,34 s | 6,83 s (−7 %) |
| «3D listo», comparación A/B alternada (8 pares) | — | 0 a −5 % (dentro del ruido) |
| TBT (Lighthouse/banco) | — | sin cambio apreciable (ruido) |
| Lighthouse accesibilidad, panel | 93 | **100** |
| Lighthouse SEO, panel | 58 | **66** |
| Lighthouse rendimiento móvil, portada | 67 | 67 |
| Etiquetas solapadas / fuera de pantalla (10 tamaños) | 0 / 0 | 0 / 0 |
| Errores de consola, recursos 404 | 0 | 0 |
| Pruebas funcionales | 35/37* | **37/37** |

\* Los 2 fallos de «antes» eran un desbordamiento horizontal real (ver más abajo) y una prueba mal planteada.

**Conclusión honesta:** la mejora medible es de peso, peticiones y trabajo de dibujo; la fluidez en un iPhone
real debe confirmarse en el aparato. La nota de rendimiento de Lighthouse no cambia porque su TBT lo domina la
emulación por software.

## Qué se hizo

1. **Compilación** (`npm run build`, esbuild): Three.js y el modelo se empaquetan, se minifican y se sirven con hash
   en el nombre (caché de un año sin riesgo). Desaparece el importmap y la cascada de 3 descargas encadenadas.
   La portada y el molino comparten un único trozo.
2. **Carga**: el script del catálogo sale del HTML a un archivo cacheable; CSS en línea minificado; precarga del
   módulo 3D; el 3D no se descarga si el navegador no tiene WebGL o el usuario pide ahorrar datos.
3. **3D**: compilación de shaders en paralelo cuando el navegador lo permite; en móvil y equipos modestos las
   piezas diminutas (tornillos, botones) no proyectan sombra; el molino usa los mismos topes de resolución y
   sombras que la portada. Diferencia visual medida: **≤ 0,47 % de píxeles** (toda en la cabecera, por el logo).
4. **Imágenes**: sello de 10 KB para los logos pequeños (el grande solo se carga al llegar al contacto);
   decodificación asíncrona de las fotos; las monedas giratorias se pausan fuera de pantalla. **Las fotografías
   de piezas no se tocaron.**
5. **Seguridad**: la CSP ya no permite `'unsafe-inline'` en scripts (solo 8 scripts por hash SHA-256, calculados
   al compilar). Resto de cabeceras sin cambios.
6. **Accesibilidad / SEO**: el panel gana `meta description` y el contraste del enlace «Olvidé mi contraseña»
   (2,59 → ≥ 4,5).
7. **Corrección real**: en iPhone la portada tenía 15 px de desbordamiento horizontal por el aro giratorio del
   sello de contacto (lo ocultaba `overflow-x:hidden`, que Safari a veces ignora). Recortado en su sección.
8. **Respaldo**: `assets/og-lusitana.jpg` estaba publicada pero faltaba en `web-completa-produccion`; está en esta rama.

## No se tocó

Club de Fidelización, base de datos, usuarios, políticas y Storage de Supabase, catálogo, fotos, inventario,
panel de administración (salvo meta description y contraste), diseño y textos.

## Verificación de Cloudflare (solo lectura)

- Worker `propuesta-inversiones-lusitana`: versión 5 (`df7a0757-…`) al 100 %, sin cambios; sin bindings.
- `dist/_headers`: mismas reglas que la versión 5 más `/assets/js/*` (inmutable 1 año) y la CSP con hashes.
  Línea más larga 767 caracteres (límite 2000); 10 reglas (límite 100).
- `wrangler.jsonc` apunta a `./dist`. **No se ha ejecutado ningún despliegue.**
- Al desplegar desaparecen `assets/cafetera.js` y `assets/vendor/three…` del Worker (están empaquetados); la
  vuelta atrás es «Revertir» a la versión 5.

## Pendiente de decisión / fuera de alcance

- `noindex` sigue puesto (correcto en `workers.dev`); quitarlo al pasar al dominio definitivo.
- Prueba en iPhone y Android **reales** (fluidez del 3D, tacto, barra de Safari).
- Fuentes: ya estaban alojadas y precargadas; no se recortaron para no alterar el diseño (eje `opsz`).
- No se midieron las llamadas reales a Supabase (inaccesible desde el entorno de pruebas).
