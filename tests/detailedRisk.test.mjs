import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateExpenseDetails, calculateAnnualForecast } from "../src/data/detailedRisk.ts";

const actual = (code, name, category, raw, month = "ตุลาคม 2569", type = "รายจ่าย") => ({
  ลำดับ: "1", เดือน: month, รหัสบัญชี: code, รายการบัญชี: name, หมวด: category, ประเภท: type, rawActualAmount: raw, ยอดจริง: Number(raw),
});
const plan = (code, name, category, raw, order = "1", income = "") => ({
  ลำดับ: order, รหัสบัญชี: code, รายการบัญชี: name, หมวด: category,
  rawExpensePlan: raw, rawIncomePlan: income, แผนรายจ่าย: Number(raw), แผนรายรับ: Number(income),
});
const risk = (actualAmount, planAmount) => calculateExpenseDetails([actual("A","ยา","ค่ายา",actualAmount)], [plan("A","ยา","ค่ายา",planAmount)])[0];

test("expense thresholds use unrounded satang, 90 and 100 inclusive warning", () => {
  assert.equal(risk("89.99","100").status, "normal");
  assert.equal(risk("90","100").status, "warning");
  assert.equal(risk("100","100").status, "warning");
  assert.equal(risk("100.01","100").status, "critical");
});
test("plan and actuals aggregate by exact composite keys, with whitespace normalization and duplicate allocations", () => {
  const result = calculateExpenseDetails([
    actual("A","ยา  ใช้ไป","ค่ายา","100"),
    actual("A","ยา ใช้ไป","ค่ายา","50"),
    actual("A","ยา ใช้ไป","ค่าบริจาค","25"),
    actual("A","ยา ใช้ไป","ค่ายา","999","ตุลาคม 2569","รายรับ"),
  ], [
    plan("A","ยา ใช้ไป","ค่ายา","100"),
    plan("A","ยา ใช้ไป","ค่ายา","100"),
    plan("A","ยา ใช้ไป","ค่าบริจาค","50"),
    plan("A","ยา ใช้ไป","ค่ายา","9999","0"),
  ]);
  const drug = result.find(r=>r.category==="ค่ายา");
  assert.equal(drug.plan,200); assert.equal(drug.actual,150); assert.equal(drug.ratio,75); assert.equal(drug.accounts.length,1);
  assert.equal(result.find(r=>r.category==="ค่าบริจาค").ratio,50);
});
test("missing and invalid actuals are distinct from zero, invalid plans unavailable",()=>{
  for(const raw of ["",undefined,"12oops"]) assert.equal(risk(raw,"100").status,"unavailable");
  assert.equal(risk("0","100").status,"normal");
  assert.equal(risk("15","bad").status,"unavailable");
  assert.equal(risk("-1","100").status,"unavailable");
});
test("zero/absent plan with positive actual is flagged; plan-only account remains unavailable",()=>{
  assert.equal(risk("10","0").status,"unplanned");
  assert.equal(risk("10","").accounts[0].matchedPlan,true);
  const result=calculateExpenseDetails([actual("X","รายการ","หมวด","10")],[plan("Y","รายการอื่น","หมวด","100")])[0];
  assert.equal(result.accounts.find(a=>a.code==="X").status,"unplanned");
  assert.equal(result.accounts.find(a=>a.code==="X").plan,null);
  assert.equal(result.accounts.find(a=>a.code==="Y").status,"unavailable");
  assert.equal(result.plan,100);
});
test("time filtered amounts recompute without slicing the annual allocation",()=>{
  const p=[plan("A","ยา","ค่ายา","1000")];
  const oct=actual("A","ยา","ค่ายา","100");
  const nov=actual("A","ยา","ค่ายา","250","พฤศจิกายน 2569");
  assert.equal(calculateExpenseDetails([oct],p)[0].ratio,10);
  assert.equal(calculateExpenseDetails([nov],p)[0].ratio,25);
  assert.equal(calculateExpenseDetails([oct,nov],p)[0].ratio,35);
});
const periodData = [
  actual("EXP","ค่าใช้จ่าย","หมวด","40"),actual("INC","รายได้","หมวด","100","ตุลาคม 2569","รายรับ"),
  actual("EXP","ค่าใช้จ่าย","หมวด","60","พฤศจิกายน 2569"),actual("INC","รายได้","หมวด","80","พฤศจิกายน 2569","รายรับ"),
  actual("EXP","ค่าใช้จ่าย","หมวด","999","ธันวาคม 2569"),actual("INC","รายได้","หมวด","999","ธันวาคม 2569","รายรับ"),
];
const plans = [plan("EXP","ค่าใช้จ่าย","หมวด","500"),plan("INC","รายได้","หมวด","","2","1000"),plan("rollup","รวม","หมวด","99999","0","99999")];
test("forecast excludes current month and annualizes all elapsed complete months",()=>{
  const f=calculateAnnualForecast(periodData,plans,2570,{year:2026,month:12});
  assert.equal(f.reason,null); assert.equal(f.elapsedMonths,2); assert.equal(f.expense,600); assert.equal(f.income,1080); assert.equal(f.expensePlan,500); assert.equal(f.incomePlan,1000);
});
test("forecast needs two months and no gaps; prior year incomplete is not silently extrapolated",()=>{
  assert.ok(calculateAnnualForecast(periodData,plans,2570,{year:2026,month:11}).reason);
  assert.ok(calculateAnnualForecast(periodData.filter(r=>r.เดือน!=="พฤศจิกายน 2569"),plans,2570,{year:2026,month:12}).reason);
  assert.ok(calculateAnnualForecast(periodData,plans,2570,{year:2027,month:10}).reason);
  assert.equal(calculateAnnualForecast(periodData,plans,2571,{year:2026,month:12}).income,null);
});
test("complete fiscal year returns actual annual totals, not a missing-month extrapolation",()=>{
  const rows=[];
  for(let i=0;i<12;i++){
    const month=(9+i)%12+1, year=2569+Math.floor((9+i)/12);
    rows.push(actual("EXP","ค่าใช้จ่าย","หมวด","10",month+" "+year),actual("INC","รายได้","หมวด","20",month+" "+year,"รายรับ"));
  }
  const f=calculateAnnualForecast(rows,plans,2570,{year:2027,month:10});
  assert.equal(f.reason,null); assert.equal(f.elapsedMonths,12); assert.equal(f.income,240); assert.equal(f.expense,120);
});
