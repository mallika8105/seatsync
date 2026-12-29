import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { config } from './config.js';
import { createRedis } from './lib/redis.js';
import { attachIo, emitSeat, roomFor } from './lib/realtime.js';
import { LOCK_KEY_PATTERN } from './services/lockService.js';

/** Socket.io on the same HTTP server as Express; one room per event's seat map. */
export function startRealtime(http: HttpServer): Server {
  const io = new Server(http, { cors: { origin: config.corsOrigin } });
  attachIo(io);

  io.on('connection', (socket) => {
    socket.on('event:join', (eventId: unknown) => {
      const id = Number(eventId);
      if (Number.isInteger(id) && id > 0) void socket.join(roomFor(id));
    });
    socket.on('event:leave', (eventId: unknown) => void socket.leave(roomFor(Number(eventId))));
  });

  void watchExpiredHolds();
  return io;
}

/**
 * A hold that times out is a Redis key expiring. With keyspace notifications ("Ex") Redis
 * publishes that, and we turn it into seat:released for everyone viewing the event.
 */
async function watchExpiredHolds() {
  const admin = createRedis();
  try {
    // docker-compose already starts Redis with this; managed Redis may refuse CONFIG, which is fine.
    await admin.config('SET', 'notify-keyspace-events', 'Ex');
  } catch (err) {
    console.warn('[realtime] could not enable keyspace notifications:', (err as Error).message);
  } finally {
    admin.disconnect();
  }

  const sub = createRedis();
  await sub.psubscribe('__keyevent@*__:expired');
  sub.on('pmessage', (_pattern, _channel, key: string) => {
    const m = LOCK_KEY_PATTERN.exec(key);
    if (m) emitSeat(Number(m[1]), { type: 'seat:released', seatId: Number(m[2]) });
  });
  console.log('[realtime] watching expired seat holds');
}
