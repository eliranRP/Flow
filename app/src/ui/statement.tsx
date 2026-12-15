import type { ReactNode } from "react";

/**
 * The method slot under a statement row's amount (FLOW-305): a 16px icon and a short label,
 * never truncated. `spoken` is what a screen reader hears in its place ("כרטיס שמסתיים ב־4242").
 * `ltr` isolates a Latin label (••4242, ACH).
 */
export type StatementMethod = { icon: ReactNode; text: string; spoken?: string; ltr?: boolean };

/** One muted fact on a statement row's second line. Accent marks a state to act on ("ממתינה לאישור"). */
/** `keep`: a state to act on that never drops off line 2; it shortens instead. `accent` also keeps it. */
export type StatementDetail = { text: string; tone?: "accent"; keep?: boolean };

/** "rtl" or "ltr" from the first strong character, so a Latin counterparty cuts at its end. */
export function textDir(text: string): "rtl" | "ltr" | undefined {
  const match = /[A-Za-zא-ת]/.exec(text);
  if (match == null) return undefined;
  return /[A-Za-z]/.test(match[0]) ? "ltr" : "rtl";
}
