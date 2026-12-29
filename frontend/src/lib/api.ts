export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4100").replace(/\/$/, "");

const TOKEN_KEY = "seatsync.token";
export const tokenStore = {
  get: () => (typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY)),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const UNAUTHORIZED = "seatsync:unauthorized";

export async function api<T>(path: string, init: RequestInit & { idempotencyKey?: string } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("content-type", "application/json");
  const token = tokenStore.get();
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (init.idempotencyKey) headers.set("idempotency-key", init.idempotencyKey);
  const res = await fetch(`${API_URL}${path}`, { ...init, headers });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) window.dispatchEvent(new Event(UNAUTHORIZED));
    throw new ApiError(res.status, body.error ?? "ERROR", body.message ?? body.error ?? res.statusText, body.details);
  }
  return body as T;
}

export interface User { id: number; name: string; email: string }

export interface EventSummary {
  id: number;
  title: string;
  category: string;
  venue: string;
  city: string;
  event_date: string;
  min_price: number;
  seats_left: number;
}

export interface EventDetail extends Omit<EventSummary, "min_price"> {
  description: string;
}

export type SeatStatus = "AVAILABLE" | "HELD" | "BOOKED";
export interface Seat {
  id: number;
  row: string;
  number: number;
  tier: "VIP" | "REGULAR" | "BALCONY";
  price: number;
  status: SeatStatus;
  mine: boolean;
  holdExpiresAt: number | null;
}

export interface Order {
  id: number;
  eventId: number;
  totalAmount: number;
  status: string;
  createdAt: string;
  seats: { id: number; row: string; number: number; tier: string; price: number }[];
}

export interface OrderSummary {
  id: number;
  total_amount: number;
  status: string;
  created_at: string;
  event_id: number;
  title: string;
  venue: string;
  city: string;
  event_date: string;
  seats: { row: string; number: number; tier: string }[];
}
