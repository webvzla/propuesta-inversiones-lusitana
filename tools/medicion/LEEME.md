# Herramientas de medición

Scripts usados para medir la web antes y después de optimizarla. Requieren `playwright` y
(`lh.mjs`) `lighthouse` + `chrome-launcher`, instalados aparte (no son dependencias de la web).
Todos usan Chromium con GL por software (SwiftShader); los «iPhone» y «Pixel» son **emulaciones**
(tamaño, DPR, CPU ×4, red 4G lenta), no Safari ni una GPU real.

| Script | Qué mide |
| --- | --- |
| `serve.cjs <carpeta>` | Servidor local que imita Cloudflare (URLs limpias, brotli, `_headers`). Imprime `PORT=n`. |
| `bench.cjs <carpeta> <etiqueta> [n]` | Carga, FCP, LCP, CLS, TBT, peticiones y KB; mediana de n repeticiones. |
| `ab.cjs [n]` | Comparación alternada antes/después (la más justa frente al ruido). |
| `lh.mjs <carpeta> <etiqueta>` | Lighthouse móvil y escritorio. |
| `draws.cjs <carpeta> <etiqueta>` | Llamadas de dibujo y triángulos por fotograma. |
| `labels.cjs <carpeta>` | Solapamiento y salida de pantalla de las etiquetas, en 10 tamaños. |
| `func.cjs <carpeta> <etiqueta>` | 37 pruebas funcionales (catálogo, filtros, modo oscuro, molino, panel, sin WebGL, Supabase caído). |
| `visual.cjs <carpeta> <etiqueta>` | Capturas en 7 puntos del recorrido, para comparar con diferencia de píxeles. |

`base-site/` (la copia de producción) se obtiene con `git archive web-completa-produccion`.
Los resultados de esta optimización están en `docs/medicion/`.
