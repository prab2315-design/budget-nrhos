import {test} from "node:test";
import assert from "node:assert/strict";
import {buildFinancialHeatmap} from "../src/data/financialHeatmap.ts";
import {calculateCumulativeRisk} from "../src/data/cumulativeRisk.ts";
const oct="ตุลาคม 2569",nov="พฤศจิกายน 2569",dec="ธันวาคม 2569",today={year:2026,month:12};
const a=(type,raw,month=oct,code="A",category="หมวด A",name=code)=>({ลำดับ:"1",เดือน:month,รหัสบัญชี:code,หมวด:category,รายการบัญชี:name,ยอดจริง:Number(raw),rawActualAmount:raw,ประเภท:type});
const p=(inc,exp,code="A",category="หมวด A",order="1",name=code)=>({ลำดับ:order,รหัสบัญชี:code,หมวด:category,รายการบัญชี:name,แผนรายรับ:Number(inc),แผนรายจ่าย:Number(exp),rawIncomePlan:inc,rawExpensePlan:exp});
const heat=(a,p,t=today,limit=20)=>buildFinancialHeatmap(a,p,2570,t,limit);
test("12 fiscal months, future and first month anomaly are not evaluated",()=>{
 const r=heat([a("รายจ่าย","100"),a("รายจ่าย","130",nov),a("รายจ่าย","999",dec)],[p("","1200")]);
 assert.equal(r.months.length,12);assert.equal(r.months[0].label,oct);assert.equal(r.months[11].label,"กันยายน 2570");
 assert.equal(r.elapsedMonths,2);assert.equal(r.accounts[0].anomaly[0].state,"unavailable");
 assert.equal(r.accounts[0].cumulative[2].state,"future");assert.equal(r.accounts[0].anomaly[2].state,"future");
 assert.equal(r.accounts[0].cumulative[1].plan.actual,230);
});
test("expense and income cumulative thresholds are consistent with step 5",()=>{
 const ar=[a("รายรับ","90"),a("รายจ่าย","90"),a("รายรับ","110",nov),a("รายจ่าย","110.01",nov)];
 const pr=[p("1200","1200")],r=heat(ar,pr),base=calculateCumulativeRisk(ar,pr,2570,today);
 for(const row of r.accounts)for(let i=0;i<2;i++){
  assert.deepEqual(row.cumulative[i].plan,base.months[i][row.type]);
  assert.equal(row.cumulative[i].state,base.months[i][row.type].status);
 }
 assert.equal(r.accounts.find(x=>x.type==="expense").cumulative[1].state,"critical");
 assert.equal(r.accounts.find(x=>x.type==="income").cumulative[1].state,"normal");
});
test("anomaly mode uses the same strict direction and threshold as stage 6",()=>{
 const ar=[a("รายรับ","100"),a("รายรับ","79.99",nov),a("รายจ่าย","100"),a("รายจ่าย","80",nov)];
 const r=heat(ar,[p("1200","1200")]);
 assert.equal(r.categories.find(x=>x.type==="income").anomaly[1].state,"warning");
 assert.equal(r.categories.find(x=>x.type==="expense").anomaly[1].state,"normal");
 assert.equal(heat(ar,[p("1200","1200")],today,10).categories.find(x=>x.type==="expense").anomaly[1].state,"change");
});
test("duplicate actuals and same category aggregation; excludes rollup plan rows",()=>{
 const ar=[a("รายจ่าย","40"),a("รายจ่าย","50"),a("รายจ่าย","10",oct,"B")];
 const r=heat(ar,[p("","1200"),p("","1200","B"),p("","999999","A","หมวด A","0")]);
 assert.equal(r.categories.length,1);
 assert.equal(r.categories[0].cumulative[0].plan.annualPlan,2400);
 assert.equal(r.categories[0].cumulative[0].plan.actual,100);
 assert.equal(r.accounts.find(x=>x.code==="A").cumulative[0].plan.actual,90);
});
test("zero spend plan explicit unplanned; missing plan and missing past actual not zero",()=>{
 const r=heat([a("รายจ่าย","10"),a("รายจ่าย","20",nov,"B")],[p("","0"),p("","1200","B")]);
 assert.equal(r.accounts.find(x=>x.code==="A").cumulative[0].state,"unplanned");
 assert.equal(r.accounts.find(x=>x.code==="B").cumulative[1].state,"unavailable");
 assert.equal(heat([a("รายจ่าย","10")],[]).accounts[0].cumulative[0].state,"unavailable");
});
test("blank, negative, invalid actuals not treated as normal; explicit zero distinguishable",()=>{
 for(const raw of ["","bad","-1",undefined]){
  assert.equal(heat([a("รายจ่าย",raw)],[p("","1200")]).accounts[0].cumulative[0].state,"unavailable");
 }
 assert.equal(heat([a("รายจ่าย","0")],[p("","1200")]).accounts[0].cumulative[0].state,"normal");
});
test("plan-only positive items included; opposite zero allocation not phantom; missing actual stays unavailable",()=>{
 const r=heat([],[p("0","1200"),p("2400","0","B")]);
 assert.equal(r.accounts.length,2);
 assert.equal(r.accounts.find(x=>x.code==="A").type,"expense");
 assert.equal(r.accounts.find(x=>x.code==="B").type,"income");
 assert.ok(r.accounts.every(x=>x.cumulative[0].state==="unavailable"));
});
test("zero-base and large change display without false percent; separate type and category",()=>{
 const r=heat([a("รายจ่าย","0"),a("รายจ่าย","100",nov),a("รายรับ","0"),a("รายรับ","50",nov),a("รายจ่าย","50",nov,"A","หมวด B")],[p("1200","1200")]);
 assert.equal(r.accounts.length,3);
 const exp=r.accounts.find(x=>x.type==="expense"&&x.category==="หมวด A");
 const inc=r.accounts.find(x=>x.type==="income");
 assert.equal(exp.anomaly[1].state,"warning"); assert.equal(exp.anomaly[1].percent,null);
 assert.equal(inc.anomaly[1].state,"change");assert.equal(inc.anomaly[1].percent,null);
});
test("selected fiscal year exclusion, empty year and invalid threshold",()=>{
 const r=heat([a("รายจ่าย","100","กันยายน 2569"),a("รายจ่าย","100")],[],{year:2026,month:9});
 assert.equal(r.elapsedMonths,0);assert.equal(r.accounts.length,0);
 assert.throws(()=>heat([],[],today,0),RangeError);
});
