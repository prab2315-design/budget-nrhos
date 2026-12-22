import {test} from "node:test";
import assert from "node:assert/strict";
import {calculateCumulativeRisk, getFiscalMonthIndex} from "../src/data/cumulativeRisk.ts";
import {calculateExpenseDetails} from "../src/data/detailedRisk.ts";

const row = (type, raw, month="ตุลาคม 2569", code=type) => ({
  ลำดับ:"1", เดือน:month, รหัสบัญชี:code, รายการบัญชี:code, หมวด:type, ประเภท:type,
  rawActualAmount:raw, ยอดจริง:Number(raw)
});
const plan = (expense, income, order="1", type="รายจ่าย") => ({
  ลำดับ:order, รหัสบัญชี:type, รายการบัญชี:type, หมวด:type,
  rawExpensePlan:expense, rawIncomePlan:income, แผนรายจ่าย:Number(expense), แผนรายรับ:Number(income)
});
const rows = [
  row("รายรับ","100"),row("รายจ่าย","90"),
  row("รายรับ","80","พฤศจิกายน 2569"),row("รายจ่าย","120","พฤศจิกายน 2569"),
  row("รายรับ","999","ธันวาคม 2569"),row("รายจ่าย","999","ธันวาคม 2569"),
  row("รายรับ","10000","กันยายน 2569"),row("รายจ่าย","10000","ตุลาคม 2570")
];
const plans = [plan("1200","1200"),plan("99999","99999","0")];
const now = {year:2026,month:12};
const calculate = (a=rows,p=plans,t=now) => calculateCumulativeRisk(a,p,2570,t);

test("fiscal-year month index starts in October and excludes other years",()=>{
  assert.equal(getFiscalMonthIndex("ต.ค. 2569",2570),1);
  assert.equal(getFiscalMonthIndex("มกราคม 2570",2570),4);
  assert.equal(getFiscalMonthIndex("กันยายน 2570",2570),12);
  assert.equal(getFiscalMonthIndex("กันยายน 2569",2570),0);
  assert.equal(getFiscalMonthIndex("ตุลาคม 2570",2570),0);
  assert.equal(getFiscalMonthIndex("ไม่มีข้อมูล",2570),0);
});
test("prorates numbered annual plan; October–November cumulative, never only November",()=>{
  const r=calculate();
  assert.equal(r.elapsedMonths,2); assert.equal(r.latestComplete,2);
  const [oct,nov,dec]=r.months;
  assert.equal(oct.expense.plan,100); assert.equal(oct.expense.actual,90);
  assert.equal(nov.income.plan,200); assert.equal(nov.income.actual,180);
  assert.equal(nov.expense.plan,200); assert.equal(nov.expense.actual,210);
  assert.equal(nov.expense.variance,10); assert.equal(nov.income.variance,-20);
  assert.equal(nov.expense.status,"critical"); assert.equal(nov.income.status,"warning");
  assert.equal(dec.expense.actual,null); assert.equal(dec.income.status,"unavailable");
});
test("both metrics classify threshold equality and one satang either side",()=>{
  for(const [value,inc,exp] of [["89.99","critical","normal"],["90","warning","warning"],["99.99","warning","warning"],["100","normal","warning"],["100.01","normal","critical"]]){
    const r=calculate([row("รายรับ",value),row("รายจ่าย",value)],plans,{year:2026,month:11}).months[0];
    assert.equal(r.income.status,inc,value);assert.equal(r.expense.status,exp,value);
  }
});
test("gap in one series does not invalidate the other; explicit zero is data",()=>{
  const a=[row("รายรับ","0"),row("รายจ่าย","0"),row("รายรับ","50","ธันวาคม 2569"),row("รายจ่าย","40","พฤศจิกายน 2569"),row("รายจ่าย","60","ธันวาคม 2569")];
  const r=calculate(a,plans,{year:2027,month:1});
  assert.equal(r.latestComplete,1);
  assert.equal(r.months[0].income.actual,0);
  assert.equal(r.months[1].income.actual,null); assert.equal(r.months[2].income.actual,null);
  assert.equal(r.months[2].expense.actual,100);
  assert.equal(r.months[2].expense.status,"normal");
});
test("invalid amounts, no annual plan, zero plan, and negative total handled safely",()=>{
  const a=[row("รายรับ","wrong"),row("รายจ่าย","20")];
  assert.equal(calculate(a,[plan("0","1200")]).months[0].expense.status,"unplanned");
  assert.equal(calculate(a,[plan("","")]).months[0].expense.status,"unavailable");
  assert.equal(calculate(a).months[0].income.status,"unavailable");
  assert.equal(calculate([row("รายจ่าย","-1")]).months[0].expense.status,"unavailable");
});
test("fractional satang benchmark does not round before comparison",()=>{
  const r=calculate([row("รายรับ","0.09"),row("รายจ่าย","0.09")],[plan("1.19","1.19")],{year:2026,month:11}).months[0];
  // 0.09 / (1.19/12) = 90.756...%, NOT 90% (rounded plan 0.10).
  assert.ok(r.expense.ratio > 90 && r.expense.ratio < 91);
  assert.equal(r.expense.status,"warning");
});
test("new cumulative detail uses exact denominator without changing existing annual analysis",()=>{
  const a=[row("รายจ่าย","90"),row("รายจ่าย","120","พฤศจิกายน 2569")];
  const p=[plan("1200","")];
  assert.equal(calculateExpenseDetails(a,p)[0].plan,1200);
  const r=calculateExpenseDetails(a,p,2)[0];
  assert.equal(r.plan,200);
  assert.equal(r.actual,210);
  assert.equal(r.accounts[0].status,"critical");
  assert.equal(r.status,"critical");
  assert.equal(calculateExpenseDetails([row("รายจ่าย","90")],p,1)[0].status,"warning");
  assert.throws(()=>calculateExpenseDetails(a,p,0),RangeError);
});
test("full previous fiscal year equals full annual plan; future year has no elapsed periods",()=>{
  const r=calculate(rows,plans,{year:2027,month:10});
  assert.equal(r.elapsedMonths,12);
  assert.equal(r.months[11].expense.plan,1200);
  assert.equal(r.months[11].expense.actual,null);
  assert.equal(calculateCumulativeRisk(rows,plans,2571,now).elapsedMonths,0);
});
