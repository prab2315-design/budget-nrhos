import type { GroupRow, TRPlanRow } from "./sheets.ts";
import { getThaiMonth, parseThaiMonthYear } from "../lib/format.ts";
import { normalizeRiskKey } from "./detailedRisk.ts";

export type CumulativeStatus = "normal" | "warning" | "critical" | "unplanned" | "unavailable";
export type CumulativeMetric = {
  annualPlan: number | null; plan: number | null; actual: number | null;
  ratio: number | null; variance: number | null; status: CumulativeStatus;
};
export type CumulativeMonth = {
  index: number; month: number; year: number; label: string; elapsed: boolean;
  income: CumulativeMetric; expense: CumulativeMetric;
};
type Sum = { cents: number; count: number; invalid: boolean };
const empty = (): Sum => ({ cents: 0, count: 0, invalid: false });
function add(sum: Sum, raw: string | undefined) {
  if (raw === undefined) { sum.invalid = true; return; }
  const val = raw.replace(/,/g, "").trim();
  if (!val) return;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(val)) { sum.invalid = true; return; }
  const cents = Math.round(Number(val) * 100);
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(sum.cents + cents)) { sum.invalid = true; return; }
  sum.cents += cents;
  sum.count++;
}
const valid = (sum: Sum) => !sum.invalid && sum.count > 0 && sum.cents >= 0;
const merge = (a: Sum, b: Sum) => {
  a.cents += b.cents; a.count += b.count;
  a.invalid ||= b.invalid || !Number.isSafeInteger(a.cents);
};
function metric(annual: Sum, actualSum: Sum, months: number, complete: boolean, type: "income" | "expense"): CumulativeMetric {
  const annualPlan = valid(annual) ? annual.cents / 100 : null;
  const plan = annualPlan === null ? null : annualPlan * months / 12;
  const actual = complete && valid(actualSum) ? actualSum.cents / 100 : null;
  const ratio = actual !== null && plan !== null && plan > 0 ? actual / plan * 100 : null;
  let status: CumulativeStatus = "unavailable";
  if (actual !== null && plan === 0 && type === "expense" && actual > 0) status = "unplanned";
  else if (ratio !== null) {
    const a = BigInt(actualSum.cents) * 12n;
    const p = BigInt(annual.cents) * BigInt(months);
    status = type === "expense"
      ? a > p ? "critical" : a * 100n >= p * 90n ? "warning" : "normal"
      : a >= p ? "normal" : a * 100n >= p * 90n ? "warning" : "critical";
  }
  return { annualPlan, plan, actual, ratio,
    variance: plan === null || actual === null ? null : Math.round((actual - plan) * 100) / 100, status };
}

export function getFiscalMonthIndex(label: string, fiscalYear: number): number {
  const { month, year } = parseThaiMonthYear(label);
  if (!month || !Number.isInteger(year)) return 0;
  const index = (year - (fiscalYear - 544)) * 12 + month - 9;
  return index >= 1 && index <= 12 ? index : 0;
}

/**
 * Estimated cumulative benchmark = annual allocation × fiscal month index / 12.
 * Do not compare an incomplete calendar month or silently replace missing actuals with zero.
 * The revenue and expense series are independently validated.
 */
export function calculateCumulativeRisk(actualRows: readonly TRPlanRow[], planRows: readonly GroupRow[],
  fiscalYear: number, today: { year: number; month: number }) {
  const elapsedMonths = Math.max(0, Math.min(12, (today.year - (fiscalYear - 544)) * 12 + today.month - 10));
  const annualIncome = empty(), annualExpense = empty();
  for (const row of planRows) {
    if (!(Number(row.ลำดับ.replace(/,/g, "").trim()) > 0)) continue;
    add(annualIncome, row.rawIncomePlan);
    add(annualExpense, row.rawExpensePlan);
  }
  const buckets = Array.from({ length: 12 }, () => ({ income: empty(), expense: empty() }));
  for (const row of actualRows) {
    const index = getFiscalMonthIndex(row.เดือน, fiscalYear);
    if (!index) continue;
    const type = normalizeRiskKey(row.ประเภท);
    if (type === "รายรับ") add(buckets[index - 1].income, row.rawActualAmount);
    if (type === "รายจ่าย") add(buckets[index - 1].expense, row.rawActualAmount);
  }
  const income = empty(), expense = empty();
  let incomeComplete = true, expenseComplete = true, latestComplete = 0;
  const months: CumulativeMonth[] = buckets.map((bucket, i) => {
    const index = i + 1;
    const month = (9 + i) % 12 + 1;
    const year = fiscalYear - 544 + Math.floor((9 + i) / 12);
    const elapsed = index <= elapsedMonths;
    incomeComplete &&= elapsed && valid(bucket.income);
    expenseComplete &&= elapsed && valid(bucket.expense);
    merge(income, bucket.income); merge(expense, bucket.expense);
    if (incomeComplete && expenseComplete) latestComplete = index;
    return { index, month, year, label: getThaiMonth(month) + " " + (year + 543),
      elapsed, income: metric(annualIncome, income, index, incomeComplete, "income"),
      expense: metric(annualExpense, expense, index, expenseComplete, "expense") };
  });
  return { months, elapsedMonths, latestComplete };
}
