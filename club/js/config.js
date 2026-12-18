// Ajustes del Club. Todo lo que Lusitana todavía no ha acordado vive aquí
// o se cambia desde el panel del personal (pestaña Ajustes).

export const CONFIG = {
  // true = demostración: datos de prueba guardados solo en este navegador,
  // PIN visible y atajos entre tarjeta y panel. Poner false para el mostrador.
  demo: true,

  // 'local' = navegador (demo). 'api' = servidor compartido (piloto real,
  // ver docs/BACKEND.md). Cambia solo este valor cuando exista la API.
  storage: 'local',

  // Servidor real (Supabase). Se rellena al crear el proyecto de Lusitana (docs/SETUP-SUPABASE.md).
  // La clave es la «publishable» (pública por diseño): los permisos los decide el servidor.
  supabase: { url: '', key: '' },

  // CAPTCHA (Cloudflare Turnstile). Vacío = apagado. Lo rellena tools/build-site.mjs con --captcha-site-key
  // (la clave de SITIO es pública; la clave SECRETA solo va en el panel de Supabase). Ver docs/SEGURIDAD.md.
  captcha: { siteKey: '' },

  programName: 'Club de Talleres Lusitana',
  businessName: 'Inversiones Lusitana',

  // Valores iniciales (se editan en el panel, pestaña Ajustes).
  // Las referencias de empacaduras autorizadas para el regalo las define Lusitana:
  // la de ejemplo solo existe en la demostración.
  defaults: {
    habituales: { goal: 10 },
    mecanicos: {
      goal: 5,
      giftQty: 5,
      refs: [{ ref: 'EJEMPLO-1', label: 'Empacadura de portafiltro (ejemplo: Lusitana define las reales)' }],
    },
    // Comprobante de cada compra (ticket, factura o nota). Un comprobante solo suma una vez por club y tarjeta.
    // Lusitana todavía no ha dicho si distingue sus comprobantes por serie o caja: `series: false` hasta saberlo.
    tickets: { habituales: 'optional', mecanicos: 'required', series: false },
  },

  // Solo para la demo. El panel real debe autenticarse en el servidor.
  demoPin: '1234',

  contact: {
    whatsappNumber: '584242891338',
    whatsappLabel: '0424-289-13-38',
    address: 'C.C. Multiplaza El Paraíso, Nivel Caracas, local C-28',
    hours: 'Lunes a sábado, 10:00 am a 7:00 pm',
    instagram: 'https://www.instagram.com/inversioneslusitana/',
    instagramLabel: '@inversioneslusitana',
  },

  // Segundos por debajo de los cuales avisamos de una posible compra duplicada.
  duplicateWindowSec: 120,
};
