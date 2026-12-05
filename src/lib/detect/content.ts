/**
 * Does a column's contents look like a field (SPEC §5, steps 2 and 3)?
 *
 * Two strengths: `strict` decides a column with no header match, so it must
 * be specific (a bare "14" could be anything); `loose` only checks a header
 * match, so it also accepts bare numbers ("14" under "Display").
 */
import type { Field } from "../model";
import { knownBrand } from "../vocab/brands";
import { CPU_FAMILY, DRIVE_WORD, findSizes, inches, looksLikeDate, specPieces } from "../vocab/specs";
import { knownType } from "../vocab/types";

const BARE_NUMBER = /^\d+(?:\.\d+)?$/;
const TAG = /^([a-z]{1,6})[-_ ]?\d{2,}$/i;
const SERIAL = /^[a-z0-9][a-z0-9-]{3,19}$/i;

type Check = (value: string) => boolean;

function isRam(v: string): boolean {
  const sizes = findSizes(v);
  const size = sizes[0];
  if (sizes.length !== 1 || !size || v.length > 25 || DRIVE_WORD.test(v) || CPU_FAMILY.test(v)) return false;
  const gb = size.gb * size.count;
  return gb >= 0.5 && gb <= 2048;
}

function isStorage(v: string): boolean {
  const sizes = findSizes(v);
  if (sizes.length === 0 || v.length > 60 || CPU_FAMILY.test(v)) return false;
  return DRIVE_WORD.test(v) || sizes.some((s) => s.count > 1) || sizes.every((s) => s.gb >= 128);
}

function isScreen(v: string): boolean {
  const n = inches(v);
  return n !== null && n >= 5 && n <= 100 && v.length <= 20;
}

function isCpu(v: string): boolean {
  return CPU_FAMILY.test(v) && findSizes(v).length === 0 && inches(v) === null && v.length <= 60;
}

/** A value that starts with a CPU family (`i5-1145G7`) is a CPU, though it has the shape of a serial. */
function isSerial(v: string): boolean {
  return SERIAL.test(v) && /\d/.test(v) && /[a-z]/i.test(v) && CPU_FAMILY.exec(v)?.index !== 0;
}

function isDescription(v: string): boolean {
  return v.length >= 12 && specPieces(v) >= 2;
}

const STRICT: Partial<Record<Field, Check>> = {
  assetTag: (v) => TAG.test(v),
  serial: isSerial,
  purchaseDate: looksLikeDate,
  description: isDescription,
  cpu: isCpu,
  ramGb: isRam,
  storage: isStorage,
  screenInch: isScreen,
  brand: (v) => knownBrand(v) !== null,
  type: (v) => knownType(v) !== null,
};

const bareIn = (min: number, max: number) => (v: string) => BARE_NUMBER.test(v) && Number(v) >= min && Number(v) <= max;

/** Only fields whose values have a shape are checked; free text (model, notes…) isn't. */
const LOOSE: Partial<Record<Field, Check>> = {
  serial: (v) => /^\S{3,30}$/.test(v),
  purchaseDate: (v) => looksLikeDate(v) || bareIn(20000, 80000)(v),
  ramGb: (v) => findSizes(v).length > 0 || bareIn(0.5, 65536)(v),
  storage: (v) => findSizes(v).length > 0 || bareIn(1, 100000)(v),
  screenInch: (v) => isScreen(v) || bareIn(5, 100)(v),
};

/** Fields in the order they win a tie: the more specific first. */
export const CONTENT_ORDER: readonly Field[] = [
  "assetTag",
  "serial",
  "purchaseDate",
  "description",
  "cpu",
  "ramGb",
  "storage",
  "screenInch",
  "brand",
  "type",
];

/** How sure a content match is, per field (SPEC §5). */
export const CONTENT_CONFIDENCE: Partial<Record<Field, number>> = {
  cpu: 0.8,
  brand: 0.8,
  type: 0.8,
  ramGb: 0.75,
  storage: 0.75,
  screenInch: 0.75,
  description: 0.75,
  serial: 0.7,
  assetTag: 0.7,
  purchaseDate: 0.6,
};

/** The share of values that fit a field, strictly. Null if the field has no check. */
export function strictFit(field: Field, values: string[]): number | null {
  const check = STRICT[field];
  if (!check || values.length === 0) return null;
  let share = values.filter(check).length / values.length;
  if (field === "assetTag") share = Math.min(share, sharedPrefixShare(values));
  if (field === "serial" && new Set(values.map((v) => v.toUpperCase())).size < values.length * 0.9) share = 0;
  if (field === "description" && average(values.map((v) => v.length)) <= 25) share = 0;
  return share;
}

/** The share of values that fit a field, loosely. Null if the field isn't checked. */
export function looseFit(field: Field, values: string[]): number | null {
  const check = LOOSE[field];
  if (!check || values.length === 0) return null;
  return values.filter(check).length / values.length;
}

/** Asset tags share a prefix (`IT-0001`, `IT-0002`); serials don't. */
function sharedPrefixShare(values: string[]): number {
  const counts = new Map<string, number>();
  for (const v of values) {
    const prefix = TAG.exec(v)?.[1]?.toUpperCase();
    if (prefix) counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
  }
  return Math.max(0, ...counts.values()) / values.length;
}

function average(ns: number[]): number {
  return ns.length === 0 ? 0 : ns.reduce((a, b) => a + b, 0) / ns.length;
}
