import 'dotenv/config';

const int = (name: string, fallback: number) => {
  const n = Number.parseInt(process.env[name] ?? String(fallback), 10);
  if (Number.isNaN(n)) throw new Error(`${name} must be an integer`);
  return n;
};

const jwtSecret = process.env.JWT_SECRET ?? (process.env.NODE_ENV === 'production' ? undefined : 'dev-only-secret');
if (!jwtSecret) throw new Error('JWT_SECRET is required in production');

export const config = {
  port: int('PORT', 4100),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://seatsync:seatsync@localhost:5444/seatsync',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6391',
  jwtSecret,
  corsOrigin: (process.env.CORS_ORIGIN ?? 'http://localhost:3002').split(','),
  holdSeconds: int('HOLD_SECONDS', 300),
  maxHoldsPerUser: int('MAX_HOLDS_PER_USER', 6),
} as const;
