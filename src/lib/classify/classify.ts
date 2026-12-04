/**
 * Fills in what the row didn't say, from the model's product line, and
 * marks non-computers (SPEC §9). It never replaces a value: when it
 * disagrees with one, that value is capped at 0.6 with `VALUE_CONFLICT`.
 */
import type { Asset, Extracted, Warning } from "../model";
import { ASSET_TYPES } from "../vocab/types";
import { PRODUCT_LINES, type ProductLine } from "./product-lines";

const INFERRED = 0.85;

// Longest first: `Surface Laptop` before `Surface`, `Mac mini` before `Mac`.
// Each with its pattern made once: classify runs on every row of a large file.
const BY_LENGTH = [...PRODUCT_LINES]
  .sort((a, b) => b.line.length - a.line.length)
  .map((p) => ({ ...p, re: wordPattern(p.line) }));

/** The product line a model belongs to, or null. A short code needs its brand. */
export function productLineOf(model: string, brand: string | undefined): Omit<ProductLine, "pattern" | "code"> | null {
  const words = model.trim().split(/\s+/);
  const found = BY_LENGTH.find((p) => {
    if (p.code && p.brand !== brand) return false;
    if (p.pattern) return words.some((w) => p.pattern?.test(w));
    return p.re.test(model);
  });
  if (!found) return null;
  return found.type ? { line: found.line, brand: found.brand, type: found.type } : { line: found.line, brand: found.brand };
}

export function classify(asset: Asset): Asset {
  const line = asset.model ? productLineOf(asset.model.value, asset.brand?.value) : null;
  if (line && asset.model) {
    const inferred = <T>(value: T): Extracted<T> => ({
      value,
      confidence: INFERRED,
      source: "inferred",
      raw: asset.model?.raw ?? "",
      note: `From the product line ${line.line}.`,
    });
    asset.productLine = inferred(line.line);

    if (!asset.brand) asset.brand = inferred(line.brand);
    else if (asset.brand.value.toLowerCase() !== line.brand.toLowerCase()) {
      conflict(asset, "brand", asset.brand, `The brand says ${asset.brand.value}, but ${line.line} is a ${line.brand} line.`);
    }

    if (line.type) {
      if (!asset.type) asset.type = inferred(line.type);
      else if (group(asset.type.value) && group(asset.type.value) !== group(line.type)) {
        conflict(
          asset,
          "type",
          asset.type,
          `The type says ${asset.type.value}, but ${line.line} is a ${line.brand} ${line.type} line.`,
        );
      }
    }
  }

  const typeGroup = asset.type ? group(asset.type.value) : undefined;
  asset.isComputer = typeGroup !== "not_computer";
  if (!typeGroup) {
    asset.warnings.push(
      warning(
        asset,
        "TYPE_UNKNOWN",
        asset.type
          ? `"${asset.type.value}" is not a type we know; counted as a computer. Check it.`
          : "No type found; counted as a computer. Check it.",
        "type",
      ),
    );
  }
  return asset;
}

function conflict(asset: Asset, field: "brand" | "type", value: Extracted<string>, message: string) {
  if (value.source === "user") return;
  value.confidence = Math.min(value.confidence, 0.6);
  value.note = [value.note, message].filter(Boolean).join(" ");
  asset.warnings.push(warning(asset, "VALUE_CONFLICT", message, field));
}

function warning(asset: Asset, code: string, message: string, field: "brand" | "type"): Warning {
  return { code, message, sheet: asset.rowRef.sheet, row: asset.rowRef.row, field };
}

function group(type: string) {
  return ASSET_TYPES[type]?.group;
}

function wordPattern(word: string): RegExp {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
  return new RegExp(`(^|[^a-z0-9])${escaped}(?![a-z0-9])`, "i");
}
