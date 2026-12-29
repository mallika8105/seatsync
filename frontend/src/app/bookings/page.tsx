"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, MapPin, Ticket } from "lucide-react";
import { api, type OrderSummary } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { dayMonth, eventDate, rupees } from "@/lib/format";

function OrderCard({ o }: { o: OrderSummary }) {
  const { day, month } = dayMonth(o.event_date);
  const past = new Date(o.event_date).getTime() < Date.now();
  return (
    <article className="flex overflow-hidden rounded-xl border border-line bg-white">
      <div className="flex w-20 shrink-0 flex-col items-center justify-center border-r border-dashed border-line-strong bg-brand-soft text-brand">
        <span className="text-2xl leading-none font-semibold tabular-nums">{day}</span>
        <span className="mt-1 text-[11px] font-semibold tracking-wider">{month}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-4 p-4">
        <div className="min-w-0">
          <Link href={`/events/${o.event_id}`} className="truncate text-[15px] font-semibold hover:text-brand">{o.title}</Link>
          <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-2">
            <span className="flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />{eventDate(o.event_date)}</span>
            <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{o.venue}, {o.city}</span>
          </p>
          <p className="mt-2 flex flex-wrap gap-1.5">
            {o.seats.map((s) => (
              <span key={`${s.row}${s.number}`} className="rounded-md border border-line bg-canvas px-2 py-0.5 text-[12px] font-medium">{s.row}{s.number}</span>
            ))}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[15px] font-semibold tabular-nums">{rupees(o.total_amount)}</p>
          <p className="text-[12px] text-ink-2">Booking #{o.id}</p>
          <span className={`mt-1.5 inline-block rounded-full px-2 py-0.5 text-[11.5px] font-medium ${past ? "bg-canvas text-ink-2" : "bg-good-soft text-good"}`}>{past ? "Attended" : "Confirmed"}</span>
        </div>
      </div>
    </article>
  );
}

export default function BookingsPage() {
  const { user, ready } = useAuth();
  const [orders, setOrders] = useState<OrderSummary[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    api<{ orders: OrderSummary[]; nextCursor: string | null }>("/api/bookings?limit=8").then((r) => { setOrders(r.orders); setCursor(r.nextCursor); });
  }, [user]);

  const more = async () => {
    const r = await api<{ orders: OrderSummary[]; nextCursor: string | null }>(`/api/bookings?limit=8&cursor=${cursor}`);
    setOrders((o) => [...(o ?? []), ...r.orders]);
    setCursor(r.nextCursor);
  };

  if (ready && !user) {
    return (
      <div className="mx-auto max-w-md rounded-xl border border-line bg-white px-6 py-12 text-center">
        <Ticket className="mx-auto h-6 w-6 text-ink-3" />
        <p className="mt-3 text-sm font-medium">Sign in to see your bookings</p>
        <Link href="/login?next=/bookings" className="mt-4 inline-block rounded-md bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-black">Sign in</Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My bookings</h1>
        <p className="mt-1 text-sm text-ink-2">Newest first.</p>
      </div>
      {orders === null ? (
        <div className="space-y-3">{Array.from({ length: 3 }, (_, i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-white" />)}</div>
      ) : orders.length === 0 ? (
        <div className="rounded-xl border border-line bg-white px-6 py-12 text-center">
          <p className="text-sm font-medium">No bookings yet</p>
          <Link href="/" className="mt-2 inline-block text-[13px] font-medium text-brand hover:underline">Find an event →</Link>
        </div>
      ) : (
        <div className="space-y-3">{orders.map((o) => <OrderCard key={o.id} o={o} />)}</div>
      )}
      {cursor && <div className="text-center"><button onClick={more} className="rounded-md border border-line-strong bg-white px-4 py-2 text-sm font-medium hover:bg-canvas">Load older bookings</button></div>}
    </div>
  );
}
