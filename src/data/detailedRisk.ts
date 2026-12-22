import type { GroupRow, TRPlanRow } from "./sheets.ts";
import { parseThaiMonthYear } from "../lib/format.ts";
import { RISK_THRESHOLDS } from "./financialRisk.ts";

export type DetailStatus = "normal" | "warning" | "critical" | "unplanned" | "unavailable";
export type RiskAmount = {
  plan: number | null;
  actual: number | null;
  ratio: number | null;
  difference: number | null;
  status: DetailStatus;
};
export type AccountRisk = RiskAmount & { key: string; category: string; code: string; name: string; matchedPlan: boolean };
export type CategoryRisk = RiskAmount & { category: string; accounts: AccountRisk[] };
export const normalizeRiskKey = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();
const categoryOf = (r: GroupRow | TRPlanRow) => normalizeRiskKey(r.หมวด) || "ไม่ระบุหมวด";
const keyOf = (r: GroupRow | TRPlanRow) => JSON.stringify([categoryOf(r), normalizeRiskKey(r.รหัสบัญชี), normalizeRiskKey(r.รายการบัญชี)]);

type Amount = { cents: number; count: number; invalid: boolean };
const amount = (): Amount => ({ cents: 0, count: 0, invalid: false });
function add(a: Amount, raw: string | undefined) {
  if (raw === undefined) { a.invalid = true; return; }
  const s = raw.replace(/,/g, "").trim();
  if (!s) return;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) { a.invalid = true; return; }
  const cents = Math.round(Number(s) * 100);
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(a.cents + cents)) { a.invalid = true; return; }
  a.cents += cents;
  a.count++;
}
function merge(a: Amount, b: Amount) {
  a.cents += b.cents;
  a.count += b.count;
  a.invalid ||= b.invalid || !Number.isSafeInteger(a.cents);
}
function evaluate(planSum: Amount, actualSum: Amount, matchedPlan: boolean, comparisonMonths: number): RiskAmount {
  // Blank or absent actuals are unknown, not zero. A matched blank plan has no allocated amount.
  const plan = planSum.invalid || !matchedPlan ? null : comparisonMonths === 12 ? planSum.cents / 100 : planSum.cents / 100 * comparisonMonths / 12;
  const planScaled = planSum.invalid ? 0n : BigInt(planSum.cents) * BigInt(comparisonMonths);
  const actualScaled = actualSum.invalid ? 0n : BigInt(actualSum.cents) * 12n;
  const actual = actualSum.invalid || !actualSum.count ? null : actualSum.cents / 100;
  const ratio = plan !== null && plan > 0 && actual !== null && actual >= 0 ? actual / plan * 100 : null;
  let status: DetailStatus = "unavailable";
  if (actual !== null && actual >= 0 && !planSum.invalid) {
    if (actual > 0 && (plan === null || plan === 0)) status = "unplanned";
    else if (ratio !== null) {
      status = actualScaled > planScaled ? "critical"
        : actualScaled * 100n >= planScaled * BigInt(RISK_THRESHOLDS.planWarning) ? "warning" : "normal";
    }
  }
  return { plan, actual, ratio, difference: plan !== null && actual !== null ? Math.round((plan - actual) * 100) / 100 : null, status };
}

type Entry = { key: string; category: string; code: string; name: string; plan: Amount; actual: Amount; matched: boolean };
export function calculateExpenseDetails(actualRows: readonly TRPlanRow[], planRows: readonly GroupRow[], comparisonMonths = 12): CategoryRisk[] {
  if (!Number.isInteger(comparisonMonths) || comparisonMonths < 1 || comparisonMonths > 12) throw new RangeError("Invalid comparison months");
  const entries = new Map<string, Entry>();
  const get = (r: GroupRow | TRPlanRow) => {
    const key = keyOf(r);
    let e = entries.get(key);
    if (!e) {
      e = { key, category: categoryOf(r), code: normalizeRiskKey(r.รหัสบัญชี), name: normalizeRiskKey(r.รายการบัญชี), plan: amount(), actual: amount(), matched: false };
      entries.set(key, e);
    }
    return e;
  };
  for (const r of actualRows) {
    if (normalizeRiskKey(r.ประเภท) !== "รายจ่าย") continue;
    add(get(r).actual, r.rawActualAmount);
  }
  for (const r of planRows) {
    if (!(Number(r.ลำดับ.replace(/,/g, "").trim()) > 0)) continue; // exclude rollups, same basis as annual risk
    const key = keyOf(r);
    // Include accounts with an observed expense, or any nonblank expense allocation.
    if (!entries.has(key) && !r.rawExpensePlan?.trim()) continue;
    // Explicit zero in the expense column of income-only rows should not create a phantom expense account.
    if (!entries.has(key) && r.แผนรายจ่าย === 0 && r.แผนรายรับ !== 0 && /^0(?:\.0+)?$/.test(r.rawExpensePlan?.trim() ?? "")) continue;
    const e = get(r);
    e.matched = true;
    add(e.plan, r.rawExpensePlan);
  }
  const groups = new Map<string, { plan: Amount; actual: Amount; matched: boolean; accounts: AccountRisk[] }>();
  for (const e of entries.values()) {
    let g = groups.get(e.category);
    if (!g) { g = { plan: amount(), actual: amount(), matched: false, accounts: [] }; groups.set(e.category, g); }
    merge(g.plan, e.plan);
    merge(g.actual, e.actual);
    g.matched ||= e.matched;
    g.accounts.push({ key: e.key, category: e.category, code: e.code, name: e.name, matchedPlan: e.matched, ...evaluate(e.plan, e.actual, e.matched, comparisonMonths) });
  }
  return [...groups].map(([category, g]) => ({
    category, accounts: g.accounts, ...evaluate(g.plan, g.actual, g.matched, comparisonMonths),
  }));
}

export type ForecastMonth = { month: number; year: number; income: number | null; expense: number | null };
export type AnnualForecast = { months: ForecastMonth[]; elapsedMonths: number; income: number | null; expense: number | null; incomePlan: number | null; expensePlan: number | null; reason: string | null };
export function calculateAnnualForecast(actualRows: readonly TRPlanRow[], planRows: readonly GroupRow[], fiscalYear: number, today: { year: number; month: number }): AnnualForecast {
  const start = fiscalYear - 544;
  const months: ForecastMonth[] = [];
  const planIncome = amount(), planExpense = amount();
  for (const r of planRows) {
    if (!(Number(r.ลำดับ.replace(/,/g, "").trim()) > 0)) continue;
    add(planIncome, r.rawIncomePlan);
    add(planExpense, r.rawExpensePlan);
  }
  const total = (a: Amount) => a.invalid || !a.count ? null : a.cents / 100;
  const plans = { incomePlan: total(planIncome), expensePlan: total(planExpense) };
  const elapsedMonths = Math.max(0, Math.min(12, (today.year - start) * 12 + today.month - 10));
  for (let i = 0; i < elapsedMonths; i++) {
    const month = (9 + i) % 12 + 1, year = start + Math.floor((9 + i) / 12);
    const income = amount(), expense = amount();
    for (const r of actualRows) {
      const p = parseThaiMonthYear(r.เดือน);
      if (p.month !== month || p.year !== year) continue;
      if (normalizeRiskKey(r.ประเภท) === "รายรับ") add(income, r.rawActualAmount);
      else if (normalizeRiskKey(r.ประเภท) === "รายจ่าย") add(expense, r.rawActualAmount);
    }
    months.push({ month, year, income: total(income), expense: total(expense) });
  }
  const reason = elapsedMonths < 2 ? "ต้องมีข้อมูลอย่างน้อย 2 เดือนที่ผ่านพ้นเดือนปฏิทิน"
    : months.some(m => m.income === null || m.expense === null) ? "ข้อมูลรายรับหรือรายจ่ายของเดือนที่ผ่านมาไม่ครบหรือไม่ถูกต้อง"
    : months.some(m => m.income! < 0 || m.expense! < 0) ? "พบยอดรวมรายเดือนติดลบ ต้องตรวจสอบก่อนประมาณการ" : null;
  const project = (key: "income" | "expense") => reason ? null : Math.round(months.reduce((sum, m) => sum + m[key]!, 0) / elapsedMonths * 12 * 100) / 100;
  return { months, elapsedMonths, ...plans, income: project("income"), expense: project("expense"), reason };
}
