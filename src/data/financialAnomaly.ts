import type { TRPlanRow } from "./sheets.ts";
import { getThaiMonth } from "../lib/format.ts";
import { normalizeRiskKey } from "./detailedRisk.ts";
import { getFiscalMonthIndex } from "./cumulativeRisk.ts";

export const DEFAULT_ANOMALY_THRESHOLD = 20;
export type Flow = "income" | "expense";
export type AnomalyState = "risk" | "change" | "normal" | "unavailable";
export type AnomalyMetric = {
  previous: number | null; current: number | null; difference: number | null;
  percent: number | null; state: AnomalyState;
  reason: "missing" | "invalid" | "negative" | "zero-base" | "increase" | "decrease" | "within";
};
export type AnomalyRow = AnomalyMetric & {
  key: string; type: Flow; category: string; code: string; name: string;
};
type Sum = { cents: bigint; count: number; invalid: boolean };
const empty = (): Sum => ({ cents: 0n, count: 0, invalid: false });
const limit = BigInt(Number.MAX_SAFE_INTEGER);
type Identity = Pick<AnomalyRow, "key" | "type" | "category" | "code" | "name">;
type Series = Identity & { monthly: Sum[] };
function add(sum: Sum, raw: string | undefined) {
  if (raw === undefined) { sum.invalid = true; return; }
  const s = raw.replace(/,/g, "").trim();
  if (!s) return;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) { sum.invalid = true; return; }
  const cents = Math.round(Number(s) * 100);
  if (!Number.isSafeInteger(cents)) { sum.invalid = true; return; }
  sum.cents += BigInt(cents);
  sum.count++;
}
const invalid = (s: Sum) => s.invalid || s.cents > limit || s.cents < -limit;
const value = (s: Sum) => invalid(s) || !s.count ? null : Number(s.cents) / 100;
function compare(previous: Sum, current: Sum, type: Flow, threshold: number): AnomalyMetric {
  const p = value(previous), c = value(current);
  const base = {previous:p,current:c,difference:null,percent:null};
  if (invalid(previous) || invalid(current)) return {...base,state:"unavailable",reason:"invalid"};
  if (p === null || c === null) return {...base,state:"unavailable",reason:"missing"};
  if (p < 0 || c < 0) return {...base,state:"unavailable",reason:"negative"};
  const delta = current.cents - previous.cents;
  const difference = Number(delta) / 100;
  if (p === 0) return {
    ...base, difference, percent: c === 0 ? 0 : null,
    state: c === 0 ? "normal" : type === "expense" ? "risk" : "change",
    reason: c === 0 ? "within" : "zero-base",
  };
  const percent = Number(delta) / Number(previous.cents) * 100;
  const exceeded = (delta < 0n ? -delta : delta) * 100n > previous.cents * BigInt(threshold);
  const adverse = type === "income" ? delta < 0n : delta > 0n;
  return {...base,difference,percent,state:exceeded ? adverse ? "risk" : "change" : "normal",
    reason: !exceeded ? "within" : delta < 0n ? "decrease" : "increase"};
}
export function buildAnomalyData(rows: readonly TRPlanRow[], fiscalYear: number, today: {year:number;month:number}) {
  const elapsedMonths = Math.max(0, Math.min(12, (today.year - (fiscalYear - 544)) * 12 + today.month - 10));
  const makeSeries = (id: Identity): Series => ({...id,monthly:Array.from({length:12},empty)});
  const totals = {income:makeSeries({key:"income",type:"income",category:"",code:"",name:"รายรับรวม"}),
    expense:makeSeries({key:"expense",type:"expense",category:"",code:"",name:"รายจ่ายรวม"})};
  const categories = new Map<string,Series>(), accounts = new Map<string,Series>();
  function get(map: Map<string,Series>, id: Identity) {
    let item = map.get(id.key);
    if (!item) { item = makeSeries(id); map.set(id.key,item); }
    return item;
  }
  for (const row of rows) {
    const index = getFiscalMonthIndex(row.เดือน, fiscalYear);
    if (!index || index > elapsedMonths) continue;
    const label = normalizeRiskKey(row.ประเภท);
    const type: Flow | null = label === "รายรับ" ? "income" : label === "รายจ่าย" ? "expense" : null;
    if (!type) continue;
    const category = normalizeRiskKey(row.หมวด) || "ไม่ระบุหมวด";
    const code = normalizeRiskKey(row.รหัสบัญชี), name = normalizeRiskKey(row.รายการบัญชี);
    add(totals[type].monthly[index-1], row.rawActualAmount);
    add(get(categories,{key:JSON.stringify([type,category]),type,category,code:"",name:category}).monthly[index-1],row.rawActualAmount);
    add(get(accounts,{key:JSON.stringify([type,category,code,name]),type,category,code,name:name || "ไม่ระบุชื่อบัญชี"}).monthly[index-1],row.rawActualAmount);
  }
  const months = Array.from({length:elapsedMonths}, (_,i) => {
    const month = (9+i)%12+1, year=fiscalYear-544+Math.floor((9+i)/12);
    return {index:i+1,label:getThaiMonth(month)+" "+(year+543)};
  });
  let latestComparable = 0;
  for (let i=1;i<elapsedMonths;i++) {
    if (Object.values(totals).some(s => [s.monthly[i-1],s.monthly[i]].every(a => value(a) !== null && a.cents >= 0n))) latestComparable = i+1;
  }
  function comparisons(index:number, threshold=DEFAULT_ANOMALY_THRESHOLD) {
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100) throw new RangeError("Invalid threshold");
    if (!Number.isInteger(index) || index < 2 || index > elapsedMonths) return null;
    const evaluate = (s:Series): AnomalyRow => {
      const {monthly,...identity}=s;
      return {...identity,...compare(monthly[index-2],monthly[index-1],s.type,threshold)};
    };
    const relevant = (s:Series) => [s.monthly[index-2],s.monthly[index-1]].some(a => a.count || a.invalid);
    return {income:evaluate(totals.income),expense:evaluate(totals.expense),
      categories:[...categories.values()].filter(relevant).map(evaluate),accounts:[...accounts.values()].filter(relevant).map(evaluate)};
  }
  return {elapsedMonths,months,latestComparable,comparisons};
}
