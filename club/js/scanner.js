// Lectura de QR para el panel: cámara en vivo o foto. Usa BarcodeDetector si el
// navegador lo trae (Chrome en Android) y, si no, jsQR (vendor/jsqr.js, Apache-2.0),
// que también cubre Safari en iPhone.

let jsqrLoading;
function loadJsQR() {
  if (globalThis.jsQR) return Promise.resolve(globalThis.jsQR);
  jsqrLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/jsqr.js', import.meta.url).href;
    s.onload = () => resolve(globalThis.jsQR);
    s.onerror = () => { jsqrLoading = null; reject(new Error('No se pudo cargar el lector de QR.')); };
    document.head.append(s);
  });
  return jsqrLoading;
}

let detector;
function nativeDetector() {
  if (detector !== undefined) return detector;
  try { detector = 'BarcodeDetector' in globalThis ? new globalThis.BarcodeDetector({ formats: ['qr_code'] }) : null; }
  catch { detector = null; }
  return detector;
}

async function decodeSource(source, width, height) {
  const native = nativeDetector();
  if (native) {
    try {
      const found = await native.detect(source);
      if (found.length) return found[0].rawValue;
    } catch { /* se prueba con jsQR */ }
  }
  const jsQR = await loadJsQR();
  const canvas = decodeSource.canvas ??= document.createElement('canvas');
  const scale = Math.min(1, 800 / Math.max(width, height));
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
}

/** Lee un QR de una foto. Devuelve el texto o null. */
export async function decodeFile(file) {
  const bitmap = await createImageBitmap(file);
  try { return await decodeSource(bitmap, bitmap.width, bitmap.height); }
  finally { bitmap.close?.(); }
}

/** Abre la cámara trasera y llama a onText con cada lectura. Devuelve { stop }. */
export async function startCamera(video, onText) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw Object.assign(new Error('Este navegador no permite usar la cámara.'), { code: 'NO_CAMERA' });
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' } }, audio: false,
  });
  video.srcObject = stream;
  video.setAttribute('playsinline', '');
  video.muted = true;
  await video.play();

  let alive = true;
  let last = '';
  const tick = async () => {
    if (!alive) return;
    if (video.readyState >= 2 && video.videoWidth) {
      try {
        const text = await decodeSource(video, video.videoWidth, video.videoHeight);
        if (text && text !== last) { last = text; onText(text); }
        if (!text) last = '';
      } catch { /* siguiente fotograma */ }
    }
    setTimeout(tick, 160);
  };
  tick();

  return {
    stop() {
      alive = false;
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    },
  };
}

export function cameraErrorMessage(e) {
  if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') return 'No hay permiso para usar la cámara. Escribe el código o sube una foto del QR.';
  if (e?.name === 'NotFoundError') return 'No se encontró ninguna cámara. Escribe el código o sube una foto del QR.';
  return e?.message ? `${e.message} Escribe el código o sube una foto del QR.` : 'No se pudo abrir la cámara. Escribe el código o sube una foto del QR.';
}
