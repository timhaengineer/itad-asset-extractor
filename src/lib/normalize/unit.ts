/** A unit named in a header, passed to the normalizer (SPEC §5): `RAM (GB)`, `Disk TB`, `Screen (in)`. */
export type HeaderUnit = "gb" | "mb" | "tb" | "in" | "cm";

export function unitFromHeader(header: string): HeaderUnit | undefined {
  const m = /\b(gb|mb|tb|in|inch|inches|cm)\b/i.exec(header.replace(/[()[\]]/g, " "));
  const unit = m?.[1]?.toLowerCase();
  if (unit === "inch" || unit === "inches") return "in";
  if (unit === "gb" || unit === "mb" || unit === "tb" || unit === "in" || unit === "cm") return unit;
  return undefined;
}
