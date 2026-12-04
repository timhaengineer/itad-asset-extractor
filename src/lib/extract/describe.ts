/**
 * Finds fields inside combined text (SPEC §7), like
 * `HP EliteBook 840 G8 / i5 / 16GB / 256GB SSD / 14in`. Each piece found
 * goes through its field's normalizer (§6), so each rule is written once.
 * Pieces are found in a fixed order, each removed before the next step.
 */
import type { Storage } from "../model";
import { normalizeBrand } from "../normalize/brand";
import { normalizeCpu } from "../normalize/cpu";
import { normalizeRam } from "../normalize/ram";
import type { Normalized } from "../normalize/result";
import { tidy } from "../normalize/result";
import { normalizeScreen } from "../normalize/screen";
import { normalizeStorage } from "../normalize/storage";
import { normalizeModel } from "../normalize/text";
import { normalizeType } from "../normalize/type";
import { BRAND_NAMES } from "../vocab/brands";
import { CPU_FAMILY } from "../vocab/specs";
import { ASSET_TYPES } from "../vocab/types";

/** One value found in the text: the piece it came from, and how sure. */
export type Piece<T> = { value: T; raw: string; cap?: number; note?: string };

export type Described = {
  brand?: Piece<string>;
  model?: Piece<string>;
  type?: Piece<string>;
  cpu?: Piece<string>;
  ramGb?: Piece<number>;
  storage?: Piece<Storage>;
  screenInch?: Piece<number>;
  /** Things noticed but not used, like a size that could be RAM or storage. */
  notes: string[];
};

const NUM = String.raw`\d+(?:\.\d+)?`;
const UNIT = String.raw`(?:tib|tb|gib|gb|g|mb)\b`;
const SIZE = String.raw`(?:\d+\s*x\s*)?${NUM}\s*${UNIT}`;
const DRIVE = String.raw`(?:nvme|ssd|hdd|emmc|sas|sata|m\.2)\b`;

/** `256GB SSD`, `512GB NVMe SSD`, `SSD 512GB`. */
const STORAGE_MARKED = new RegExp(String.raw`${SIZE}(?:\s*${DRIVE})+|${DRIVE}(?:\s*${DRIVE})*\s*${SIZE}`, "gi");
/** `8x 8TB`: a count makes it a drive, if the size is 100 GB or more. */
const STORAGE_COUNTED = new RegExp(String.raw`\d+\s*x\s*${NUM}\s*${UNIT}`, "gi");
/** `16 GB RAM`, `64GB DDR5`, `RAM: 16GB`. */
const RAM_MARKED = new RegExp(
  String.raw`${SIZE}\s*(?:of\s+)?(?:ram|memory|ddr\d?\w*)\b(?:[\s-]*\d{4}\b)?|(?:ram|memory)\s*:?\s*${SIZE}`,
  "gi",
);
const SCREEN = /\b\d{1,3}(?:\.\d+)?\s*(?:"|”|''|-?inch(?:es)?\b|in\b\.?)/gi;
const BARE_SIZE = new RegExp(String.raw`\b${NUM}\s*${UNIT}`, "gi");

/** After a CPU family: a tier word, or a model number (not a size). */
const CPU_TIER = /^(?:gold|silver|bronze|platinum|pro|max|ultra|w)$/i;
const CPU_WORD = /^[a-z0-9+-]*\d[a-z0-9+-]*$/i;
const IS_SIZE = new RegExp(String.raw`^${NUM}\s*${UNIT}`, "i");

/** Type words that are also model names (`MacBook Pro`), or a screen (`14in display`). */
const NOT_TYPE_WORDS = new Set(["macbook", "ipad", "iphone", "display", "screen"]);
// Longest first, each with its pattern made once: describe runs on every row of a large file.
const TYPE_WORDS: { word: string; type: string; re: RegExp }[] = Object.entries(ASSET_TYPES)
  .flatMap(([type, info]) => [type.toLowerCase(), ...info.names].map((word) => ({ word, type, re: wordPattern(word) })))
  .filter(({ word }) => !NOT_TYPE_WORDS.has(word))
  .sort((a, b) => b.word.length - a.word.length);
const BRAND_WORDS: { word: string; re: RegExp }[] = [...BRAND_NAMES]
  .sort((a, b) => b.length - a.length)
  .map((word) => ({ word, re: wordPattern(word) }));
const CPU = new RegExp(CPU_FAMILY.source, "i");

/** Short forms of product lines, per brand (SPEC §7). */
const ABBREVIATIONS: Record<string, Record<string, string>> = {
  Dell: { lat: "Latitude", opti: "OptiPlex", prec: "Precision" },
  HP: { eb: "EliteBook", pb: "ProBook", ed: "EliteDesk" },
  Lenovo: { tp: "ThinkPad", tc: "ThinkCentre" },
};

const SEPARATORS = /\s+[-/|]\s+|[/|,;()[\]{}]|\s-\s|^\s*-\s*|\s*-\s*$/g;

export function describe(input: string): Described {
  const out: Described = { notes: [] };
  let text = ` ${tidy(input)} `;
  if (text.trim() === "") return out;

  const take = (pattern: RegExp): string[] => {
    const found: string[] = [];
    text = text.replace(pattern, (m) => {
      found.push(m.trim());
      return " | ";
    });
    return found;
  };

  // 1. Storage with a marker.
  const marked = take(STORAGE_MARKED);
  const counted = take(STORAGE_COUNTED).filter((piece) => {
    const r = normalizeStorage(piece);
    return r.status === "ok" && r.value.every((d) => d.unit !== "GB" || d.size >= 100);
  });
  const drives = [...marked, ...counted];
  if (drives.length > 0) out.storage = piece(normalizeStorage(drives.join(" + ")), drives.join(" + "));

  // 2. RAM with a marker.
  const ram = take(RAM_MARKED)[0];
  if (ram) out.ramGb = piece(normalizeRam(ram), ram);

  // 3. Screen: 5 to 100 inches.
  text = text.replace(SCREEN, (m) => {
    if (out.screenInch) return m;
    const r = normalizeScreen(m.trim());
    if (r.status !== "ok") return m;
    out.screenInch = piece(r, m.trim());
    return " | ";
  });

  // 4. CPU: a known family, with an optional count and maker.
  const cpu = findCpu(text);
  if (cpu) {
    text = text.slice(0, cpu.start) + " | " + text.slice(cpu.end);
    out.cpu = piece(normalizeCpu(cpu.text), cpu.text);
  }

  // 5. Sizes left without a marker. A type word is looked at first: a lone large size on a server is unclear.
  const onServer = TYPE_WORDS.some((t) => (t.type === "Server" || t.type === "NAS") && t.re.test(text));
  const bare = take(BARE_SIZE);
  placeBareSizes(out, bare, onServer);

  // 6. Brand: the longest known name, as a whole word.
  const brandName = BRAND_WORDS.find((b) => b.re.test(text))?.word;
  if (brandName) {
    const raw = cutWord(brandName);
    out.brand = piece(normalizeBrand(raw), raw);
  }

  // 7. Type: a type word.
  const typeWord = TYPE_WORDS.find((t) => t.re.test(text));
  if (typeWord) {
    const raw = cutWord(typeWord.word);
    out.type = piece(normalizeType(raw), raw);
  }

  // 8. Model: the text left over.
  const rest = tidy(text.replace(SEPARATORS, " ").replace(/\s+-\s+/g, " "));
  if (rest) {
    const model = expand(rest, out.brand?.value);
    const result = normalizeModel(model.text);
    const anythingElse = out.brand || out.cpu || out.ramGb || out.storage || out.screenInch || out.type;
    const cap = model.note ? 0.6 : anythingElse ? undefined : 0.6;
    const note = model.note ?? (anythingElse ? undefined : "Only plain text; it may not be a model.");
    out.model = piece(result, rest, cap, note);
  }
  return out;

  /** Removes the first whole-word match of `word` and returns it as written. */
  function cutWord(word: string): string {
    const re = new RegExp(String.raw`(^|[^a-z0-9])(${escape(word).replace(/ /g, "\\s+")})(?![a-z0-9])`, "i");
    const m = re.exec(text);
    if (!m) return word;
    const start = m.index + (m[1]?.length ?? 0);
    const raw = m[2] ?? word;
    text = `${text.slice(0, start)} ${text.slice(start + raw.length)}`;
    return raw;
  }
}

/** Bare sizes (SPEC §7 step 5). */
function placeBareSizes(out: Described, sizes: string[], onServer: boolean) {
  if (sizes.length === 0) return;
  const gb = (s: string) => {
    const r = normalizeStorage(s);
    if (r.status !== "ok") return 0;
    return r.value.reduce((sum, d) => sum + d.count * d.size * (d.unit === "TB" || d.unit === "TiB" ? 1000 : 1), 0);
  };
  const leaveOut = (s: string, why: string) => out.notes.push(`${s} left out: ${why}`);

  if (out.storage) {
    const [first, ...rest] = sizes;
    if (first && !out.ramGb) out.ramGb = piece(normalizeRam(first), first, 0.7, "A size without a marker; storage was already found, so taken as RAM.");
    else if (first) leaveOut(first, "RAM and storage were already found.");
    for (const s of rest) leaveOut(s, "RAM and storage were already found.");
    return;
  }
  if (sizes.length >= 2) {
    const sorted = [...sizes].sort((a, b) => gb(a) - gb(b));
    const small = sorted[0] ?? "";
    const large = sorted[sorted.length - 1] ?? "";
    if (!out.ramGb) out.ramGb = piece(normalizeRam(small), small, 0.7, "Sizes without a marker; the smaller taken as RAM.");
    out.storage = piece(normalizeStorage(large), large, 0.7, "Sizes without a marker; the larger taken as storage.");
    for (const s of sorted.slice(1, -1)) leaveOut(s, "more than two sizes without a marker.");
    return;
  }
  const lone = sizes[0] ?? "";
  if (out.ramGb) {
    out.storage = piece(normalizeStorage(lone), lone, 0.7, "A size without a marker; RAM was already found, so taken as storage.");
    return;
  }
  const size = gb(lone);
  if (onServer && size > 64) return leaveOut(lone, "on a server it could be RAM or storage.");
  if (size <= 64) out.ramGb = piece(normalizeRam(lone), lone, 0.6, "A lone size without a marker; taken as RAM.");
  else if (size >= 128) out.storage = piece(normalizeStorage(lone), lone, 0.6, "A lone size without a marker; taken as storage.");
  else leaveOut(lone, "it could be RAM or storage.");
}

/** A CPU family in the text, with a count before it and its model number after it. */
function findCpu(text: string): { start: number; end: number; text: string } | null {
  const family = CPU.exec(text);
  if (!family) return null;
  let start = family.index;
  let end = family.index + family[0].length;

  const before = /(?:(\d+)\s*x\s*)?(?:(?:intel|amd|apple|qualcomm)\s+)?$/i.exec(text.slice(0, start));
  if (before && before[0]) start -= before[0].length;

  // A suffix joined on (`Core i7-1165G7`), then up to two words: a tier or a model number.
  const joined = /^[-a-z0-9+]*/i.exec(text.slice(end));
  end += joined?.[0].length ?? 0;
  for (let i = 0; i < 2; i++) {
    const next = /^\s+([a-z0-9+-]+)/i.exec(text.slice(end));
    const word = next?.[1];
    if (!next || !word || IS_SIZE.test(text.slice(end).trimStart())) break;
    if (!(CPU_TIER.test(word) || CPU_WORD.test(word))) break;
    end += next[0].length;
  }
  return { start, end, text: tidy(text.slice(start, end)) };
}

/** Expands a known short form at the front of the model (`Lat 5420` → `Latitude 5420`). */
function expand(model: string, brand: string | undefined): { text: string; note?: string } {
  const first = model.split(" ")[0] ?? "";
  const full = brand ? ABBREVIATIONS[brand]?.[first.toLowerCase()] : undefined;
  if (!full) return { text: model };
  return { text: `${full}${model.slice(first.length)}`, note: `"${first}" read as ${full}.` };
}

function piece<T>(result: Normalized<T>, raw: string, cap?: number, note?: string): Piece<T> | undefined {
  if (result.status !== "ok") return undefined;
  const caps = [result.cap, cap].filter((c): c is number => c !== undefined);
  const notes = [note, result.note].filter(Boolean).join(" ");
  const p: Piece<T> = { value: result.value, raw };
  if (caps.length > 0) p.cap = Math.min(...caps);
  if (notes) p.note = notes;
  return p;
}

/** `word` as a whole word, any case, any spaces between its parts. */
function wordPattern(word: string): RegExp {
  return new RegExp(String.raw`(^|[^a-z0-9])${escape(word).replace(/ /g, "\\s+")}(?![a-z0-9])`, "i");
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
