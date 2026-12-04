import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

const FIXTURES = join(__dirname, "..", "fixtures");

async function upload(page: Page, name: string, buffer: Buffer) {
  await page.locator('input[type="file"]').first().setInputFiles({ name, mimeType: "application/octet-stream", buffer });
}

/** The value of one summary box, by its label. */
function summary(page: Page, label: string) {
  return page.locator("dl > div").filter({ has: page.locator("dt", { hasText: label }) }).locator("dd");
}

test("the demo file: summary, flagged values, non-computers, review filter", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /try a sample file/i }).click();

  await expect(page.getByRole("heading", { level: 1, name: "demo.xlsx" })).toBeVisible();
  await expect(summary(page, "Assets")).toHaveText("12");
  await expect(summary(page, "Not computers")).toHaveText("2");
  await expect(summary(page, "Need review")).toHaveText("4");
  await expect(summary(page, "Duplicate serials")).toHaveText("1");

  const table = page.getByRole("table", { name: "Assets in Assets" });
  await expect(table.getByRole("row")).toHaveCount(1 + 8);
  await expect(table.getByText("not a computer")).toHaveCount(2);
  // The repeated serial is flagged, and says where else it is.
  const serial = table.getByText("⚠ 7HKQ2M3").first();
  await serial.hover();
  await expect(page.getByRole("tooltip").filter({ hasText: "also on Assets, row 10" })).toBeVisible();

  await page.getByLabel(/needs review only/i).check();
  await expect(table.getByRole("row")).toHaveCount(1 + 2);
});

test("a file that can't be read: what went wrong, and a way back", async ({ page }) => {
  await page.goto("/");
  await upload(page, "locked.xlsx", readFileSync(join(FIXTURES, "broken/encrypted.xlsx")));

  // Next.js adds an empty route announcer with role alert too: take the one with a heading.
  const alert = page.getByRole("alert").filter({ has: page.getByRole("heading") });
  await expect(alert).toContainText("password-protected");
  await page.getByRole("button", { name: "Try another file" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "IT Asset Extractor" })).toBeVisible();
});

test("changing a column's field updates the table", async ({ page }) => {
  await page.goto("/");
  await upload(page, "spec.csv", Buffer.from("Serial,Spec\nABC1001,16GB\nABC1002,8GB\nABC1003,32GB\n"));

  const table = page.getByRole("table", { name: "Assets in spec" });
  const firstRow = table.getByRole("row").nth(1);
  const storage = firstRow.getByRole("cell").nth(7);
  await expect(storage).toHaveText("");

  await page.getByText(/^Columns:/).click();
  await page.getByLabel("Spec", { exact: true }).selectOption("storage");
  await expect(page.getByText("Updating…")).toBeHidden();
  await expect(storage).toHaveText(/^16 GB/);
});

test("export: CSV and JSON match the table", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /try a sample file/i }).click();
  await expect(summary(page, "Assets")).toHaveText("12");

  const [csvDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export CSV" }).click(),
  ]);
  expect(csvDownload.suggestedFilename()).toBe("demo-assets.csv");
  const csv = readFileSync(await csvDownload.path(), "utf8");
  const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
  // A header, then one row per asset shown: 8 in Assets and 4 in Old list.
  expect(lines[0]).toMatch(/^sheet,row,asset_tag,type,/);
  expect(lines).toHaveLength(1 + 12);

  const [jsonDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export JSON" }).click(),
  ]);
  const json = JSON.parse(readFileSync(await jsonDownload.path(), "utf8"));
  expect(json.schemaVersion).toBe(1);
  expect(json.assets).toHaveLength(12);
  expect(json.summary.needsReview).toBe(4);
});

test("a wide table says it has more columns, and keeps the row number in view", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: /try a sample file/i }).click();

  const table = page.getByRole("table", { name: "Assets in Assets" });
  const scroller = page.getByTestId("table-scroll");
  const hint = page.getByText(/more columns/i);
  await expect(hint).toBeVisible();

  // Scrolled to the end: the hint goes, the last columns are in view, and the row number stays.
  await scroller.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect(hint).toBeHidden();
  await expect(table.getByRole("columnheader", { name: /Purchase date/ })).toBeInViewport();
  await expect(table.getByRole("columnheader", { name: "Row" })).toBeInViewport();
});

test("on a phone, nothing is wider than the screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: /try a sample file/i }).click();
  await expect(page.getByRole("heading", { level: 1, name: "demo.xlsx" })).toBeVisible();

  // The table scrolls inside its own box; the page itself must not scroll sideways.
  const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(pageWidth).toBeLessThanOrEqual(390);
});
