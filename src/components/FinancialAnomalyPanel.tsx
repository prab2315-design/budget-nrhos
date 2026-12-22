import { useMemo, useState } from "react";
import { Activity, Search, TrendingDown, TrendingUp, AlertTriangle, CheckCircle2 } from "lucide-react";
import type { TRPlanRow } from "@/data/sheets";
import { buildAnomalyData, DEFAULT_ANOMALY_THRESHOLD, type AnomalyRow, type AnomalyState } from "@/data/financialAnomaly";
import { formatCurrencyFull } from "@/lib/format";
import { cn } from "@/lib/utils";

const money = (n:number|null) => n === null ? "—" : formatCurrencyFull(n);
const signed = (n:number|null) => n === null ? "—" : (n>0?"+":"")+money(n);
const typeLabel = (row:AnomalyRow) => row.type === "income" ? "รายรับ" : "รายจ่าย";
const styles: Record<AnomalyState,string> = {
  risk:"bg-red-100 text-red-800",change:"bg-blue-100 text-blue-800",
  normal:"bg-emerald-100 text-emerald-800",unavailable:"bg-slate-100 text-slate-700"
};
const stateLabel:Record<AnomalyState,string> = {risk:"เฝ้าระวัง",change:"เปลี่ยนแปลงสูง",normal:"อยู่ในเกณฑ์",unavailable:"ประเมินไม่ได้"};
function reason(row:AnomalyRow) {
  switch(row.reason) {
    case "missing": return "ไม่มียอดตัวเลขของเดือนใดเดือนหนึ่ง";
    case "invalid": return "ข้อมูลจำนวนเงินไม่ถูกต้องหรือเกินขอบเขต";
    case "negative": return "ยอดรวมติดลบ ต้องตรวจสอบรายการปรับปรุง";
    case "zero-base": return "ยอดเดือนก่อนเป็น 0 บาท จึงคำนวณร้อยละไม่ได้";
    case "increase": return typeLabel(row)+"เพิ่มขึ้นเกินเกณฑ์";
    case "decrease": return typeLabel(row)+"ลดลงเกินเกณฑ์";
    default: return "การเปลี่ยนแปลงไม่เกินเกณฑ์";
  }
}
function percent(row:AnomalyRow, threshold:number) {
  if(row.percent === null) return "—";
  const abs=Math.abs(row.percent), rounded=abs.toFixed(2);
  // Avoid making a value just over the threshold appear equal to it.
  const boundary=Number(rounded)===threshold && abs>threshold;
  return (row.percent>0?"+":row.percent<0?"−":"")+(boundary?"> ":"")+rounded+"%";
}
function Status({row}:{row:AnomalyRow}) {
  return <span className={cn("inline-block max-w-full rounded-full px-2.5 py-1 text-xs font-semibold [overflow-wrap:anywhere]",styles[row.state])}>{stateLabel[row.state]}</span>;
}
function Numbers({row,threshold}:{row:AnomalyRow;threshold:number}) {
  return <dl className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 text-sm">
    {[["เดือนก่อน (บาท)",money(row.previous)],["เดือนที่เลือก (บาท)",money(row.current)],["ส่วนต่าง (บาท)",signed(row.difference)],["เปลี่ยนแปลง",percent(row,threshold)]].map(([label,value])=>
      <div key={label} className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 font-semibold tabular-nums [overflow-wrap:anywhere]">{value}</dd></div>)}
  </dl>;
}
function Overview({row,threshold}:{row:AnomalyRow;threshold:number}) {
  const Icon=row.percent===null?Activity:row.percent<0?TrendingDown:TrendingUp;
  return <article className="min-w-0 space-y-3 rounded-2xl border border-black/10 bg-white/70 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 font-bold"><Icon className="size-5 shrink-0" aria-hidden="true"/>{row.name}</h3><Status row={row}/></div>
    <p className={cn("text-3xl font-bold tabular-nums [overflow-wrap:anywhere]",row.state==="risk"?"text-red-800":row.state==="change"?"text-blue-800":row.state==="normal"?"text-emerald-800":"text-slate-600")}>{percent(row,threshold)}</p>
    <Numbers row={row} threshold={threshold}/>
    <p className="text-xs text-muted-foreground">{reason(row)}</p>
  </article>;
}
const control="glass-input w-full min-w-0 rounded-xl px-3 py-2.5 text-sm";
const order:Record<AnomalyState,number>={risk:0,change:1,unavailable:2,normal:3};
const PAGE_SIZE=12;
export function FinancialAnomalyPanel({fiscalYear,actualRows}:{fiscalYear:number;actualRows:TRPlanRow[]}) {
  const today=useMemo(()=>{
    const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Bangkok",year:"numeric",month:"numeric"}).formatToParts(new Date());
    return {year:Number(parts.find(p=>p.type==="year")?.value),month:Number(parts.find(p=>p.type==="month")?.value)};
  },[]);
  const data=useMemo(()=>buildAnomalyData(actualRows,fiscalYear,today),[actualRows,fiscalYear,today]);
  const [chosen,setChosen]=useState<number|null>(null);
  const [threshold,setThreshold]=useState(DEFAULT_ANOMALY_THRESHOLD);
  const [level,setLevel]=useState<"categories"|"accounts">("categories");
  const [type,setType]=useState("all"),[status,setStatus]=useState("signal"),[query,setQuery]=useState("");
  const [category,setCategory]=useState("all"),[page,setPage]=useState(1);
  const index=chosen??(data.latestComparable||data.elapsedMonths);
  const result=useMemo(()=>data.comparisons(index,threshold),[data,index,threshold]);
  const categories=useMemo(()=>[...new Set((result?.categories??[]).filter(r=>type==="all"||r.type===type).map(r=>r.category))].sort((a,b)=>a.localeCompare(b,"th")),[result,type]);
  const selectedCategory=categories.includes(category)?category:"all";
  const rows=useMemo(()=>{
    const q=query.normalize("NFC").trim().toLowerCase();
    return (result?.[level]??[]).filter(r=>(type==="all"||r.type===type)
      &&(level==="categories"||selectedCategory==="all"||r.category===selectedCategory)
      &&(status==="all"||(status==="signal"?(r.state==="risk"||r.state==="change"):r.state===status))
      &&(!q||[r.category,r.code,r.name].join(" ").normalize("NFC").toLowerCase().includes(q)))
      .sort((a,b)=>order[a.state]-order[b.state]||Math.abs(b.difference??0)-Math.abs(a.difference??0)||a.name.localeCompare(b.name,"th"));
  },[result,level,type,status,query,selectedCategory]);
  const pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE)), activePage=Math.min(page,pages);
  const all=result?.[level]??[];
  const counts={risk:all.filter(r=>r.state==="risk").length,change:all.filter(r=>r.state==="change").length,unavailable:all.filter(r=>r.state==="unavailable").length};
  return <section className="glass-card min-w-0 space-y-4 p-4 sm:p-6" aria-labelledby="anomaly-heading">
    <div className="flex min-w-0 items-start gap-3">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-800"><Activity className="size-6" aria-hidden="true"/></span>
      <div className="min-w-0">
        <h2 id="anomaly-heading" className="text-lg font-bold tracking-tight">ระบบตรวจจับความผิดปกติของรายรับ–รายจ่าย</h2>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">ปีงบประมาณ {fiscalYear} · เปรียบเทียบยอดจริงเดือนต่อเดือน ระดับโรงพยาบาล ไม่ขึ้นกับตัวกรอง Dashboard</p>
      </div>
    </div>
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <label className="min-w-0 space-y-1 text-xs font-semibold">เดือนที่ต้องการวิเคราะห์
        <select className={control} value={index} disabled={data.elapsedMonths<2} onChange={e=>{setChosen(Number(e.target.value));setPage(1);setCategory("all");}}>
          {data.elapsedMonths<2&&<option value={index}>ยังไม่มี 2 เดือนที่ผ่านพ้น</option>}
          {data.months.filter(m=>m.index>=2).map(m=><option key={m.index} value={m.index}>{m.label}</option>)}
        </select>
      </label>
      <label className="min-w-0 space-y-1 text-xs font-semibold">เกณฑ์การเปลี่ยนแปลง (เกิน)
        <select className={control} value={threshold} onChange={e=>{setThreshold(Number(e.target.value));setPage(1);}}>
          {[10,15,20,25,30,40,50].map(n=><option key={n} value={n}>{n}%{n===DEFAULT_ANOMALY_THRESHOLD?" (ค่าเริ่มต้น)":""}</option>)}
        </select>
      </label>
    </div>
    {result?<>
      <div className="rounded-xl bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-900">
        เปรียบเทียบ {data.months[index-1].label} กับ {data.months[index-2].label} · เกณฑ์ภายใน ±{threshold}%
        {chosen===null&&index<data.elapsedMonths&&" · เลือกคู่เดือนล่าสุดที่มียอดเปรียบเทียบได้"}
      </div>
      <div className="grid min-w-0 gap-3 lg:grid-cols-2"><Overview row={result.income} threshold={threshold}/><Overview row={result.expense} threshold={threshold}/></div>
      <div className="min-w-0 space-y-3 rounded-2xl border border-black/10 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">เจาะลึกความผิดปกติ</h3>
          <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
            {([["categories","รายหมวด"],["accounts","รายบัญชี"]] as const).map(([v,label])=><button key={v} type="button" aria-pressed={level===v} onClick={()=>{setLevel(v);setPage(1);setCategory("all");setQuery("");}} className={cn("rounded-md px-3 py-2 text-xs font-semibold",level===v?"bg-white shadow-sm text-indigo-800":"text-slate-600")}>{label}</button>)}
          </div>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="rounded-xl bg-red-50 p-3"><p className="text-xs text-red-800">เฝ้าระวัง</p><p className="text-xl font-bold text-red-900 tabular-nums">{counts.risk} รายการ</p></div>
          <div className="rounded-xl bg-blue-50 p-3"><p className="text-xs text-blue-800">เปลี่ยนแปลงสูง</p><p className="text-xl font-bold text-blue-900 tabular-nums">{counts.change} รายการ</p></div>
          <div className="rounded-xl bg-slate-100 p-3"><p className="text-xs text-slate-700">ประเมินไม่ได้</p><p className="text-xl font-bold text-slate-800 tabular-nums">{counts.unavailable} รายการ</p></div>
        </div>
        <p className="text-xs text-muted-foreground">จำนวนทั้งหมดในระดับที่เลือก ก่อนกรองประเภท หมวด สถานะ หรือคำค้น</p>
        <div className="grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <label className="min-w-0 space-y-1 text-xs font-semibold">ประเภท<select className={control} value={type} onChange={e=>{setType(e.target.value);setPage(1);setCategory("all");}}><option value="all">ทุกประเภท</option><option value="income">รายรับ</option><option value="expense">รายจ่าย</option></select></label>
          <label className="min-w-0 space-y-1 text-xs font-semibold">สถานะ<select className={control} value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="signal">เฉพาะรายการเปลี่ยนแปลงสูง</option><option value="risk">เฝ้าระวัง</option><option value="change">เปลี่ยนแปลงสูง</option><option value="normal">อยู่ในเกณฑ์</option><option value="unavailable">ประเมินไม่ได้</option><option value="all">ทุกสถานะ</option></select></label>
          {level==="accounts"&&<label className="min-w-0 space-y-1 text-xs font-semibold">หมวดบัญชี<select className={control} value={selectedCategory} onChange={e=>{setCategory(e.target.value);setPage(1);}}><option value="all">ทุกหมวด</option>{categories.map(c=><option key={c} value={c}>{c}</option>)}</select></label>}
          <label className="min-w-0 space-y-1 text-xs font-semibold">ค้นหา<div className="glass-input flex min-w-0 items-center gap-2 px-3 py-2.5"><Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true"/><input aria-label="ค้นหารายการความผิดปกติ" className="w-full min-w-0 bg-transparent text-sm outline-none" value={query} placeholder="หมวด รหัส หรือชื่อบัญชี" onChange={e=>{setQuery(e.target.value);setPage(1);}}/></div></label>
        </div>
        <p role="status" className="text-xs text-muted-foreground">พบ {rows.length} จาก {all.length} รายการ · เรียงตามสถานะและมูลค่าการเปลี่ยนแปลง</p>
        {rows.length===0?<p className="flex items-center gap-2 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">{status==="signal"&&counts.risk+counts.change===0?<CheckCircle2 className="size-5 shrink-0"/>:<Search className="size-5 shrink-0"/>}ไม่พบรายการที่ตรงกับตัวกรอง</p>:<div className="grid min-w-0 gap-2">
          {rows.slice((activePage-1)*PAGE_SIZE,activePage*PAGE_SIZE).map(r=><article key={r.key} className="grid min-w-0 gap-3 rounded-xl border border-slate-200 bg-white/60 p-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2"><span className="text-xs font-semibold text-muted-foreground">{typeLabel(r)}</span><Status row={r}/></div>
              {level==="accounts"&&r.code&&<p className="text-xs font-semibold [overflow-wrap:anywhere]">{r.code}</p>}
              <h4 className="font-semibold [overflow-wrap:anywhere]">{r.name}</h4>
              {level==="accounts"&&<p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{r.category}</p>}
              <p className="text-xs leading-relaxed text-muted-foreground">{reason(r)}</p>
              {level==="categories"&&<button type="button" className="text-xs font-semibold text-indigo-800 underline" onClick={()=>{setLevel("accounts");setType(r.type);setCategory(r.category);setQuery("");setStatus("all");setPage(1);}}>ดูบัญชีในหมวดนี้</button>}
            </div>
            <Numbers row={r} threshold={threshold}/>
          </article>)}
        </div>}
        {pages>1&&<div className="flex flex-wrap items-center justify-center gap-3 text-sm"><button type="button" className="glass-input px-3 py-2 disabled:opacity-40" disabled={activePage===1} onClick={()=>setPage(activePage-1)}>ก่อนหน้า</button><span>หน้า {activePage} / {pages}</span><button type="button" className="glass-input px-3 py-2 disabled:opacity-40" disabled={activePage===pages} onClick={()=>setPage(activePage+1)}>ถัดไป</button></div>}
      </div>
    </>:<p className="rounded-xl bg-slate-50 p-4 text-sm text-muted-foreground">ต้องมีอย่างน้อย 2 เดือนติดต่อกันที่ผ่านพ้นเดือนปฏิทินในปีงบประมาณเดียวกันจึงจะเปรียบเทียบได้</p>}
    <div className="flex min-w-0 items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true"/>
      <p>เกณฑ์ประมาณการภายใน: รายรับลดหรือรายจ่ายเพิ่มเกิน {threshold}% ให้เฝ้าระวัง; ทิศทางตรงข้ามที่เกินเกณฑ์แสดงเป็นเปลี่ยนแปลงสูง ยอดจากศูนย์แสดงแยกโดยไม่คำนวณเปอร์เซ็นต์ · ใช้ยอดที่บันทึก ไม่ถือว่าช่องว่างเป็นศูนย์ และยังไม่ยืนยันการปิดบัญชี · ไม่ใช่การยืนยันความผิดปกติทางบัญชีหรือสถานะแจ้งเตือน Grafana ควรตรวจสอบฤดูกาล รอบเบิกจ่าย และรายการครั้งเดียวประกอบ</p>
    </div>
  </section>;
}
