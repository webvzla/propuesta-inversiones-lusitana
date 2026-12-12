// Dibuja un QR como SVG con la librería incluida en vendor/qrcode.js (MIT).
// Nivel de corrección M: suficiente para pantallas y para un código corto.

export function qrSvg(text, { alt = 'Código QR', ecc = 'M' } = {}) {
  const make = globalThis.qrcode;
  if (typeof make !== 'function') throw new Error('Falta vendor/qrcode.js');
  const qr = make(0, ecc);
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true, alt });
}
