import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTableCsv, buildTableExportMatrix, splitTableMonths, tableExportFilename } from "../src/lib/tableExport.ts";

const months = [{ key: "2026-10", label: "ต.ค. 69" }, { key: "2026-11", label: "พ.ย. 69" }];
const medicine = { หมวด: "27. ค่ายา", รหัสบัญชี: "5104030205.101", รายการบัญชี: 'ยา "ใช้ไป", ทดสอบ', plan: 169243264.81, total: 18297638.36, values: new Map([["2026-10", 9723714.60], ["2026-11", 8573923.76]]) };

test("matrix keeps the search result, annual plan, actual total and displayed columns", () => {
  const m = buildTableExportMatrix([medicine], months, 2570);
  assert.deepEqual(m.headers, ["หมวด", "รหัสบัญชี", "รายการบัญชี", "แผนปี 2570", "รวม", "ต.ค. 69", "พ.ย. 69"]);
  assert.deepEqual(m.rows[0], [medicine.หมวด, medicine.รหัสบัญชี, medicine.รายการบัญชี, 169243264.81, 18297638.36, 9723714.60, 8573923.76]);
  assert.equal(m.rows.length, 1);
});

test("CSV contains BOM, quoted Thai text, exact account code, numeric amounts and CRLF", () => {
  const csv = buildTableCsv([medicine], months, 2570);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes('"5104030205.101"'));
  assert.ok(csv.includes('"ยา ""ใช้ไป"", ทดสอบ"'));
  assert.ok(csv.includes("169243264.81,18297638.36,9723714.60,8573923.76"));
  assert.equal(csv.split("\r\n").length, 2);
});

test("CSV protects formula-like labels and preserves signed negative numeric amounts", () => {
  const row = { ...medicine, รายการบัญชี: " =SUM(1,2)", plan: 0, total: -10, values: new Map([["2026-10", -10]]) };
  const csv = buildTableCsv([row], months, 2570);
  assert.ok(csv.includes('"\' =SUM(1,2)"'));
  assert.ok(csv.endsWith(',"",-10.00,-10.00,""'));
});

test("PDF splits all 12 months, repeats plan and total, and preserves ordering without omissions", () => {
  const allMonths = Array.from({ length: 12 }, (_, i) => ({key: String(i), label: String(i)}));
  const sections = splitTableMonths(allMonths);
  assert.deepEqual(sections.map(s => s.length), [3,3,3,3]);
  assert.deepEqual(sections.flat(), allMonths);
  assert.deepEqual(splitTableMonths([]), [[]]);
  for (const section of sections) {
    const row = buildTableExportMatrix([medicine], section, 2570).rows[0];
    assert.equal(row[3], medicine.plan);
    assert.equal(row[4], medicine.total);
  }
});

test("all matching rows exported even across table pages and zero search result stays empty", () => {
  const rows = Array.from({ length: 319 }, (_, i) => ({...medicine, รหัสบัญชี: String(i)}));
  assert.equal(buildTableExportMatrix(rows, months, 2570).rows.length, 319);
  assert.equal(buildTableCsv(rows, months, 2570).split("\r\n").length, 320);
  assert.equal(buildTableExportMatrix([], months, 2570).rows.length, 0);
});

test("download names include fiscal year and Bangkok local date", () => {
  const date = new Date("2026-12-21T22:00:00Z");
  assert.equal(tableExportFilename(2570, "csv", date), "budget_records_2570_2026-12-22.csv");
  assert.equal(tableExportFilename(2570, "pdf", date), "budget_records_2570_2026-12-22.pdf");
});

test("local endpoint displays October through November and keeps annual plan", async () => {
  const { scopeTableRowsByMonth, resolveTableMonth } = await import("../src/lib/tableExport.ts");
  const november = scopeTableRowsByMonth([medicine], "2026-11");
  assert.equal(november[0].total, 18297638.36);
  assert.equal(november[0].plan, medicine.plan);
  assert.deepEqual([...november[0].values], [...medicine.values]);
  const out = buildTableExportMatrix(november, months, 2570);
  assert.deepEqual(out.headers.slice(3), ["แผนปี 2570", "รวม", "ต.ค. 69", "พ.ย. 69"]);
  assert.deepEqual(out.rows[0].slice(3), [169243264.81, 18297638.36, 9723714.60, 8573923.76]);
  const october = scopeTableRowsByMonth([medicine], "2026-10");
  assert.equal(october[0].total, 9723714.60);
  assert.equal(medicine.total, 18297638.36);
  assert.equal(resolveTableMonth("2026-11", months), "2026-11");
  assert.equal(resolveTableMonth("2026-11", months.slice(0, 1)), "all");
  assert.equal(resolveTableMonth("all", months), "all");
});

test("cumulative month filter retains previous-only rows and zero, excludes later-only rows", async () => {
  const { scopeTableRowsByMonth } = await import("../src/lib/tableExport.ts");
  const rows = [
    medicine,
    {...medicine, รหัสบัญชี: "zero", values: new Map([["2026-11", 0]]), total: 0},
    {...medicine, รหัสบัญชี: "prior", values: new Map([["2026-10", 123]]), total: 123},
    {...medicine, รหัสบัญชี: "later", values: new Map([["2026-12", 456]]), total: 456},
  ];
  const scoped = scopeTableRowsByMonth(rows, "2026-11");
  assert.deepEqual(scoped.map(r => r.รหัสบัญชี), [medicine.รหัสบัญชี, "zero", "prior"]);
  assert.equal(scoped[1].total, 0);
  assert.equal(scoped[2].total, 123);
  assert.equal(scopeTableRowsByMonth(rows, "all"), rows);
  assert.equal(scopeTableRowsByMonth(rows, "2025-09").length, 0);
});

test("cumulative period crosses January but never includes previous fiscal year or later months", async () => {
  const { scopeTableRowsByMonth } = await import("../src/lib/tableExport.ts");
  const r = {...medicine, values: new Map([["2026-09", 1], ["2026-10", 2], ["2026-12", 3], ["2027-01", 4], ["2027-02", 5]])};
  const result = scopeTableRowsByMonth([r], "2027-01")[0];
  assert.deepEqual([...result.values], [["2026-10", 2], ["2026-12", 3], ["2027-01", 4]]);
  assert.equal(result.total, 9);
  assert.equal(scopeTableRowsByMonth([r], "invalid").length, 0);
});

test("cumulative export filenames identify the ending month", () => {
  const date = new Date("2026-12-21T22:00:00Z");
  assert.equal(tableExportFilename(2570, "pdf", date, "2026-11"), "budget_records_2570_through_2026-11_2026-12-22.pdf");
  assert.equal(tableExportFilename(2570, "csv", date, "all"), "budget_records_2570_2026-12-22.csv");
});
