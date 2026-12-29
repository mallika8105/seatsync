"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Ticket } from "lucide-react";
import { useAuth } from "@/lib/auth";

export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-white">
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="currentColor" aria-hidden="true">
          <rect x="3" y="11" width="5" height="6" rx="1.5" /><rect x="9.5" y="11" width="5" height="6" rx="1.5" /><rect x="16" y="11" width="5" height="6" rx="1.5" />
          <rect x="6" y="4.5" width="5" height="5" rx="1.5" opacity=".55" /><rect x="13" y="4.5" width="5" height="5" rx="1.5" opacity=".55" />
        </svg>
      </span>
      <span className="text-[17px] font-semibold tracking-tight">SeatSync</span>
    </span>
  );
}

export function Header() {
  const path = usePathname();
  const { user, ready: authReady, logout } = useAuth();
  // Auth lives in localStorage, which the server can't see. The header streams in under
  // <Suspense>, so by the time it hydrates the auth state may already be known; rendering the
  // account area only after this component mounts keeps the first client render identical
  // to the server HTML (no hydration mismatch).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const ready = mounted && authReady;
  const link = (href: string, label: string) => (
    <Link href={href} className={`text-sm font-medium transition-colors ${path === href || (href !== "/" && path.startsWith(href)) ? "text-ink" : "text-ink-2 hover:text-ink"}`}>{label}</Link>
  );
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-6">
        <Link href="/" aria-label="SeatSync home"><Logo /></Link>
        <nav className="flex items-center gap-6">
          {link("/", "Events")}
          {user && link("/bookings", "My bookings")}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          {!ready ? null : user ? (
            <>
              <span className="hidden items-center gap-2 text-sm text-ink-2 sm:flex">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-soft text-[12px] font-semibold text-brand">{user.name.slice(0, 1).toUpperCase()}</span>
                {user.name}
              </span>
              <button onClick={logout} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-canvas hover:text-ink">Sign out</button>
            </>
          ) : (
            <Link href={`/login?next=${encodeURIComponent(path)}`} className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3.5 py-2 text-sm font-medium text-white hover:bg-black">
              <Ticket className="h-4 w-4" /> Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
