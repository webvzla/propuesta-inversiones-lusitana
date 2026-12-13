// Memoria del navegador con respaldo: si localStorage / sessionStorage no están
// disponibles (navegación privada, visor con restricciones), dura solo mientras la página siga abierta.

export function makeBox(kind) {
  try {
    const s = window[kind];
    s.setItem('__probe', '1'); s.removeItem('__probe');
    return { persistent: true, get: (k) => s.getItem(k), set: (k, v) => s.setItem(k, v), del: (k) => s.removeItem(k) };
  } catch {
    const m = new Map();
    return { persistent: false, get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v), del: (k) => m.delete(k) };
  }
}
