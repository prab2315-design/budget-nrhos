import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateFinancialRisk } from "../src/data/financialRisk.ts";
import { parseCsv } from "../src/data/csv.ts";

const trHeader = ["ลำดับ", "เดือน", "รหัสบัญชี", "หมวด", "รายการบัญชี", "ยอดจริง", "ประเภท"];
const planHeader = ["ลำดับ", "รหัสบัญชี", "หมวด", "รายการบัญชี", "แผนรายรับ", "แผนรายจ่าย"];
const actual = (income, expense) => [
  trHeader,
  ["1", " ต.ค. 2026", "101", "หมวดรายรับ", "รับเงิน", income, "รายรับ"],
  ["2", " พ.ย. 2026", "201", "หมวดรายจ่าย", "จ่ายเงิน", expense, "รายจ่าย"],
];
const plan = (amount) => [
  planHeader,
  ["1", "201", "หมวดรายจ่าย", "แผน", "", amount],
  ["", "", "", "รวม", "", "999999"], // SUMIF(A, ">0") must exclude summary rows
];
const states = (result) => result.rules.map((r) => r.state);
const evaluate = (income, expense, amount) => calculateFinancialRisk(actual(income, expense), plan(amount));

test("normal values and excluded rollup rows", () => {
  const r = evaluate("1,000.00", "780", "9000");
  assert.deepEqual(states(r), ["normal", "normal", "normal", "normal"]);
  assert.equal(r.expensePlanTotal, 9000);
  assert.equal(r.rules[0].value, 220);
  assert.equal(r.rules[1].value, 78);
});

test("85% is not a warning, above 85% is", () => {
  assert.equal(evaluate("100", "85", "1000").rules[1].state, "normal");
  assert.equal(evaluate("100", "85.01", "1000").rules[1].state, "warning");
});

test("90–100% warning band includes both endpoints and not 100.01%", () => {
  const check = (expense) => evaluate("200", expense, "100").rules.slice(2).map((r) => r.state);
  assert.deepEqual(check("89.99"), ["normal", "normal"]);
  assert.deepEqual(check("90"), ["warning", "normal"]);
  assert.deepEqual(check("100"), ["warning", "normal"]);
  assert.deepEqual(check("100.01"), ["outOfBand", "critical"]);
});

test("negative balance is critical, zero balance is normal", () => {
  assert.equal(evaluate("100", "100.01", "1000").rules[0].state, "critical");
  assert.equal(evaluate("100", "100", "1000").rules[0].state, "normal");
});

test("zero income or plan cannot be used as a percentage denominator", () => {
  assert.deepEqual(states(evaluate("0", "10", "0")), ["critical", "unavailable", "unavailable", "unavailable"]);
  assert.deepEqual(states(evaluate("100", "0", "1000")), ["normal", "normal", "normal", "normal"]);
});

test("blank, invalid, missing actuals or plan are not silently classified Normal", () => {
  assert.deepEqual(states(evaluate("", "", "")), ["unavailable", "unavailable", "unavailable", "unavailable"]);
  assert.deepEqual(states(evaluate("100oops", "60", "1000")), ["unavailable", "unavailable", "normal", "normal"]);
  assert.deepEqual(states(evaluate("100", "60", "invalid")), ["normal", "normal", "unavailable", "unavailable"]);
  assert.deepEqual(states(calculateFinancialRisk([trHeader], [planHeader])), Array(4).fill("unavailable"));
});

test("exact transaction categories, not dashboard filters or unrelated rows", () => {
  const rows = actual("100", "40");
  rows.push(["3", " ธ.ค. 2026", "201", "หมวดรายจ่าย", "จ่ายเงิน", "30", "รายจ่าย"]);
  rows.push(["4", " ธ.ค. 2026", "999", "", "รวม", "999999", "อื่น"]);
  const r = calculateFinancialRisk(rows, plan("100"));
  assert.equal(r.income, 100);
  assert.equal(r.expense, 70);
  assert.equal(r.rules[1].value, 70);
});

test("Google CSV supports CRLF, quoted commas, escaped quotes and multiline fields", () => {
  const parsed = parseCsv('\ufeff"ลำดับ","ชื่อ","ยอด"\r\n"1","รายการ ""ก""\nบรรทัดที่สอง","1,000.00"\r\n\r\n');
  assert.deepEqual(parsed, [["ลำดับ", "ชื่อ", "ยอด"], ["1", 'รายการ "ก"\nบรรทัดที่สอง', "1,000.00"]]);
  assert.throws(() => parseCsv('a,"unclosed'));
});

test("monetary floating-point noise does not affect equal threshold comparisons", () => {
  const r = evaluate("0.3", "0.30", "0.30");
  assert.equal(r.rules[0].value, 0);
  assert.deepEqual(r.rules.slice(2).map((v) => v.state), ["warning", "normal"]);
});
