// Tests unitaires : résout l'alias « @/ » de Vite (→ src/), avec ou sans extension (.js puis .jsx).
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');

export async function resolve(specifier, context, next) {
  if (specifier.startsWith('@/')) {
    const base = path.join(SRC, specifier.slice(2));
    const found = [base, `${base}.js`, `${base}.jsx`, path.join(base, 'index.js')].find((candidate) => existsSync(candidate) && !candidate.endsWith(path.sep));
    if (found) return next(pathToFileURL(found).href, context);
  }
  return next(specifier, context);
}
