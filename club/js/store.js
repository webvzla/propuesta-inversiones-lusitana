// Elige dónde se guardan los datos: 'local' (demostración, solo este navegador)
// o 'api' (servidor compartido, piloto real). Se cambia en config.js.

import { CONFIG } from './config.js';

export const store = CONFIG.storage === 'api'
  ? (await import('./store-api.js')).store
  : (await import('./store-local.js')).store;
