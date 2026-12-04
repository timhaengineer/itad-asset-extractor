import type { ColumnChoice, ColumnMapping } from "../contract";
import type { Field } from "../model";
import { compactName, editDistance, isEmptyValue, normalizeName } from "../vocab/text";
import { CONTENT_CONFIDENCE, CONTENT_ORDER, looseFit, strictFit } from "./content";
import { FIELD_LABELS, FIELD_NAMES } from "./field-names";
import type { Table } from "./types";

/** How many filled values of a column are looked at. */
const SAMPLE = 50;
/** A content match needs this share of values to fit. */
const MIN_CONTENT_FIT = 0.7;
/** A header match whose values fit less than this is lowered. */
const MIN_HEADER_FIT = 0.5;
/** The most any mapping can have when it is unsure (SPEC §2). */
const UNSURE = 0.6;

type Match = {
  field: Field | null;
  confidence: number;
  source: ColumnMapping["source"];
  note?: string;
  ignored?: boolean;
};

const NONE: Match = { field: null, confidence: 0, source: "none" };

/**
 * Gives each column of a table a field, or none (SPEC §5): the user's choice
 * first, then header name, near name or a name inside the header, then
 * contents. Columns with no field are kept in `Asset.extras` under their
 * label, unless the user chose to ignore them.
 *
 * `choices` are the user's, by column letter (SPEC §1).
 */
export function mapColumns(table: Table, choices: Record<string, ColumnChoice> = {}): ColumnMapping[] {
  const labels = columnLabels(table.columns);
  const headerUnsure = table.headerRow !== null && table.headerConfidence < 0.7;

  const mapped = table.columns.map((column, i) => {
    const values = table.rows
      .map((r) => (r.cells[i] ?? "").trim())
      .filter((v) => !isEmptyValue(v))
      .slice(0, SAMPLE);

    const samples = [...new Set(values)].slice(0, 3);
    const chosen = choices[column.letter];
    let match: Match;
    if (chosen !== undefined) {
      match = userMatch(chosen);
    } else {
      let auto = column.header ? matchHeader(column.header) : null;
      if (auto?.field) auto = checkContents(auto, auto.field, values);
      if (!auto?.field) auto = matchContents(values) ?? auto ?? NONE;
      if (headerUnsure && auto.field) auto = cap(auto, "The header row is unsure, so this match is too.");
      match = auto;
    }
    return { letter: column.letter, header: column.header, label: labels[i] ?? column.letter, samples, match };
  });

  // One column per field: the most confident wins, then the leftmost.
  // Description is the exception: several columns can describe an asset.
  const winners = new Map<Field, (typeof mapped)[number]>();
  for (const m of mapped) {
    const field = m.match.field;
    if (!field || field === "description") continue;
    const best = winners.get(field);
    if (!best || m.match.confidence > best.match.confidence) winners.set(field, m);
  }

  return mapped.map(({ letter, header, label, samples, match }) => {
    const winner = match.field ? winners.get(match.field) : undefined;
    if (match.field && winner && winner.letter !== letter) {
      const how = winner.match.source === "user" ? "was set by you" : "was used";
      match = { ...NONE, note: `Also looks like ${FIELD_LABELS[match.field]}; column ${winner.letter} ${how}.` };
    }
    const out: ColumnMapping = {
      letter,
      header,
      label,
      field: match.field,
      confidence: match.confidence,
      source: match.source,
      samples,
    };
    if (match.note) out.note = match.note;
    if (match.ignored) out.ignored = true;
    return out;
  });
}

/**
 * The name each column's values go under in `Asset.extras`: the header;
 * `Column F` when it is empty; `Notes (G)` when the header was already used
 * (compared ignoring case), so no column overwrites another.
 */
export function columnLabels(columns: { letter: string; header: string }[]): string[] {
  const seen = new Set<string>();
  return columns.map(({ letter, header }) => {
    const base = header === "" ? `Column ${letter}` : header;
    const label = seen.has(base.toLowerCase()) ? `${base} (${letter})` : base;
    seen.add(label.toLowerCase());
    return label;
  });
}

/** The user's choice is trusted fully (SPEC §2). */
function userMatch(choice: ColumnChoice): Match {
  if (choice === "ignore") return { field: null, confidence: 1, source: "user", ignored: true };
  if (choice === "none") return { field: null, confidence: 1, source: "user" };
  return { field: choice, confidence: 1, source: "user" };
}

/** Step 1. Returns a no-field match with a note when the header is ambiguous. */
function matchHeader(header: string): Match | null {
  const norm = normalizeName(header);
  const compact = compactName(header);
  if (!norm) return null;

  const exact = FIELD_NAMES.find((n) => n.name === norm || n.name.replace(/ /g, "") === compact);
  if (exact) return { field: exact.field, confidence: 0.95, source: "header" };

  const padded = ` ${norm} `;
  const contained = FIELD_NAMES.filter((n) => padded.includes(` ${n.name} `));
  const fields = [...new Set(contained.map((n) => n.field))];
  if (fields.length >= 2) {
    // "CPU / RAM / Disk", "Make/Model": a combined column. Without a separator
    // ("Storage location") it's unclear which field is meant.
    if (/[/,&+|]|\band\b/i.test(header)) {
      return { field: "description", confidence: 0.95, source: "header", note: `"${header}" names several fields, so it is read as a description.` };
    }
    return { ...NONE, note: `"${header}" could be ${fields.map((f) => FIELD_LABELS[f]).join(" or ")}.` };
  }

  // Short words are too close to each other to guess a typo ("ROM" is one
  // letter from "room"), so both the header and the name need 4+ letters.
  let near: { field: Field; name: string; distance: number } | null = null;
  for (const n of norm.length < 4 ? [] : FIELD_NAMES) {
    if (n.name.length < 4) continue;
    const distance = editDistance(norm, n.name);
    const allowed = n.name.length > 5 ? 2 : 1;
    if (distance > 0 && distance <= allowed && (!near || distance < near.distance)) near = { ...n, distance };
  }
  if (near) {
    return { field: near.field, confidence: 0.85, source: "fuzzy", note: `"${header}" looks like a misspelling of "${near.name}".` };
  }

  const inside = contained[0];
  if (inside) {
    return { field: inside.field, confidence: 0.85, source: "fuzzy", note: `"${header}" contains "${inside.name}".` };
  }
  return null;
}

/** Step 3: a header match whose values mostly don't fit is lowered. */
function checkContents(match: Match, field: Field, values: string[]): Match {
  if (values.length < 2) return match;
  const fit = looseFit(field, values);
  if (fit === null || fit >= MIN_HEADER_FIT) return match;
  return cap(match, `Most values in this column don't look like ${FIELD_LABELS[field]}.`);
}

/** Step 2: the field most values fit, if 70% or more do. */
function matchContents(values: string[]): Match | null {
  if (values.length < 2) return null;
  const fits = CONTENT_ORDER.map((field) => ({ field, fit: strictFit(field, values) ?? 0 })).filter(
    (f) => f.fit >= MIN_CONTENT_FIT,
  );
  const best = fits.reduce<(typeof fits)[number] | null>((b, f) => (!b || f.fit > b.fit ? f : b), null);
  if (!best) return null;

  const fitting = Math.round(best.fit * values.length);
  const match: Match = {
    field: best.field,
    confidence: CONTENT_CONFIDENCE[best.field] ?? UNSURE,
    source: "content",
    note: `${fitting} of ${values.length} values look like ${FIELD_LABELS[best.field]}.`,
  };
  // Sizes such as 256 GB fit both RAM and storage.
  const both = fits.some((f) => f.field === "ramGb") && fits.some((f) => f.field === "storage");
  return both ? cap(match, "These sizes could be RAM or storage.") : match;
}

function cap(match: Match, note: string): Match {
  return {
    ...match,
    confidence: Math.min(match.confidence, UNSURE),
    note: match.note ? `${match.note} ${note}` : note,
  };
}
