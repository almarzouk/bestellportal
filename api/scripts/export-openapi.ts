import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildOpenApi } from '../src/app.js';

const doc = buildOpenApi();
const out = path.resolve(import.meta.dirname, '../openapi.json');
writeFileSync(out, JSON.stringify(doc, null, 2) + '\n');
const paths = Object.values(doc.paths ?? {}).reduce((n, p) => n + Object.keys(p as object).length, 0);
console.log('OpenAPI geschrieben:', out, '–', paths, 'Operationen');
process.exit(0);
