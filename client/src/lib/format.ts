import type { NumLike, Priority } from "./api";

export const num = (v: NumLike | null | undefined): number | null =>
  v === null || v === undefined || v === "" ? null : Number(v);

export function minutes(v: NumLike | null | undefined): string {
  const m = num(v);
  if (m === null) return "—";
  if (m < 60) return `${Math.round(m)}m`;
  const h = m / 60;
  return h < 24 ? `${h.toFixed(1)}h` : `${(h / 24).toFixed(1)}d`;
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export const money = (v: NumLike | null | undefined): string =>
  num(v) === null ? "—" : `$${num(v)!.toLocaleString()}`;

export const label = (s: string): string => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** Badge variant per priority: only urgent is alarming, high is emphasized. */
export function priorityVariant(p: Priority): "destructive" | "default" | "secondary" | "outline" {
  return p === "urgent" ? "destructive" : p === "high" ? "default" : p === "medium" ? "secondary" : "outline";
}
