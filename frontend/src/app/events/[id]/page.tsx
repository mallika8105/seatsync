"use client";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, CalendarDays, MapPin, Timer, X, CircleCheck, Radio } from "lucide-react";
import { api, ApiError, type EventDetail, type Order, type Seat } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useLiveSeats } from "@/hooks/useLiveSeats";
import { SeatLegend, SeatMap } from "@/components/SeatMap";
import { countdown, eventDate, rupees } from "@/lib/format";

const MESSAGES: Record<string, string> = {
  SEAT_HELD: "Someone else just picked that seat.",
  SEAT_BOOKED: "That seat was just booked.",
  HOLD_LIMIT: "You can hold up to 6 seats at a time.",
  HOLD_EXPIRED: "Your hold on some seats expired. Pick them again.",
  SEAT_ALREADY_BOOKED: "Some seats were booked by someone else just now.",
};

function EventSeating() {
  const { id } = useParams<{ id: string }>();
  const eventId = Number(id);
  const router = useRouter();
  const { user, ready } = useAuth();
  const [event, setEvent] = useState<EventDetail | null>(null);
  const { seats, connection, clockSkew, refresh, markMine, markFree, markBooked } = useLiveSeats(eventId, user?.id ?? null);
  const [busySeat, setBusySeat] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ tone: "bad" | "info"; text: string } | null>(null);
  const [paying, setPaying] = useState(false);
  const [order, setOrder] = useState<Order | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // One key per checkout attempt: a retry after a timeout reuses it, so it can't book twice.
  const checkoutKey = useRef<string | null>(null);

  useEffect(() => { api<{ event: EventDetail }>(`/api/events/${eventId}`).then((r) => setEvent(r.event)).catch(() => setEvent(null)); }, [eventId]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(null), 4000); return () => clearTimeout(t); }, [notice]);

  const mine = useMemo(() => (seats ?? []).filter((s) => s.mine).sort((a, b) => a.row.localeCompare(b.row) || a.number - b.number), [seats]);
  const total = mine.reduce((n, s) => n + s.price, 0);
  const firstExpiry = Math.min(...mine.map((s) => s.holdExpiresAt ?? Infinity));
  const msLeft = Number.isFinite(firstExpiry) ? firstExpiry - (now + clockSkew) : null;

  // A held seat whose timer ran out locally: the server will also announce it.
  useEffect(() => { if (msLeft !== null && msLeft <= 0) { void refresh(); setNotice({ tone: "bad", text: MESSAGES.HOLD_EXPIRED }); } }, [msLeft !== null && msLeft <= 0]); // eslint-disable-line react-hooks/exhaustive-deps

  async function onSeat(s: Seat) {
    if (!user) return router.push(`/login?next=/events/${eventId}`);
    setBusySeat(s.id);
    try {
      if (s.mine) {
        await api(`/api/events/${eventId}/seats/${s.id}/hold`, { method: "DELETE" });
        markFree(s.id);
      } else {
        const r = await api<{ expiresAt: number }>(`/api/events/${eventId}/seats/${s.id}/hold`, { method: "POST" });
        markMine(s.id, r.expiresAt);
        checkoutKey.current = null; // seat selection changed -> new checkout
      }
    } catch (err) {
      setNotice({ tone: "bad", text: err instanceof ApiError ? MESSAGES[err.code] ?? err.message : "Something went wrong" });
      void refresh();
    } finally {
      setBusySeat(null);
    }
  }

  async function pay() {
    setPaying(true);
    checkoutKey.current ??= crypto.randomUUID();
    try {
      const r = await api<{ order: Order }>("/api/bookings/confirm", {
        method: "POST",
        idempotencyKey: checkoutKey.current,
        body: JSON.stringify({ eventId, seatIds: mine.map((s) => s.id) }),
      });
      markBooked(mine.map((s) => s.id));
      setOrder(r.order);
      checkoutKey.current = null;
    } catch (err) {
      if (err instanceof ApiError) {
        setNotice({ tone: "bad", text: MESSAGES[err.code] ?? err.message });
        checkoutKey.current = null;
        void refresh();
      } else {
        setNotice({ tone: "bad", text: "Network problem. Press Pay again; you won't be charged twice." });
      }
    } finally {
      setPaying(false);
    }
  }

  if (!seats) return <div className="h-96 animate-pulse rounded-xl bg-white" />;

  return (
    <div className="space-y-5">
      <Link href="/" className="inline-flex items-center gap-1.5 text-[13px] text-ink-2 hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" /> All events</Link>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px]">
        <section className="rounded-xl border border-line bg-white">
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-6 py-5">
            <div className="min-w-0">
              <p className="text-[12px] font-medium tracking-wide text-brand uppercase">{event?.category}</p>
              <h1 className="mt-1 text-xl font-semibold tracking-tight">{event?.title ?? " "}</h1>
              {event && (
                <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-2">
                  <span className="flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />{eventDate(event.event_date)}</span>
                  <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{event.venue}, {event.city}</span>
                </p>
              )}
            </div>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium ${connection === "live" ? "bg-good-soft text-good" : "bg-warn-soft text-warn"}`}
              title="Seat changes by other people appear instantly">
              <Radio className="h-3.5 w-3.5" />{connection === "live" ? "Live" : connection === "connecting" ? "Connecting" : "Reconnecting"}
            </span>
          </header>
          <div className="px-4 py-8"><SeatMap seats={seats} onSeat={onSeat} busySeat={busySeat} /></div>
          <footer className="border-t border-line px-6 py-4"><SeatLegend /></footer>
        </section>

        <aside className="space-y-4 lg:sticky lg:top-24">
          {order ? (
            <section className="rounded-xl border border-line bg-white p-5">
              <CircleCheck className="h-8 w-8 text-good" />
              <h2 className="mt-3 text-lg font-semibold">You&apos;re going!</h2>
              <p className="mt-1 text-[13px] text-ink-2">Booking #{order.id} confirmed · {rupees(order.totalAmount)}</p>
              <p className="mt-3 text-sm font-medium">{order.seats.map((s) => `${s.row}${s.number}`).join(", ")}</p>
              <div className="mt-5 flex gap-2">
                <Link href="/bookings" className="flex-1 rounded-md bg-ink py-2 text-center text-sm font-medium text-white hover:bg-black">My bookings</Link>
                <button onClick={() => setOrder(null)} className="flex-1 rounded-md border border-line-strong py-2 text-sm font-medium hover:bg-canvas">Book more</button>
              </div>
            </section>
          ) : (
            <section className="rounded-xl border border-line bg-white">
              <header className="flex items-center justify-between border-b border-line px-5 py-4">
                <h2 className="text-[15px] font-semibold">Your seats</h2>
                {msLeft !== null && msLeft > 0 && (
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold tabular-nums ${msLeft < 60_000 ? "bg-bad-soft text-bad" : "bg-brand-soft text-brand"}`} aria-live="polite">
                    <Timer className="h-3.5 w-3.5" />{countdown(msLeft)}
                  </span>
                )}
              </header>
              {mine.length === 0 ? (
                <p className="px-5 py-6 text-[13px] text-ink-2">{ready && !user ? "Sign in, then tap seats on the map to hold them for 5 minutes." : "Tap seats on the map to hold them for 5 minutes. Up to 6 seats."}</p>
              ) : (
                <ul className="divide-y divide-line">
                  {mine.map((s) => (
                    <li key={s.id} className="flex items-center justify-between px-5 py-2.5 text-sm">
                      <span><span className="font-semibold">{s.row}{s.number}</span> <span className="text-ink-2">· {s.tier === "REGULAR" ? "Regular" : s.tier === "VIP" ? "VIP" : "Balcony"}</span></span>
                      <span className="flex items-center gap-3">
                        <span className="tabular-nums">{rupees(s.price)}</span>
                        <button onClick={() => onSeat(s)} aria-label={`Release ${s.row}${s.number}`} className="rounded p-1 text-ink-3 hover:bg-canvas hover:text-ink"><X className="h-3.5 w-3.5" /></button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <footer className="space-y-3 border-t border-line px-5 py-4">
                <div className="flex items-baseline justify-between"><span className="text-[13px] text-ink-2">Total</span><span className="text-lg font-semibold tabular-nums">{rupees(total)}</span></div>
                <button onClick={pay} disabled={mine.length === 0 || paying} className="h-10 w-full rounded-md bg-brand text-sm font-semibold text-white hover:bg-[#5b2fc0] disabled:cursor-not-allowed disabled:opacity-40">
                  {paying ? "Confirming…" : mine.length ? `Pay ${rupees(total)}` : "Pay"}
                </button>
                <p className="text-center text-[11.5px] text-ink-3">Payment is simulated for this demo.</p>
              </footer>
            </section>
          )}
          {notice && (
            <p role="status" className={`rounded-lg px-4 py-3 text-[13px] ${notice.tone === "bad" ? "bg-bad-soft text-bad" : "bg-brand-soft text-brand"}`}>{notice.text}</p>
          )}
        </aside>
      </div>
    </div>
  );
}

export default function EventPage() {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-white" />}>
      <EventSeating />
    </Suspense>
  );
}
