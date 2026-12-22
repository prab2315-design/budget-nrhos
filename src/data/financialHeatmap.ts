import type { GroupRow, TRPlanRow } from "./sheets.ts";
import { calculateCumulativeRisk, getFiscalMonthIndex, type CumulativeMetric } from "./cumulativeRisk.ts";
import { buildAnomalyData, type AnomalyMetric, type Flow } from "./financialAnomaly.ts";
import { normalizeRiskKey } from "./detailedRisk.ts";
import { getThaiMonth, getThaiMonthShort } from "../lib/format.ts";

export type HeatState = "normal" | "warning" | "critical" | "change" | "unplanned" | "unavailable" | "future";
export type HeatCell = {state:HeatState; percent:number|null; plan?:CumulativeMetric; anomaly?:AnomalyMetric};
export type HeatRow = {key:string; type:Flow; category:string; code:string; name:string; cumulative:HeatCell[]; anomaly:HeatCell[]};
type Identity = Pick<HeatRow,"key"|"type"|"category"|"code"|"name">;
type Series = Identity & {actual:TRPlanRow[];plans:GroupRow[]};
export const HEAT_PRIORITY:Record<HeatState,number> = {critical:6,unplanned:6,warning:5,change:3,unavailable:2,normal:1,future:0};
const categoryOf=(r:GroupRow|TRPlanRow)=>normalizeRiskKey(r.หมวด)||"ไม่ระบุหมวด";
const flowOf=(r:TRPlanRow):Flow|null=>normalizeRiskKey(r.ประเภท)==="รายรับ"?"income":normalizeRiskKey(r.ประเภท)==="รายจ่าย"?"expense":null;
const accountId=(r:GroupRow|TRPlanRow,type:Flow):Identity=>{
  const category=categoryOf(r),code=normalizeRiskKey(r.รหัสบัญชี),name=normalizeRiskKey(r.รายการบัญชี);
  return {key:JSON.stringify([type,category,code,name]),type,category,code,name:name||"ไม่ระบุชื่อบัญชี"};
};
const categoryId=(category:string,type:Flow):Identity=>({key:JSON.stringify([type,category]),type,category,code:"",name:category});
const make=(id:Identity):Series=>({...id,actual:[],plans:[]});
const emptyCell=(state:HeatState):HeatCell=>({state,percent:null});
/** Same thresholds/estimated cumulative basis as step 5 and same month-on-month comparison as step 6. */
export function buildFinancialHeatmap(actualRows:readonly TRPlanRow[],planRows:readonly GroupRow[],fiscalYear:number,today:{year:number;month:number},threshold=20) {
  if(!Number.isInteger(threshold)||threshold<1||threshold>100)throw new RangeError("Invalid threshold");
  const elapsedMonths=Math.max(0,Math.min(12,(today.year-(fiscalYear-544))*12+today.month-10));
  const months=Array.from({length:12},(_,i)=>{
    const month=(9+i)%12+1,year=fiscalYear-544+Math.floor((9+i)/12);
    return {index:i+1,label:getThaiMonth(month)+" "+(year+543),short:getThaiMonthShort(month),elapsed:i<elapsedMonths};
  });
  const accounts=new Map<string,Series>(),categories=new Map<string,Series>();
  const get=(map:Map<string,Series>,id:Identity)=>{
    let series=map.get(id.key);
    if(!series){series=make(id);map.set(id.key,series);}
    return series;
  };
  for(const row of actualRows){
    const type=flowOf(row),i=getFiscalMonthIndex(row.เดือน,fiscalYear);
    if(!type||!i||i>elapsedMonths)continue;
    const id=accountId(row,type);
    get(accounts,id).actual.push(row);
    get(categories,categoryId(id.category,type)).actual.push(row);
  }
  for(const row of planRows){
    if(!(Number(row.ลำดับ.replace(/,/g,"").trim())>0))continue;
    for(const type of ["income","expense"] as const){
      const id=accountId(row,type);
      const raw=type==="income"?row.rawIncomePlan:row.rawExpensePlan;
      // Do not create phantom income/expense accounts merely from zero or blank in the opposite allocation column.
      const nonzero=raw?.trim()!==""&&raw!==undefined&&!/^[+-]?0+(?:\.0+)?$/.test(raw.replace(/,/g,"").trim());
      if(!accounts.has(id.key)&&!nonzero)continue;
      get(accounts,id).plans.push(row);
      get(categories,categoryId(id.category,type)).plans.push(row);
    }
  }
  const anomalies=buildAnomalyData(actualRows,fiscalYear,today);
  const comparisons=months.map(m=>anomalies.comparisons(m.index,threshold));
  const anomalyMaps=comparisons.map(c=>c?new Map([...c.categories,...c.accounts].map(r=>[r.key,r])):new Map());
  function build(s:Series):HeatRow{
    const {actual,plans,...identity}=s;
    const c=calculateCumulativeRisk(actual,plans,fiscalYear,today);
    return {...identity,
      cumulative:months.map((m,i)=>{
        if(!m.elapsed)return emptyCell("future");
        const metric=c.months[i][s.type];
        return {state:metric.status,percent:metric.ratio,plan:metric};
      }),
      anomaly:months.map((m,i)=>{
        if(!m.elapsed)return emptyCell("future");
        const metric=anomalyMaps[i].get(s.key);
        if(!metric)return emptyCell("unavailable");
        return {state:metric.state==="risk"?"warning":metric.state,percent:metric.percent,anomaly:metric};
      })
    };
  }
  return {months,elapsedMonths,categories:[...categories.values()].map(build),accounts:[...accounts.values()].map(build)};
}
