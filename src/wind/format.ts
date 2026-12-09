import { formatSpan } from "../adjust/format";
import type { LegEffect, Shares } from "./adjust";

/** Display helpers for the wind card. Rounding happens here only; the numbers underneath are never rounded. */

/** "12 mph", "7.5 mph": whole numbers from 10 up, one decimal below. */
export function formatMph(mph: number): string {
  const text = mph >= 10 ? Math.round(mph).toString() : Number(mph.toFixed(1)).toString();
  return `${text} mph`;
}

export function formatDegrees(degrees: number): string {
  return `${Math.round(degrees) % 360}°`;
}

/** "+8.3 s" / "-4.0 s" / "0.0 s": signed, tenths, like the rest of the app's times. */
export function formatImpact(seconds: number): string {
  const rounded = Math.round(seconds * 10) / 10;
  if (rounded === 0) return "0.0 s";
  return `${rounded > 0 ? "+" : "-"}${Math.abs(rounded).toFixed(1)} s`;
}

export const EFFECT_LABEL: Record<LegEffect, string> = {
  head: "Headwind",
  tail: "Tailwind",
  cross: "Crosswind",
  mixed: "Mixed",
  calm: "Calm",
  unknown: "Direction unknown",
};

/** One sentence on what the wind does to the whole race. Under half a second counts as "about the same". */
export function describeImpact(impactSeconds: number, originalSeconds: number): string {
  if (Math.abs(impactSeconds) < 0.5) return "The wind makes about no difference to your target.";
  const percent = ((Math.abs(impactSeconds) / originalSeconds) * 100).toFixed(1);
  const direction = impactSeconds > 0 ? "slower" : "faster";
  return `About ${formatSpan(impactSeconds)} ${direction} than your target for the same effort (${percent}%).`;
}

/** "Headwind for 48% of the way, tailwind for 46%, crosswind for 6%." Only the parts that are not zero. */
export function describeShares(shares: Shares): string {
  const parts: string[] = [];
  const add = (share: number, word: string) => {
    const percent = Math.round(share * 100);
    if (percent > 0) parts.push(`${word} ${percent}%`);
  };
  add(shares.head, "headwind");
  add(shares.tail, "tailwind");
  add(shares.cross, "crosswind");
  add(shares.calm, "calm");
  add(shares.unadjusted, "direction unknown");
  if (parts.length === 0) return "";
  const text = parts.join(", ");
  return `Share of the distance: ${text}.`;
}

/** The plausible range, in words: "about 14 to 32 seconds slower", or "from 3 seconds faster to 5 seconds slower". */
export function describeRange(lowSeconds: number, highSeconds: number): string {
  const [a, b] = lowSeconds <= highSeconds ? [lowSeconds, highSeconds] : [highSeconds, lowSeconds];
  const wholeA = Math.round(a);
  const wholeB = Math.round(b);
  if (wholeA === wholeB) {
    if (wholeA === 0) return "no difference";
    return `about ${formatSpan(a)} ${a > 0 ? "slower" : "faster"}`;
  }
  if (wholeA >= 0) return `about ${formatSpan(a)} to ${formatSpan(b)} slower`;
  if (wholeB <= 0) return `about ${formatSpan(b)} to ${formatSpan(a)} faster`;
  return `from ${formatSpan(a)} faster to ${formatSpan(b)} slower`;
}
