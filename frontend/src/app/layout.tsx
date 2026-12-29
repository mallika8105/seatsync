import type { Metadata } from "next";
import { Suspense } from "react";
import "@fontsource-variable/inter";
import "./globals.css";
import { AuthProvider } from "@/lib/auth";
import { Header } from "@/components/Header";

export const metadata: Metadata = {
  title: "SeatSync — book live events, pick your seat",
  description: "Live seat maps that update as other people pick seats. Hold a seat for 5 minutes and book it without ever being double-booked.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="bg-canvas text-ink antialiased">
        <AuthProvider>
          {/* usePathname() is request data under Cache Components, so the header streams in */}
          <Suspense fallback={<div className="h-16 border-b border-line bg-white" />}>
            <Header />
          </Suspense>
          <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
        </AuthProvider>
      </body>
    </html>
  );
}
