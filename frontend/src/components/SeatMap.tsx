"use client";
import { Check } from "lucide-react";
import type { Seat } from "@/lib/api";
import { rupees } from "@/lib/format";

const TIERS: { tier: Seat["tier"]; label: string; rows: string[] }[] = [
  { tier: "VIP", label: "VIP", rows: ["A", "B"] },
  { tier: "REGULAR", label: "Regular", rows: ["C", "D", "E", "F"] },
  { tier: "BALCONY", label: "Balcony", rows: ["G", "H"] },
];

function seatClass(s: Seat) {
  if (s.status === "BOOKED") return "bg-seat-booked border-seat-booked text-white cursor-not-allowed";
  if (s.status === "HELD" && s.mine) return "bg-seat-mine border-seat-mine text-white shadow-[0_2px_8px_rgba(37,99,235,0.35)]";
  if (s.status === "HELD") return "bg-seat-held border-seat-held text-white cursor-not-allowed";
  return "bg-seat-free border-line-strong text-ink-2 hover:border-brand hover:bg-brand-soft hover:text-brand";
}

const statusLabel = (s: Seat) => (s.status === "BOOKED" ? "booked" : s.status === "HELD" ? (s.mine ? "held by you" : "held by someone else") : "available");

export function SeatMap({ seats, onSeat, busySeat }: { seats: Seat[]; onSeat: (s: Seat) => void; busySeat: number | null }) {
  const byRow = new Map<string, Seat[]>();
  for (const s of seats) byRow.set(s.row, [...(byRow.get(s.row) ?? []), s]);

  return (
    <div className="overflow-x-auto">
      <div className="mx-auto w-fit min-w-[560px] px-2">
        <div className="mx-auto mb-8 w-4/5">
          <div className="h-2 rounded-full bg-gradient-to-r from-transparent via-ink-3 to-transparent opacity-60" />
          <p className="mt-2 text-center text-[11px] font-semibold tracking-[0.3em] text-ink-3">STAGE</p>
        </div>

        {TIERS.map((t) => {
          const price = seats.find((s) => s.tier === t.tier)?.price;
          return (
            <section key={t.tier} className="mb-5 last:mb-0" aria-label={`${t.label} seats`}>
              <p className="mb-2 text-center text-[12px] text-ink-2">
                <span className="font-semibold text-ink">{t.label}</span>{price ? ` · ${rupees(price)}` : ""}
              </p>
              <div className="space-y-1.5">
                {t.rows.map((row) => (
                  <div key={row} className="flex items-center gap-1.5">
                    <span className="w-5 text-center text-[11px] font-semibold text-ink-3">{row}</span>
                    {(byRow.get(row) ?? []).map((s) => (
                      <span key={s.id} className={`flex ${s.number === 7 ? "ml-5" : ""}`}>
                        <button
                          type="button"
                          onClick={() => onSeat(s)}
                          disabled={s.status === "BOOKED" || (s.status === "HELD" && !s.mine) || busySeat === s.id}
                          aria-pressed={s.mine}
                          aria-label={`Row ${s.row} seat ${s.number}, ${t.label}, ${rupees(s.price)}, ${statusLabel(s)}`}
                          title={`${s.row}${s.number} · ${t.label} · ${rupees(s.price)} · ${statusLabel(s)}`}
                          className={`flex h-8 w-8 items-center justify-center rounded-t-lg rounded-b-sm border text-[10.5px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${seatClass(s)} ${busySeat === s.id ? "animate-pulse" : ""}`}
                        >
                          {s.mine ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : s.number}
                        </button>
                      </span>
                    ))}
                    <span className="w-5 text-center text-[11px] font-semibold text-ink-3">{row}</span>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function SeatLegend() {
  const items = [
    { label: "Available", cls: "bg-seat-free border-line-strong" },
    { label: "Your seats", cls: "bg-seat-mine border-seat-mine" },
    { label: "Held by others", cls: "bg-seat-held border-seat-held" },
    { label: "Booked", cls: "bg-seat-booked border-seat-booked" },
  ];
  return (
    <ul className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] text-ink-2">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-2"><span className={`h-4 w-4 rounded-t-md rounded-b-sm border ${i.cls}`} />{i.label}</li>
      ))}
    </ul>
  );
}
