#!/usr/bin/env node
// Regenera docs/AVISO-PRIVACIDAD.md a partir de js/privacidad.js (la fuente editable).
//   node club/tools/privacy-doc.mjs          escribe el documento
//   node club/tools/privacy-doc.mjs --check  falla si el documento no coincide con la fuente
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { privacyMarkdown } from '../js/privacidad.js';

const file = join(dirname(fileURLToPath(import.meta.url)), '../docs/AVISO-PRIVACIDAD.md');
const text = privacyMarkdown();
if (process.argv.includes('--check')) {
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) { console.error('docs/AVISO-PRIVACIDAD.md no coincide con js/privacidad.js: ejecuta node club/tools/privacy-doc.mjs'); process.exit(1); }
  console.log('AVISO-PRIVACIDAD.md al día');
} else { writeFileSync(file, text); console.log('Escrito', file); }
