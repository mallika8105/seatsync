import pg from 'pg';
import { config } from '../config.js';

pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number.parseInt(v, 10));

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 20 });

export const isUniqueViolation = (err: unknown) => (err as { code?: string })?.code === '23505';
