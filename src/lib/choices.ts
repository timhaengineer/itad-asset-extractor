/**
 * Changes to the user's choices, each returning new choices (never changing
 * the old ones). Empty entries are removed, so "no choices" is always `{}`.
 */
import type { ColumnChoice, UserChoices } from "./contract";

type SheetChoices = NonNullable<UserChoices["sheets"]>[string];

function withSheet(choices: UserChoices, sheet: string, next: SheetChoices): UserChoices {
  const sheets = { ...choices.sheets };
  const cleaned = Object.fromEntries(
    Object.entries(next).filter(([, v]) => v !== undefined && !(typeof v === "object" && Object.keys(v).length === 0)),
  );
  if (Object.keys(cleaned).length === 0) delete sheets[sheet];
  else sheets[sheet] = cleaned;
  return Object.keys(sheets).length === 0 ? {} : { sheets };
}

export function sheetChoices(choices: UserChoices, sheet: string): SheetChoices {
  return choices.sheets?.[sheet] ?? {};
}

/** Ignore a sheet, or include it again. */
export function setSheetIgnored(choices: UserChoices, sheet: string, ignore: boolean): UserChoices {
  return withSheet(choices, sheet, { ...sheetChoices(choices, sheet), ignore: ignore || undefined });
}

/** Pick a header row, or `undefined` to let the app find it. */
export function setHeaderRow(choices: UserChoices, sheet: string, headerRow: number | undefined): UserChoices {
  return withSheet(choices, sheet, { ...sheetChoices(choices, sheet), headerRow });
}

/** Set a column's field, or `undefined` to let the app map it. */
export function setColumnChoice(
  choices: UserChoices,
  sheet: string,
  letter: string,
  choice: ColumnChoice | undefined,
): UserChoices {
  const current = sheetChoices(choices, sheet);
  const columns = { ...current.columns };
  if (choice === undefined) delete columns[letter];
  else columns[letter] = choice;
  return withSheet(choices, sheet, { ...current, columns });
}

/** Set a date column's day/month order, or `undefined` to let the app work it out. */
export function setDateOrder(
  choices: UserChoices,
  sheet: string,
  letter: string,
  order: "dmy" | "mdy" | undefined,
): UserChoices {
  const current = sheetChoices(choices, sheet);
  const dateOrder = { ...current.dateOrder };
  if (order === undefined) delete dateOrder[letter];
  else dateOrder[letter] = order;
  return withSheet(choices, sheet, { ...current, dateOrder });
}

/** Forget every choice for a sheet. */
export function resetSheet(choices: UserChoices, sheet: string): UserChoices {
  return withSheet(choices, sheet, {});
}

export function hasSheetChoices(choices: UserChoices, sheet: string): boolean {
  return Object.keys(sheetChoices(choices, sheet)).length > 0;
}
