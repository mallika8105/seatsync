export const rupees = (n: number) => `₹${new Intl.NumberFormat("en-IN").format(n)}`;

export const eventDate = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export const dayMonth = (iso: string) => {
  const d = new Date(iso);
  return { day: d.toLocaleDateString("en-IN", { day: "2-digit" }), month: d.toLocaleDateString("en-IN", { month: "short" }).toUpperCase() };
};

export const countdown = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
