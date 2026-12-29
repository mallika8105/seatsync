"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { MapPin, Search, X, CalendarDays } from "lucide-react";
import { api, type EventSummary } from "@/lib/api";
import { dayMonth, eventDate, rupees } from "@/lib/format";

const CITIES = ["Bengaluru", "Mumbai", "Pune", "Hyderabad", "Chennai"];
const CATEGORY_TINT: Record<string, string> = {
  Concert: "bg-[#f1ecfd] text-[#5a2fc2]",
  Comedy: "bg-[#fff4df] text-[#8a5300]",
  Theatre: "bg-[#fdecef] text-[#a3263f]",
  Conference: "bg-[#e9f1fd] text-[#1f57b8]",
  Dance: "bg-[#e6f6f3] text-[#0f6e60]",
  Sports: "bg-[#e9f6ee] text-[#16703a]",
};

function EventCard({ e }: { e: EventSummary }) {
  const { day, month } = dayMonth(e.event_date);
  const tint = CATEGORY_TINT[e.category] ?? "bg-canvas text-ink-2";
  const low = e.seats_left > 0 && e.seats_left <= 20;
  return (
    <Link href={`/events/${e.id}`} className="group flex overflow-hidden rounded-xl border border-line bg-white transition-shadow hover:shadow-[0_6px_24px_rgba(24,24,27,0.08)]">
      <div className={`flex w-20 shrink-0 flex-col items-center justify-center ${tint}`}>
        <span className="text-2xl leading-none font-semibold tabular-nums">{day}</span>
        <span className="mt-1 text-[11px] font-semibold tracking-wider">{month}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col p-4">
        <div className="flex items-center gap-2">
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${tint}`}>{e.category}</span>
          {low && <span className="text-[12px] font-medium text-warn">Only {e.seats_left} left</span>}
          {e.seats_left === 0 && <span className="text-[12px] font-medium text-bad">Sold out</span>}
        </div>
        <h2 className="mt-2 truncate text-[15px] font-semibold group-hover:text-brand">{e.title}</h2>
        <p className="mt-1 flex items-center gap-1 truncate text-[13px] text-ink-2"><MapPin className="h-3.5 w-3.5 shrink-0" />{e.venue}, {e.city}</p>
        <p className="mt-0.5 flex items-center gap-1 text-[13px] text-ink-2"><CalendarDays className="h-3.5 w-3.5 shrink-0" />{eventDate(e.event_date)}</p>
        <div className="mt-3 flex items-end justify-between border-t border-line pt-3">
          <span className="text-[13px] text-ink-2">from <span className="text-[15px] font-semibold text-ink">{rupees(e.min_price)}</span></span>
          <span className="text-[13px] font-medium text-brand">Pick seats →</span>
        </div>
      </div>
    </Link>
  );
}

export default function EventsPage() {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [city, setCity] = useState<string | null>(null);
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const params = useCallback((after?: string) => {
    const p = new URLSearchParams({ limit: "6" });
    if (query) p.set("q", query);
    if (city) p.set("city", city);
    if (after) p.set("cursor", after);
    return p.toString();
  }, [query, city]);

  useEffect(() => {
    let live = true;
    setEvents(null);
    api<{ events: EventSummary[]; nextCursor: string | null }>(`/api/events?${params()}`).then((r) => {
      if (!live) return;
      setEvents(r.events);
      setCursor(r.nextCursor);
    });
    return () => { live = false; };
  }, [params]);

  const more = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    const r = await api<{ events: EventSummary[]; nextCursor: string | null }>(`/api/events?${params(cursor)}`);
    setEvents((e) => [...(e ?? []), ...r.events]);
    setCursor(r.nextCursor);
    setLoadingMore(false);
  };

  const submit = (e: FormEvent) => { e.preventDefault(); setQuery(q.trim()); };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Upcoming events</h1>
          <p className="mt-1 text-sm text-ink-2">Pick your exact seat. Seat maps update live as other people choose.</p>
        </div>
        <form onSubmit={submit} role="search" className="flex h-10 w-full max-w-sm items-center gap-2 rounded-lg border border-line-strong bg-white px-3 focus-within:border-brand">
          <Search className="h-4 w-4 text-ink-3" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search events, venues, categories" aria-label="Search events" className="w-full bg-transparent text-sm outline-none placeholder:text-ink-3" />
          {query && <button type="button" aria-label="Clear search" onClick={() => { setQ(""); setQuery(""); }} className="text-ink-3 hover:text-ink"><X className="h-4 w-4" /></button>}
        </form>
      </div>

      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="City">
        {[null, ...CITIES].map((c) => (
          <button key={c ?? "all"} role="radio" aria-checked={city === c} onClick={() => setCity(c)}
            className={`rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors ${city === c ? "border-ink bg-ink text-white" : "border-line-strong bg-white text-ink-2 hover:text-ink"}`}>
            {c ?? "All cities"}
          </button>
        ))}
      </div>

      {events === null ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-44 animate-pulse rounded-xl bg-white" />)}</div>
      ) : events.length === 0 ? (
        <div className="rounded-xl border border-line bg-white px-6 py-14 text-center">
          <p className="text-sm font-medium">No events match</p>
          <p className="mt-1 text-[13px] text-ink-2">Try another search or city.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{events.map((e) => <EventCard key={e.id} e={e} />)}</div>
      )}

      {cursor && (
        <div className="text-center">
          <button onClick={more} disabled={loadingMore} className="rounded-md border border-line-strong bg-white px-4 py-2 text-sm font-medium hover:bg-canvas disabled:opacity-60">
            {loadingMore ? "Loading…" : "Load more events"}
          </button>
        </div>
      )}
    </div>
  );
}
