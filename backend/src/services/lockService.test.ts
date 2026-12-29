import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { LockService, lockKey } from './lockService.js';

// Integration test against the real Redis from docker-compose (db 15 so it never touches app data)
const r = new Redis((process.env.REDIS_URL ?? 'redis://localhost:6391') + '/15');
const locks = new LockService(r, 2, 3);
const EVENT = 999;

beforeEach(async () => { await r.flushdb(); });
afterAll(async () => { await r.flushdb(); r.disconnect(); });

describe('LockService', () => {
  it('lets exactly one of many concurrent holders win a seat', async () => {
    const results = await Promise.all(Array.from({ length: 50 }, (_, i) => locks.hold(EVENT, 1, 100 + i)));
    expect(results.filter((x) => x.ok)).toHaveLength(1);
    expect(results.filter((x) => !x.ok && x.reason === 'HELD_BY_OTHER')).toHaveLength(49);
  });

  it('treats a repeat hold by the same user as already held, without extending it', async () => {
    const first = await locks.hold(EVENT, 1, 7);
    const again = await locks.hold(EVENT, 1, 7);
    expect(again).toMatchObject({ ok: true, alreadyMine: true });
    if (first.ok && again.ok) expect(again.expiresAt).toBeLessThanOrEqual(first.expiresAt + 5);
  });

  it('enforces the per-user hold limit atomically', async () => {
    const results = await Promise.all([1, 2, 3, 4, 5].map((seat) => locks.hold(EVENT, seat, 7)));
    expect(results.filter((x) => x.ok)).toHaveLength(3);
    expect(results.filter((x) => !x.ok && x.reason === 'HOLD_LIMIT')).toHaveLength(2);
  });

  it('only the holder can release (compare-and-delete)', async () => {
    await locks.hold(EVENT, 1, 7);
    expect(await locks.release(EVENT, 1, 8)).toBe(false);
    expect(await r.get(lockKey(EVENT, 1))).toBe('7');
    expect(await locks.release(EVENT, 1, 7)).toBe(true);
    expect(await r.get(lockKey(EVENT, 1))).toBeNull();
  });

  it('a released or expired seat can be held by someone else, and the old holder cannot delete it', async () => {
    await locks.hold(EVENT, 1, 7);
    await r.del(lockKey(EVENT, 1)); // simulate expiry
    expect((await locks.hold(EVENT, 1, 8)).ok).toBe(true);
    expect(await locks.release(EVENT, 1, 7)).toBe(false);
    expect(await r.get(lockKey(EVENT, 1))).toBe('8');
  });

  it('expired holds stop counting toward the limit', async () => {
    await Promise.all([1, 2, 3].map((s) => locks.hold(EVENT, s, 7)));
    await r.del(lockKey(EVENT, 1));
    expect((await locks.hold(EVENT, 4, 7)).ok).toBe(true);
  });

  it('inspects holders and expiry in one round trip', async () => {
    await locks.hold(EVENT, 1, 7);
    const m = await locks.inspect(EVENT, [1, 2]);
    expect(m.get(1)?.holder).toBe(7);
    expect(m.has(2)).toBe(false);
  });
});
