"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { api, API_URL, type Seat } from "@/lib/api";

export type Connection = "connecting" | "live" | "offline";

/**
 * Seat map state = one snapshot over HTTP, then live deltas over Socket.io.
 * On reconnect we take a fresh snapshot, so updates missed while offline can't leave
 * the map stale.
 */
export function useLiveSeats(eventId: number, userId: number | null) {
  const [seats, setSeats] = useState<Seat[] | null>(null);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [clockSkew, setClockSkew] = useState(0);
  const socketRef = useRef<Socket | null>(null);

  const refresh = useCallback(async () => {
    const r = await api<{ seats: Seat[]; serverTime: number }>(`/api/events/${eventId}/seats`);
    setClockSkew(r.serverTime - Date.now());
    setSeats(r.seats);
  }, [eventId]);

  // Snapshot again when the signed-in user changes, so "mine" flags are right.
  useEffect(() => { void refresh(); }, [refresh, userId]);

  useEffect(() => {
    const socket = io(API_URL, { transports: ["websocket"] });
    socketRef.current = socket;
    const patch = (seatId: number, fn: (s: Seat) => Seat) => setSeats((list) => list?.map((s) => (s.id === seatId ? fn(s) : s)) ?? list);

    socket.on("connect", () => {
      setConnection("live");
      socket.emit("event:join", eventId);
      void refresh();
    });
    socket.on("disconnect", () => setConnection("offline"));
    socket.on("connect_error", () => setConnection("offline"));
    // Our own holds are already applied from the HTTP response; don't downgrade them.
    socket.on("seat:held", ({ seatId, expiresAt }: { seatId: number; expiresAt: number }) =>
      patch(seatId, (s) => (s.mine ? s : { ...s, status: "HELD", mine: false, holdExpiresAt: expiresAt })));
    socket.on("seat:released", ({ seatId }: { seatId: number }) =>
      patch(seatId, (s) => (s.status === "BOOKED" ? s : { ...s, status: "AVAILABLE", mine: false, holdExpiresAt: null })));
    socket.on("seat:booked", ({ seatId }: { seatId: number }) =>
      patch(seatId, (s) => ({ ...s, status: "BOOKED", mine: false, holdExpiresAt: null })));

    return () => {
      socket.emit("event:leave", eventId);
      socket.disconnect();
    };
  }, [eventId, refresh]);

  const markMine = (seatId: number, expiresAt: number) =>
    setSeats((list) => list?.map((s) => (s.id === seatId ? { ...s, status: "HELD", mine: true, holdExpiresAt: expiresAt } : s)) ?? list);
  const markFree = (seatId: number) =>
    setSeats((list) => list?.map((s) => (s.id === seatId ? { ...s, status: "AVAILABLE", mine: false, holdExpiresAt: null } : s)) ?? list);
  const markBooked = (ids: number[]) =>
    setSeats((list) => list?.map((s) => (ids.includes(s.id) ? { ...s, status: "BOOKED", mine: false, holdExpiresAt: null } : s)) ?? list);

  return { seats, connection, clockSkew, refresh, markMine, markFree, markBooked };
}
