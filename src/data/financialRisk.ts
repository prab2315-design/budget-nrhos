/** Browser-side equivalents of the four FY 2570 AlertSummary/Grafana rules.
 * Uses the full selected year's sheets, NOT dashboard filters.
 * Missing/invalid input is deliberately not classified as Normal.
 */
export const RISK_THRESHOLDS = {
  expenseIncome: 85,
  planWarning: 90,
  planCritical: 100,
} as const;

export type RiskState = "normal" | "warning" | "critical" | "unavailable" | "outOfBand";
export type RiskRule = {
  id: "balance" | "expense_ratio" | "expense_plan_warning" | "expense_plan_critical";
  value: number | null;
  state: RiskState;
};
export interface FinancialRisk {
  income: number | null;
  expense: number | null;
  expensePlanTotal: number | null;
  rules: RiskRule[];
}

/** Like the sheet formula's comma removal, while rejecting malformed/non-finite inputs. */
function parseAmount(raw: string | undefined): number | null {
  if (raw == null) return null;
  const value = raw.replace(/,/g, "").trim();
  if (value === "") return null;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
}

function sumMoney(rows: (string | undefined)[][], col: number): number | null {
  let sum = 0;
  let foundNumeric = false;
  for (const row of rows) {
    const raw = row[col];
    if (raw == null) return null; // malformed CSV row
    if (raw.trim() === "") continue; // blanks in the sheet represent no amount
    const n = parseAmount(raw);
    if (n === null) return null;
    foundNumeric = true;
    sum += n;
  }
  // Currency is reported to the satang. Normalize floating-point arithmetic
  // residue before evaluating equality at threshold boundaries.
  const cents = Math.round(sum * 100);
  return foundNumeric && Number.isSafeInteger(cents) ? cents / 100 : null;
}

function percent(part: number | null, whole: number | null): number | null {
  if (part === null || whole === null || whole <= 0) return null;
  const ratio = (part / whole) * 100;
  return Number.isFinite(ratio) ? ratio : null;
}

export interface PeriodRisk {
  income: number | null;
  expense: number | null;
  rules: RiskRule[];
}

function evaluateBalanceAndRatio(income: number | null, expense: number | null): PeriodRisk {
  const balance = income === null || expense === null ? null
    : Math.round((income - expense) * 100) / 100;
  const expenseRatio = percent(expense, income);
  const expCents = expense === null ? 0 : Math.round(expense * 100);
  const incCents = income === null ? 0 : Math.round(income * 100);
  const exceeds85 = BigInt(expCents) * 100n > BigInt(incCents) * BigInt(RISK_THRESHOLDS.expenseIncome);
  return { income, expense, rules: [
      { id: "balance", value: balance, state: balance === null ? "unavailable" : balance < 0 ? "critical" : "normal" },
      { id: "expense_ratio", value: expenseRatio, state: expenseRatio === null ? "unavailable" : exceeds85 ? "warning" : "normal" },
  ] };
}

/** Actuals for the selected period across all hospital accounts. */
export function calculatePeriodRisk(rows: readonly { ประเภท: string; rawActualAmount?: string }[]): PeriodRisk {
  const sum = (type: string) => sumMoney(rows.filter(r => r.ประเภท === type).map(r => [r.rawActualAmount]), 0);
  return evaluateBalanceAndRatio(sum("รายรับ"), sum("รายจ่าย"));
}

export function calculateFinancialRisk(trplanCsv: string[][], groupCsv: string[][]): FinancialRisk {
  // AlertSummary uses FILTER(TRplan!F2:F, TRplan!G2:G="รายรับ"/"รายจ่าย").
  const trplan = trplanCsv.slice(1);
  const income = sumMoney(trplan.filter((r) => r[6] === "รายรับ"), 5);
  const expense = sumMoney(trplan.filter((r) => r[6] === "รายจ่าย"), 5);

  // AlertSummary: SUMIF(group!A2:A, ">0", group!F2:F) (first-round
  // annual plan including carry-forward commitments; not the adjusted plan).
  const numberedPlanRows = groupCsv.slice(1).filter((r) => (parseAmount(r[0]) ?? 0) > 0);
  const expensePlanTotal = sumMoney(numberedPlanRows, 5);

  const planRatio = percent(expense, expensePlanTotal);

  // Compare the unrounded percentages (display rounding is separate).
  // Cross-multiply integer satang values so an exact 85%, 90%, or 100%
  // boundary is not shifted by floating-point division.
  const expCents = expense === null ? 0 : Math.round(expense * 100);
  const planCents = expensePlanTotal === null ? 0 : Math.round(expensePlanTotal * 100);
  const reaches90 = BigInt(expCents) * 100n >= BigInt(planCents) * BigInt(RISK_THRESHOLDS.planWarning);
  const exceeds100 = expCents > planCents;

  return {
    income, expense, expensePlanTotal,
    rules: [
      ...evaluateBalanceAndRatio(income, expense).rules,
      { id: "expense_plan_warning", value: planRatio, state: planRatio === null ? "unavailable" : exceeds100 ? "outOfBand" : reaches90 ? "warning" : "normal" },
      { id: "expense_plan_critical", value: planRatio, state: planRatio === null ? "unavailable" : exceeds100 ? "critical" : "normal" },
    ],
  };
}
