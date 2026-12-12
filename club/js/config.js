// Ajustes del Club. Todo lo que Lusitana todavía no ha acordado vive aquí
// o se cambia desde el panel del personal (pestaña Ajustes).

export const CONFIG = {
  // true = demostración: datos de prueba guardados solo en este navegador,
  // PIN visible y atajos entre tarjeta y panel. Poner false para el mostrador.
  demo: true,

  // 'local' = navegador (demo). 'api' = servidor compartido (piloto real,
  // ver docs/BACKEND.md). Cambia solo este valor cuando exista la API.
  storage: 'local',
  apiBase: '', // p. ej. 'https://api.ejemplo.com/club' cuando exista

  programName: 'Club de Talleres Lusitana',
  businessName: 'Inversiones Lusitana',

  // Valores iniciales, sin acordar con el cliente. Se editan en el panel.
  defaults: {
    goal: 8,
    reward: 'Beneficio de prueba: 10 % de descuento en tu próxima compra de repuestos',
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
