import type { Server } from 'socket.io';

/** Room per event: every open seat map for that event gets the same live updates. */
export const roomFor = (eventId: number) => `event:${eventId}`;

let io: Server | null = null;
export const attachIo = (server: Server) => { io = server; };

export type SeatEvent =
  | { type: 'seat:held'; seatId: number; expiresAt: number }
  | { type: 'seat:released'; seatId: number }
  | { type: 'seat:booked'; seatId: number };

/** Holder ids are never broadcast; a client knows its own holds from its HTTP responses. */
export function emitSeat(eventId: number, e: SeatEvent) {
  const { type, ...payload } = e;
  io?.to(roomFor(eventId)).emit(type, payload);
}
