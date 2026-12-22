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
