import {test} from "node:test";
import assert from "node:assert/strict";
import {buildAnomalyData} from "../src/data/financialAnomaly.ts";
const now={year:2026,month:12};
const row=(type,raw,month="ตุลาคม 2569",code="001",category="หมวด A",name="รายการ "+code)=>({
  ลำดับ:"1",เดือน:month,รหัสบัญชี:code,หมวด:category,รายการบัญชี:name,ประเภท:type,rawActualAmount:raw,ยอดจริง:Number(raw)
});
const nov="พฤศจิกายน 2569";
const calc=(rows,t=now)=>buildAnomalyData(rows,2570,t);
test("month-on-month risk in adverse directions, not cumulative",()=>{
 const d=calc([row("รายรับ","100"),row("รายรับ","75",nov),row("รายจ่าย","100"),row("รายจ่าย","125",nov),row("รายจ่าย","999","ธันวาคม 2569")]);
 assert.equal(d.elapsedMonths,2);assert.equal(d.latestComparable,2);
 const r=d.comparisons(2);
 assert.equal(r.income.percent,-25);assert.equal(r.expense.percent,25);
 assert.equal(r.income.state,"risk");assert.equal(r.expense.state,"risk");
 assert.equal(r.expense.current,125);assert.equal(r.expense.difference,25);
 assert.equal(d.comparisons(3),null);assert.equal(d.comparisons(1),null);
});
test("exact boundary stays normal; one satang over flags; threshold adjustable",()=>{
 for(const [income,expense,state] of [["80","120","normal"],["79.99","120.01","risk"]]){
  const d=calc([row("รายรับ","100"),row("รายรับ",income,nov),row("รายจ่าย","100"),row("รายจ่าย",expense,nov)]);
  assert.equal(d.comparisons(2).income.state,state);assert.equal(d.comparisons(2).expense.state,state);
  assert.equal(d.comparisons(2,30).expense.state,"normal");
 }
});
test("large favorable changes remain visible as informational, not risk",()=>{
 const r=calc([row("รายรับ","100"),row("รายรับ","150",nov),row("รายจ่าย","100"),row("รายจ่าย","70",nov)]).comparisons(2);
 assert.equal(r.income.state,"change");assert.equal(r.expense.state,"change");
});
test("explicit zero baseline: new amounts no invented percentage, zero-zero normal",()=>{
 const r=calc([row("รายจ่าย","0"),row("รายจ่าย","42",nov),row("รายรับ","0"),row("รายรับ","0",nov)]).comparisons(2);
 assert.equal(r.expense.reason,"zero-base");assert.equal(r.expense.state,"risk");assert.equal(r.expense.percent,null);
 assert.equal(r.income.state,"normal");assert.equal(r.income.percent,0);
});
test("blank, missing, invalid, negative not treated as zero or normal",()=>{
 for(const [raw,reason] of [["","missing"],[undefined,"invalid"],["bad","invalid"],["-5","negative"]]){
  const r=calc([row("รายจ่าย",raw),row("รายจ่าย","12",nov)]).comparisons(2);
  assert.equal(r.expense.state,"unavailable");assert.equal(r.expense.reason,reason);assert.equal(r.expense.percent,null);
 }
 const r=calc([row("รายจ่าย","12",nov)]).comparisons(2);
 assert.equal(r.expense.previous,null);assert.equal(r.expense.state,"unavailable");
});
test("category and account identities include type and category; repeated entries aggregate",()=>{
 const r=calc([row("รายจ่าย","10"),row("รายจ่าย","10"),row("รายจ่าย","30",nov),row("รายจ่าย","40",nov,"002"),row("รายรับ","40"),row("รายรับ","30",nov),row("รายจ่าย","7",nov,"001","หมวด B")]).comparisons(2);
 assert.equal(r.expense.previous,20);assert.equal(r.expense.current,77);
 assert.equal(r.categories.length,3);assert.equal(r.accounts.length,4);
 const a=r.accounts.find(x=>x.type==="expense"&&x.category==="หมวด A"&&x.code==="001");
 assert.equal(a.previous,20);assert.equal(a.current,30);assert.equal(a.percent,50);
 assert.equal(r.accounts.find(x=>x.code==="002").state,"unavailable");
});
test("no cross-year records or non-consecutive comparisons",()=>{
 const d=calc([row("รายจ่าย","999","กันยายน 2569"),row("รายจ่าย","100"),row("รายจ่าย","150",nov),row("รายจ่าย","500","มกราคม 2570"),row("รายจ่าย","999","ตุลาคม 2570")],{year:2027,month:2});
 assert.equal(d.elapsedMonths,4);assert.equal(d.latestComparable,2);
 assert.equal(d.comparisons(2).expense.previous,100);
 assert.equal(d.comparisons(4).expense.state,"unavailable");
});
test("no elapsed or first month, malformed threshold",()=>{
 assert.equal(calc([],{year:2026,month:10}).elapsedMonths,0);
 assert.equal(calc([],{year:2026,month:11}).comparisons(1),null);
 assert.throws(()=>calc([]).comparisons(2,0),RangeError);
});
test("correct calendar month labels and actual decrease to zero",()=>{
 const d=calc([row("รายรับ","100"),row("รายรับ","0",nov)],{year:2027,month:10});
 assert.equal(d.months[0].label,"ตุลาคม 2569");assert.equal(d.months[11].label,"กันยายน 2570");
 assert.equal(d.comparisons(2).income.percent,-100);assert.equal(d.comparisons(2).income.state,"risk");
});
