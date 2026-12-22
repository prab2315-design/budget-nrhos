import { Fragment, useMemo, useState } from "react";
import { Grid3X3, Search, X, Info } from "lucide-react";
import type { GroupRow, TRPlanRow } from "@/data/sheets";
import { buildFinancialHeatmap, HEAT_PRIORITY, type HeatCell, type HeatRow, type HeatState } from "@/data/financialHeatmap";
import { formatCurrencyFull } from "@/lib/format";
import { cn } from "@/lib/utils";
type Mode="cumulative"|"anomaly";
const stateStyles:Record<HeatState,string>={
  normal:"bg-emerald-100 text-emerald-950 border-emerald-200",
  warning:"bg-amber-100 text-amber-950 border-amber-300",
  critical:"bg-red-100 text-red-950 border-red-300",
  unplanned:"bg-red-100 text-red-950 border-red-300",
  change:"bg-blue-100 text-blue-950 border-blue-200",
  unavailable:"bg-slate-100 text-slate-700 border-slate-200",
  future:"bg-white text-slate-400 border-dashed border-slate-200"
};
const stateText:Record<HeatState,string>={normal:"ปกติ",warning:"เฝ้าระวัง",critical:"วิกฤต",unplanned:"ไม่มีวงเงินแผน",change:"เปลี่ยนแปลงสูง",unavailable:"ข้อมูลไม่พอ",future:"ยังไม่ถึงรอบ"};
const money=(v:number|null|undefined)=>v==null?"—":formatCurrencyFull(v);
const flowText=(type:HeatRow["type"])=>type==="income"?"รายรับ":"รายจ่าย";
function pct(cell:HeatCell,mode:Mode,row:HeatRow,threshold:number){
  if(cell.percent===null)return "—";
  const n=cell.percent, text=Math.abs(n).toFixed(2);
  if(mode==="anomaly"){
    if(Math.abs(n)>threshold&&Number(text)===threshold)return n<0?"< −"+text+"%":"> +"+text+"%";
    return (n>0?"+":n<0?"−":"")+text+"%";
  }
  if(text==="90.00"&&(row.type==="income"?cell.state==="critical":cell.state==="normal"))return "<90.00%";
  if(text==="100.00"&&row.type==="income"&&cell.state==="warning")return "<100.00%";
  if(text==="100.00"&&row.type==="expense"&&cell.state==="critical")return ">100.00%";
  return text+"%";
}
function Detail({row,cell,month,mode,threshold,onClose}:{row:HeatRow;cell:HeatCell;month:string;mode:Mode;threshold:number;onClose:()=>void}){
  const metrics=mode==="cumulative"
    ? [["แผนรายปี (บาท)",money(cell.plan?.annualPlan)],["เกณฑ์ประมาณการสะสม (บาท)",money(cell.plan?.plan)],["ยอดจริงสะสม (บาท)",money(cell.plan?.actual)],["ส่วนต่างจริง − เกณฑ์ (บาท)",money(cell.plan?.variance)]]
    : [["ยอดเดือนก่อน (บาท)",money(cell.anomaly?.previous)],["ยอดเดือนที่เลือก (บาท)",money(cell.anomaly?.current)],["ส่วนต่าง (บาท)",money(cell.anomaly?.difference)],["การเปลี่ยนแปลง",pct(cell,mode,row,threshold)]];
  const explanation=cell.state==="future"?"ยังไม่ผ่านพ้นเดือนปฏิทิน จึงไม่ประเมิน":
    mode==="cumulative"?cell.state==="unavailable"?"ไม่มีแผนที่ใช้คำนวณได้ หรือข้อมูลจริงไม่ครบต่อเนื่องหรือไม่ถูกต้อง":cell.state==="unplanned"?"พบรายจ่ายจริงแต่แผนรายปีเป็นศูนย์":"เกณฑ์ประมาณการสะสม = แผนรายปี ÷ 12 × จำนวนเดือนสะสม":
    cell.anomaly?.reason==="zero-base"?"ยอดเดือนก่อนเป็นศูนย์ จึงไม่สามารถหาร้อยละการเปลี่ยนแปลง":cell.state==="unavailable"?"ต้องมียอดตัวเลขที่ใช้ได้ของสองเดือนติดต่อกัน":"เปรียบเทียบยอดจริงเดือนที่เลือกกับเดือนก่อนหน้า";
  return <div className="min-w-0 space-y-3 rounded-xl border border-teal-200 bg-teal-50/60 p-3 sm:p-4" role="region" aria-label="รายละเอียดช่องความเสี่ยง">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0"><p className="text-xs text-muted-foreground">{flowText(row.type)} · {month}</p><p className="font-bold [overflow-wrap:anywhere]">{row.name}</p><div className="mt-2 flex flex-wrap items-center gap-2"><span className={cn("rounded-md border px-2 py-1 text-xs font-bold",stateStyles[cell.state])}>{stateText[cell.state]}</span><span className="font-bold tabular-nums">{pct(cell,mode,row,threshold)}</span></div></div>
      <button type="button" aria-label="ปิดรายละเอียดช่อง" onClick={onClose} className="shrink-0 rounded-md p-1.5 hover:bg-slate-200"><X className="size-5"/></button>
    </div>
    <dl className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">{metrics.map(([label,value])=><div className="min-w-0 rounded-lg bg-white/80 p-2.5" key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 font-semibold tabular-nums [overflow-wrap:anywhere]">{value}</dd></div>)}</dl>
    <p className="text-xs leading-relaxed text-muted-foreground">{explanation}</p>
  </div>;
}
const selectClass="glass-input w-full min-w-0 rounded-xl px-3 py-2.5 text-sm";
const pageSize=10;
export function FinancialHeatmapPanel({fiscalYear,actualRows,planRows}:{fiscalYear:number;actualRows:TRPlanRow[];planRows:GroupRow[]}){
  const today=useMemo(()=>{const p=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Bangkok",year:"numeric",month:"numeric"}).formatToParts(new Date());return {year:Number(p.find(x=>x.type==="year")?.value),month:Number(p.find(x=>x.type==="month")?.value)};},[]);
  const [mode,setMode]=useState<Mode>("cumulative"),[threshold,setThreshold]=useState(20);
  const data=useMemo(()=>buildFinancialHeatmap(actualRows,planRows,fiscalYear,today,threshold),[actualRows,planRows,fiscalYear,today,threshold]);
  const [level,setLevel]=useState<"categories"|"accounts">("categories");
  const [flow,setFlow]=useState("expense"),[category,setCategory]=useState("all");
  const [period,setPeriod]=useState<string|null>(null),[status,setStatus]=useState("all"),[query,setQuery]=useState("");
  const [page,setPage]=useState(1),[selected,setSelected]=useState<{key:string;index:number}|null>(null);
  const range=period??String(Math.max(1,Math.ceil(data.elapsedMonths/3)));
  const months=useMemo(()=>range==="all"?data.months:data.months.slice((Number(range)-1)*3,Number(range)*3),[data,range]);
  const states:HeatState[]=mode==="cumulative"?["normal","warning","critical","unplanned","unavailable","future"]:["normal","warning","change","unavailable","future"];
  const validStatus=states.includes(status as HeatState)?status:"all";
  const cats=useMemo(()=>[...new Set(data.categories.filter(r=>flow==="all"||r.type===flow).map(r=>r.category))].sort((a,b)=>a.localeCompare(b,"th")),[data,flow]);
  const currentCat=cats.includes(category)?category:"all";
  const rows=useMemo(()=>{
    const q=query.normalize("NFC").trim().toLowerCase();
    return data[level].filter(r=>(flow==="all"||flow===r.type)&&(level==="categories"||currentCat==="all"||r.category===currentCat)
      &&(!q||[r.category,r.code,r.name].join(" ").normalize("NFC").toLowerCase().includes(q))
      &&(validStatus==="all"||months.some(m=>r[mode][m.index-1].state===validStatus)))
      .sort((a,b)=>Math.max(...months.map(m=>HEAT_PRIORITY[b[mode][m.index-1].state]))-Math.max(...months.map(m=>HEAT_PRIORITY[a[mode][m.index-1].state]))||a.name.localeCompare(b.name,"th",{numeric:true}));
  },[data,level,flow,currentCat,query,validStatus,months,mode]);
  const counts=Object.fromEntries(states.map(s=>[s,rows.reduce((n,r)=>n+months.filter(m=>r[mode][m.index-1].state===s).length,0)]));
  const pages=Math.max(1,Math.ceil(rows.length/pageSize)),activePage=Math.min(page,pages);
  const visible=rows.slice((activePage-1)*pageSize,activePage*pageSize);
  const reset=()=>{setPage(1);setSelected(null);};
  return <section aria-labelledby="heatmap-heading" className="glass-card min-w-0 space-y-4 p-4 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3"><span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-teal-500/10 text-teal-800"><Grid3X3 className="size-6" aria-hidden="true"/></span><div className="min-w-0"><h2 id="heatmap-heading" className="text-lg font-bold tracking-tight">แผนที่ความเสี่ยงทางการเงิน (Financial Risk Heatmap)</h2><p className="mt-1 text-xs text-muted-foreground">ปีงบประมาณ {fiscalYear} · วิเคราะห์ข้อมูลทั้งปี ไม่ขึ้นกับตัวกรอง Dashboard</p></div></div>
      <div className="flex max-w-full flex-wrap gap-1 rounded-xl bg-slate-100 p-1">{([["cumulative","เทียบแผนสะสม"],["anomaly","เปลี่ยนแปลงรายเดือน"]] as const).map(([v,label])=><button key={v} type="button" aria-pressed={mode===v} className={cn("rounded-lg px-3 py-2 text-xs font-semibold",mode===v?"bg-white text-teal-900 shadow-sm":"text-slate-600")} onClick={()=>{setMode(v);setStatus("all");reset();}}>{label}</button>)}</div>
    </div>
    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <label className="min-w-0 space-y-1 text-xs font-semibold">ระดับข้อมูล<select className={selectClass} value={level} onChange={e=>{setLevel(e.target.value as typeof level);setCategory("all");setQuery("");reset();}}><option value="categories">รายหมวด</option><option value="accounts">รายบัญชี</option></select></label>
      <label className="min-w-0 space-y-1 text-xs font-semibold">ประเภท<select className={selectClass} value={flow} onChange={e=>{setFlow(e.target.value);setCategory("all");reset();}}><option value="expense">รายจ่าย</option><option value="income">รายรับ</option><option value="all">ทั้งรายรับ–รายจ่าย</option></select></label>
      <label className="min-w-0 space-y-1 text-xs font-semibold">ช่วงเดือน<select className={selectClass} value={range} onChange={e=>{setPeriod(e.target.value);reset();}}>{[1,2,3,4].map(q=><option value={q} key={q}>ไตรมาส {q} ({data.months[(q-1)*3].short}–{data.months[q*3-1].short})</option>)}<option value="all">ทั้งปี (12 เดือน)</option></select></label>
      <label className="min-w-0 space-y-1 text-xs font-semibold">ระดับความเสี่ยง<select className={selectClass} value={validStatus} onChange={e=>{setStatus(e.target.value);reset();}}><option value="all">ทุกระดับ</option>{states.map(s=><option value={s} key={s}>{stateText[s]}</option>)}</select></label>
      {level==="accounts"&&<label className="min-w-0 space-y-1 text-xs font-semibold">หมวดบัญชี<select className={selectClass} value={currentCat} onChange={e=>{setCategory(e.target.value);reset();}}><option value="all">ทุกหมวด</option>{cats.map(c=><option key={c} value={c}>{c}</option>)}</select></label>}
      {mode==="anomaly"&&<label className="min-w-0 space-y-1 text-xs font-semibold">เกณฑ์การเปลี่ยนแปลง (เกิน)<select className={selectClass} value={threshold} onChange={e=>{setThreshold(Number(e.target.value));reset();}}>{[10,15,20,25,30,40,50].map(n=><option key={n} value={n}>{n}%</option>)}</select></label>}
      <label className="min-w-0 space-y-1 text-xs font-semibold sm:col-span-2">ค้นหา<div className="glass-input flex min-w-0 items-center gap-2 px-3 py-2.5"><Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true"/><input className="min-w-0 w-full bg-transparent outline-none text-sm" aria-label="ค้นหาหมวดหรือบัญชีในแผนที่ความเสี่ยง" placeholder="หมวด รหัส หรือชื่อบัญชี" value={query} onChange={e=>{setQuery(e.target.value);reset();}}/></div></label>
    </div>
    <div className="flex flex-wrap gap-2" aria-label="คำอธิบายสีและจำนวนช่อง">{states.map(s=><span key={s} className={cn("rounded-lg border px-2.5 py-1.5 text-xs font-semibold",stateStyles[s])}>{stateText[s]} {counts[s]} ช่อง</span>)}</div>
    <p className="text-xs leading-relaxed text-muted-foreground">{mode==="cumulative"?"รายรับ: ปกติ ≥100% · เฝ้าระวัง 90–<100% · วิกฤต <90% | รายจ่าย: ปกติ <90% · เฝ้าระวัง 90–100% · วิกฤต >100%":"รายรับลด/รายจ่ายเพิ่มเกิน "+threshold+"% = เฝ้าระวัง · ทิศทางตรงข้ามที่เกินเกณฑ์ = เปลี่ยนแปลงสูง · ยอดจากศูนย์แสดงโดยไม่มีเปอร์เซ็นต์"}</p>
    <div className="flex flex-wrap justify-between items-center gap-2 text-xs text-muted-foreground"><p role="status">พบ {rows.length} รายการ · เลือกช่องเพื่อดูรายละเอียด</p>{range==="all"&&<span>เลื่อนตารางแนวนอนเพื่อดูครบ 12 เดือน</span>}</div>
    {rows.length===0?<p className="rounded-xl bg-slate-50 p-5 text-sm text-muted-foreground">ไม่พบรายการที่ตรงกับตัวกรอง</p>:<div className="min-w-0 max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-white/70">
      <table className={cn("w-full table-fixed border-collapse text-xs",range==="all"?"min-w-[1160px]":"min-w-[300px]")} aria-label="ตารางแผนที่ความเสี่ยงตามเดือน">
        <colgroup><col style={{width:range==="all"?"230px":"40%"}}/>{months.map(m=><col key={m.index}/>)}</colgroup>
        <thead className="bg-slate-100 text-slate-700"><tr><th scope="col" className="sticky left-0 z-10 bg-slate-100 p-2 text-left">หมวด / บัญชี</th>{months.map(m=><th scope="col" key={m.index} className="p-1.5 text-center"><span className="block">{m.short}</span><span className="font-normal">{m.label.split(" ")[1]}</span></th>)}</tr></thead>
        <tbody>{visible.map(row=><Fragment key={row.key}><tr className="border-t border-slate-100">
          <th scope="row" className="sticky left-0 z-10 bg-white p-2 align-top text-left font-medium [overflow-wrap:anywhere]">
            <span className="block text-[10px] text-muted-foreground">{flowText(row.type)}{row.code?" · "+row.code:""}</span>
            {level==="categories"?<button type="button" className="text-left font-semibold text-teal-800 underline [overflow-wrap:anywhere]" onClick={()=>{setLevel("accounts");setFlow(row.type);setCategory(row.category);setStatus("all");setQuery("");reset();}} aria-label={"ดูบัญชีใน "+row.name}>{row.name}</button>:<><span className="block font-semibold">{row.name}</span><span className="block text-[10px] text-muted-foreground">{row.category}</span></>}
          </th>
          {months.map(m=>{const cell=row[mode][m.index-1],pressed=selected?.key===row.key&&selected.index===m.index;return <td className="p-1 align-top" key={m.index}><button type="button" title={stateText[cell.state]+" · "+pct(cell,mode,row,threshold)} aria-label={row.name+" "+m.label+" "+stateText[cell.state]+" "+pct(cell,mode,row,threshold)} aria-pressed={pressed} onClick={()=>setSelected(pressed?null:{key:row.key,index:m.index})} className={cn("flex min-h-12 w-full min-w-0 flex-col items-center justify-center rounded-lg border p-1 text-center leading-tight focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600",stateStyles[cell.state],pressed&&"ring-2 ring-teal-700 ring-offset-1")}><span className="font-bold tabular-nums text-[10px] sm:text-xs [overflow-wrap:anywhere]">{pct(cell,mode,row,threshold)}</span><span className="text-[9px] sm:text-[10px] [overflow-wrap:anywhere]">{stateText[cell.state]}</span></button></td>;})}
        </tr>{selected?.key===row.key&&<tr><td colSpan={months.length+1} className="p-2"><div className={cn(range==="all"&&"sticky left-0 max-w-[min(88vw,900px)]")}><Detail row={row} cell={row[mode][selected.index-1]} month={data.months[selected.index-1].label} mode={mode} threshold={threshold} onClose={()=>setSelected(null)}/></div></td></tr>}</Fragment>)}</tbody>
      </table>
    </div>}
    {pages>1&&<div className="flex flex-wrap items-center justify-center gap-3 text-sm"><button type="button" disabled={activePage===1} className="glass-input px-3 py-2 disabled:opacity-40" onClick={()=>{setPage(activePage-1);setSelected(null);}}>ก่อนหน้า</button><span>หน้า {activePage} / {pages}</span><button type="button" disabled={activePage===pages} className="glass-input px-3 py-2 disabled:opacity-40" onClick={()=>{setPage(activePage+1);setSelected(null);}}>ถัดไป</button></div>}
    <div className="flex min-w-0 items-start gap-2 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-muted-foreground"><Info className="size-4 shrink-0 mt-0.5" aria-hidden="true"/><p>เกณฑ์ภายในเพื่อเฝ้าระวัง ไม่ใช่แผนจัดสรรรายเดือนที่อนุมัติหรือข้อสรุปข้อผิดปกติทางบัญชี · แสดงเฉพาะยอดที่บันทึกในเดือนที่ผ่านพ้น ไม่ถือว่าช่องว่างคือศูนย์ ยังไม่ยืนยันการปิดบัญชี · จำนวนช่องนับจากรายการที่ตรงตัวกรองทุกหน้า ไม่ใช่จำนวนบัญชีที่ไม่ซ้ำ · ไม่ใช่สถานะ Grafana</p></div>
  </section>;
}
