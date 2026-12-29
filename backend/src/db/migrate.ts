import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { pool } from './pool.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function migrate(): Promise<void> {
  await pool.query(await readFile(path.join(here, 'schema.sql'), 'utf8'));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  migrate().then(() => { console.log('[migrate] schema applied'); return pool.end(); }).catch((e) => { console.error(e); process.exit(1); });
}
