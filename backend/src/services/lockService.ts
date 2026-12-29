import type { Redis } from 'ioredis';
import { redis as defaultRedis } from '../lib/redis.js';
import { config } from '../config.js';

export const lockKey = (eventId: number, seatId: number) => `seat:lock:${eventId}:${seatId}`;
const holdsKey = (eventId: number, userId: number) => `seat:holds:${eventId}:${userId}`;
export const LOCK_KEY_PATTERN = /^seat:lock:(\d+):(\d+)$/;

/**
 * Atomic hold. Returns:
 *   1  -> held now
 *   2  -> already held by this user (TTL is NOT extended, so a hold can't be kept forever)
 *   0  -> held by someone else
 *  -1  -> user already holds the maximum number of seats for this event
 * The core is SET key user NX EX ttl; the per-user limit is checked in the same script so
 * two parallel requests can't both pass it. (Touches keys built from the user's set, so this
 * targets a single Redis node, not Cluster.)
 */
const HOLD_LUA = `
local current = redis.call('GET', KEYS[1])
if current == ARGV[1] then return 2 end
if current then return 0 end
local live = 0
for _, seat in ipairs(redis.call('SMEMBERS', KEYS[2])) do
  if redis.call('GET', ARGV[5] .. seat) == ARGV[1] then live = live + 1 else redis.call('SREM', KEYS[2], seat) end
end
if live >= tonumber(ARGV[3]) then return -1 end
redis.call('SET', KEYS[1], ARGV[1], 'NX', 'EX', ARGV[2])
redis.call('SADD', KEYS[2], ARGV[4])
redis.call('EXPIRE', KEYS[2], ARGV[2])
return 1
`;

/**
 * Compare-and-delete: only the holder may release. A plain DEL could remove a lock that
 * expired and was re-acquired by another user in the meantime.
 */
const RELEASE_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  redis.call('SREM', KEYS[2], ARGV[2])
  return redis.call('DEL', KEYS[1])
end
return 0
`;

export type HoldResult = { ok: true; expiresAt: number; alreadyMine: boolean } | { ok: false; reason: 'HELD_BY_OTHER' | 'HOLD_LIMIT' };

export class LockService {
  constructor(private r: Redis = defaultRedis, private ttl = config.holdSeconds, private maxHolds = config.maxHoldsPerUser) {}

  async hold(eventId: number, seatId: number, userId: number): Promise<HoldResult> {
    const res = (await this.r.eval(HOLD_LUA, 2, lockKey(eventId, seatId), holdsKey(eventId, userId), String(userId), String(this.ttl), String(this.maxHolds), String(seatId), `seat:lock:${eventId}:`)) as number;
    if (res === 0) return { ok: false, reason: 'HELD_BY_OTHER' };
    if (res === -1) return { ok: false, reason: 'HOLD_LIMIT' };
    const pttl = await this.r.pttl(lockKey(eventId, seatId));
    return { ok: true, expiresAt: Date.now() + Math.max(0, pttl), alreadyMine: res === 2 };
  }

  async release(eventId: number, seatId: number, userId: number): Promise<boolean> {
    return ((await this.r.eval(RELEASE_LUA, 2, lockKey(eventId, seatId), holdsKey(eventId, userId), String(userId), String(seatId))) as number) === 1;
  }

  /** Current holder and expiry for many seats in one round trip. */
  async inspect(eventId: number, seatIds: number[]): Promise<Map<number, { holder: number; expiresAt: number }>> {
    if (seatIds.length === 0) return new Map();
    const pipe = this.r.pipeline();
    for (const id of seatIds) pipe.get(lockKey(eventId, id)).pttl(lockKey(eventId, id));
    const out = (await pipe.exec()) ?? [];
    const now = Date.now();
    const map = new Map<number, { holder: number; expiresAt: number }>();
    seatIds.forEach((id, i) => {
      const holder = out[i * 2]?.[1] as string | null;
      const pttl = out[i * 2 + 1]?.[1] as number;
      if (holder) map.set(id, { holder: Number(holder), expiresAt: now + Math.max(0, pttl) });
    });
    return map;
  }
}

export const locks = new LockService();
