import { useMemo, useState } from "react";
import { ChevronRight, ChartNoAxesCombined, Search, TrendingUp } from "lucide-react";
import { calculateExpenseDetails, calculateAnnualForecast, normalizeRiskKey, type DetailStatus, type RiskAmount, type AccountRisk } from "@/data/detailedRisk";
import type { GroupRow, TRPlanRow } from "@/data/sheets";
import { formatCurrencyFull, getThaiMonthShort } from "@/lib/format";
import { cn } from "@/lib/utils";

const styles: Record<DetailStatus, { label: string; badge: string; bar: string; order: number }> = {
  critical: { label: "เกินแผน", badge: "bg-red-100 text-red-800", bar: "bg-red-500", order: 0 },
  unplanned: { label: "ตรวจสอบแผน", badge: "bg-red-100 text-red-800", bar: "bg-red-500", order: 1 },
  warning: { label: "เฝ้าระวัง", badge: "bg-amber-100 text-amber-900", bar: "bg-amber-400", order: 2 },
  normal: { label: "ปกติ", badge: "bg-emerald-100 text-emerald-800", bar: "bg-emerald-500", order: 3 },
  unavailable: { label: "ประเมินไม่ได้", badge: "bg-slate-100 text-slate-700", bar: "bg-slate-400", order: 4 },
};
const money = (v: number | null) => v === null ? "—" : formatCurrencyFull(v);
const percentage = (r: RiskAmount) => {
  if (r.ratio === null) return "—";
  const rounded = Number(r.ratio.toFixed(2));
  if (r.status === "normal" && rounded === 90) return "< 90.00%";
  if (r.status === "critical" && rounded === 100) return "> 100.00%";
  return `${r.ratio.toFixed(2)}%`;
};
const compare = (a: RiskAmount, b: RiskAmount) => styles[a.status].order - styles[b.status].order || (b.ratio ?? -Infinity) - (a.ratio ?? -Infinity);
function riskLabel(status: DetailStatus, cumulative: boolean) {
  return cumulative && status === "critical" ? "สูงกว่าเกณฑ์" : cumulative && status === "normal" ? "อยู่ในเกณฑ์" : styles[status].label;
}
function Status({ status, cumulative = false }: { status: DetailStatus; cumulative?: boolean }) {
  return <span className={cn("inline-flex max-w-full whitespace-normal rounded-full px-2.5 py-1 text-center text-xs font-semibold [overflow-wrap:anywhere]", styles[status].badge)}>{riskLabel(status, cumulative)}</span>;
}
function AccountIdentity({ account: a, showCategory }: { account: AccountRisk; showCategory: boolean }) {
  return <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
    <span className="block font-semibold">{a.code || "ไม่ระบุรหัส"}</span>
    <span className="block leading-relaxed">{a.name || "ไม่ระบุชื่อ"}</span>
    {showCategory && <span className="block text-muted-foreground">{a.category}</span>}
    {a.status === "unplanned" && <span className="block text-red-800">{a.matchedPlan ? "ไม่มีวงเงินแผน" : "ไม่พบแผนที่ตรงกับบัญชี"}</span>}
  </div>;
}
function Meter({ item }: { item: RiskAmount }) {
  return <div className="relative h-2.5 rounded-full bg-slate-200" aria-hidden="true">
    {item.ratio !== null && <div className={cn("h-full rounded-full", styles[item.status].bar)} style={{ width: `${Math.min(100, Math.max(0, item.ratio / 120 * 100))}%` }} />}
    <span className="absolute -top-0.5 -bottom-0.5 w-px bg-slate-500/60" style={{ left: "75%" }} />
    <span className="absolute -top-0.5 -bottom-0.5 w-px bg-slate-500/60" style={{ left: "83.3333%" }} />
  </div>;
}
const statuses = Object.keys(styles) as DetailStatus[];

export function DetailedFinancialRisk({ actualRows, planRows, periodLabel, fiscalYear, expenseIncluded, comparisonMonths = 12, cumulative = false }: {
  actualRows: TRPlanRow[]; planRows: GroupRow[]; periodLabel: string; fiscalYear: number; expenseIncluded: boolean; comparisonMonths?: number; cumulative?: boolean;
}) {
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<DetailStatus | "all">("all");
  const [showAll, setShowAll] = useState(false);
  const categories = useMemo(() => calculateExpenseDetails(actualRows, planRows, comparisonMonths).sort(compare), [actualRows, planRows, comparisonMonths]);
  const headingId = cumulative ? "cumulative-detail-heading" : "detailed-risk-heading";
  const activeCategory = categories.find(c => c.category === category);
  const accountRows = (activeCategory ? activeCategory.accounts : categories.flatMap(c => c.accounts)).slice().sort(compare);
  const q = normalizeRiskKey(query).toLowerCase();
  const accounts = accountRows.filter(a => (status === "all" || a.status === status) && (!q || [a.category, a.code, a.name].join(" ").toLowerCase().includes(q)));
  const allAccounts = categories.flatMap(c => c.accounts);
  const displayedAccounts = showAll ? accounts : accounts.slice(0, 25);
  return <section className="glass-card space-y-5 p-4 sm:p-6" aria-labelledby={headingId}>
    <div className="flex items-start gap-3">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-700"><ChartNoAxesCombined className="size-6" /></span>
      <div>
        <h2 id={headingId} className="text-lg font-bold tracking-tight">{cumulative ? "ความเสี่ยงรายหมวดและรายบัญชีตามแผนสะสม" : "ระบบวิเคราะห์ความเสี่ยงรายหมวดและรายบัญชี"}</h2>
        <p className="text-xs text-muted-foreground leading-relaxed">ปีงบประมาณ {fiscalYear} · {periodLabel} · {cumulative ? `ยอดจริงสะสมเทียบแผนรายปี × ${comparisonMonths}/12 (เกณฑ์ประมาณการ)` : "รายจ่ายจริงตามตัวกรอง Dashboard เทียบแผนรายจ่ายทั้งปี (ไม่ใช่แผนรายเดือน)"}</p>
      </div>
    </div>
    {!expenseIncluded ? <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700">ตัวกรองเลือกเฉพาะรายรับ กรุณาเลือกประเภทรายจ่ายหรือทุกประเภทเพื่อวิเคราะห์</p> : <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {statuses.map(s => <button key={s} type="button" aria-pressed={status === s} onClick={() => {setCategory(""); setStatus(status === s ? "all" : s); setShowAll(false);}} className={cn("rounded-xl border border-black/5 p-3 text-left transition hover:shadow-sm", styles[s].badge, status === s && "ring-2 ring-offset-2 ring-slate-500")}>
          <span className="block text-xs font-semibold">{riskLabel(s, cumulative)}</span><span className="text-2xl font-bold tabular-nums">{allAccounts.filter(a => a.status === s).length}</span><span className="ml-1 text-xs">รายการ</span>
        </button>)}
      </div>
      <div className="grid min-w-0 gap-5 xl:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-black/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold">รายจ่ายจำแนกรายหมวด ({categories.length})</h3>
            <button type="button" className="text-xs font-semibold text-primary underline" onClick={() => {setCategory(""); setStatus("all"); setShowAll(false);}}>ดูทุกหมวด</button>
          </div>
          <div className="my-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            <span>เขียว: ต่ำกว่า 90%</span><span>เหลือง: 90–100%</span><span>แดง: สูงกว่า 100%</span><span>สเกล 0–120%+</span>
          </div>
          <div className="max-h-[400px] space-y-2 overflow-y-auto pr-1">
            {categories.map(c => <button key={c.category} type="button" aria-pressed={activeCategory?.category === c.category} onClick={() => {setCategory(activeCategory?.category === c.category ? "" : c.category); setStatus("all"); setQuery(""); setShowAll(false);}} className={cn("block w-full rounded-lg border p-3 text-left transition hover:border-indigo-300", activeCategory?.category === c.category ? "border-indigo-400 bg-indigo-50" : "border-transparent bg-slate-50/70")}>
              <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                <span className="min-w-0 flex-1 basis-36 break-words text-sm font-semibold">{c.category}</span>
                <div className="flex shrink-0 items-center gap-2"><span className="text-sm font-bold tabular-nums">{percentage(c)}</span><Status status={c.status} cumulative={cumulative}/><ChevronRight className="size-4 text-muted-foreground" /></div>
              </div>
              <Meter item={c}/>
              <div className="mt-2 flex flex-wrap justify-between gap-x-3 text-[11px] text-muted-foreground">
                <span>จริง {money(c.actual)} บาท</span><span>{cumulative ? "เกณฑ์ประมาณการ" : "แผน"} {money(c.plan)} บาท</span>
                {c.accounts.some(a => a.status === "critical" || a.status === "unplanned" || a.status === "warning") && <span className="text-amber-800">มีบัญชีที่ต้องเฝ้าระวัง/ตรวจสอบ {c.accounts.filter(a => ["critical", "unplanned", "warning"].includes(a.status)).length} รายการ</span>}
              </div>
            </button>)}
            {categories.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">ไม่พบหมวดรายจ่ายที่ตรงกับตัวกรอง</p>}
          </div>
        </div>
        <div className="@container/risk-accounts min-w-0 rounded-xl border border-black/10 p-4">
          <h3 className="font-bold [overflow-wrap:anywhere]">รายการบัญชี · {activeCategory?.category ?? "ทุกหมวด"}</h3>
          <div className="my-3 flex flex-wrap gap-2">
            <label className="glass-input flex min-w-[160px] flex-1 items-center gap-2 px-3 py-2"><Search className="size-4 text-muted-foreground" /><input aria-label="ค้นหาบัญชีความเสี่ยง" placeholder="รหัสหรือชื่อบัญชี..." className="min-w-0 w-full bg-transparent text-sm outline-none" value={query} onChange={e => {setQuery(e.target.value); setShowAll(false);}} /></label>
            <select aria-label="กรองสถานะความเสี่ยง" className="glass-input max-w-full px-2 py-2 text-sm" value={status} onChange={e => {setStatus(e.target.value as DetailStatus | "all"); setShowAll(false);}}><option value="all">ทุกสถานะ</option>{statuses.map(s => <option key={s} value={s}>{riskLabel(s, cumulative)}</option>)}</select>
          </div>
          <p className="mb-2 text-xs text-muted-foreground">พบ {accounts.length} รายการ · เรียงตามระดับความเสี่ยง</p>
          {/* Use the actual panel width, not the viewport width. The 4-column
              table is only displayed when all amounts and badges can fit. */}
          <div className="max-h-[400px] min-w-0 overflow-y-auto">
            <table className="hidden w-full table-fixed border-collapse text-left text-xs @min-[620px]/risk-accounts:table">
              <colgroup><col className="w-[40%]" /><col className="w-[21%]" /><col className="w-[21%]" /><col className="w-[18%]" /></colgroup>
              <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700">
                <tr>
                  <th scope="col" className="p-2 [overflow-wrap:anywhere]">รหัส / รายการบัญชี</th>
                  <th scope="col" className="p-2 text-right">{cumulative ? "เกณฑ์ (บาท)" : "แผน (บาท)"}</th>
                  <th scope="col" className="p-2 text-right">จริง (บาท)</th>
                  <th scope="col" className="p-2 text-right">% / สถานะ</th>
                </tr>
              </thead>
              <tbody>{displayedAccounts.map(a => (
                <tr key={a.key} className="border-b border-black/5 align-top">
                  <td className="p-2"><AccountIdentity account={a} showCategory={!activeCategory} /></td>
                  <td className="p-2 text-right tabular-nums [overflow-wrap:anywhere]">{money(a.plan)}</td>
                  <td className="p-2 text-right tabular-nums [overflow-wrap:anywhere]">{money(a.actual)}</td>
                  <td className="p-2 text-right"><span className="mb-1 block font-semibold tabular-nums [overflow-wrap:anywhere]">{percentage(a)}</span><Status status={a.status} cumulative={cumulative}/></td>
                </tr>
              ))}</tbody>
            </table>
            <ul aria-label="รายการบัญชีความเสี่ยง" className="space-y-2 @min-[620px]/risk-accounts:hidden">
              {displayedAccounts.map(a => (
                <li key={a.key} className="min-w-0 rounded-lg border border-black/10 bg-slate-50/60 p-3 text-xs">
                  <AccountIdentity account={a} showCategory={!activeCategory} />
                  <dl className="mt-3 grid min-w-0 grid-cols-2 gap-3 border-t border-black/10 pt-2 @min-[410px]/risk-accounts:grid-cols-3">
                    <div className="min-w-0">
                      <dt className="text-muted-foreground">{cumulative ? "เกณฑ์ (บาท)" : "แผน (บาท)"}</dt>
                      <dd className="mt-1 font-semibold tabular-nums [overflow-wrap:anywhere]">{money(a.plan)}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-muted-foreground">จริง (บาท)</dt>
                      <dd className="mt-1 font-semibold tabular-nums [overflow-wrap:anywhere]">{money(a.actual)}</dd>
                    </div>
                    <div className="col-span-2 min-w-0 @min-[410px]/risk-accounts:col-span-1">
                      <dt className="text-muted-foreground">% / สถานะ</dt>
                      <dd className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5"><span className="font-semibold tabular-nums [overflow-wrap:anywhere]">{percentage(a)}</span><Status status={a.status} cumulative={cumulative}/></dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
            {!accounts.length && <p className="py-6 text-center text-sm text-muted-foreground">ไม่พบรายการบัญชี</p>}
          </div>
          {accounts.length > 25 && <button type="button" className="mt-3 text-sm font-semibold text-primary underline" onClick={() => setShowAll(!showAll)}>{showAll ? "แสดง 25 รายการแรก" : `แสดงทั้งหมด ${accounts.length} รายการ`}</button>}
        </div>
      </div>
      <p className="border-t border-black/5 pt-3 text-xs leading-relaxed text-muted-foreground">ฐานแผน: group คอลัมน์ F เฉพาะลำดับมากกว่า 0 {cumulative && `· เฉลี่ยสะสม ${comparisonMonths}/12 ของแผนรายปี`} · จับคู่ตามหมวด รหัส และชื่อบัญชี · “ตรวจสอบแผน” หมายถึงมีรายจ่ายแต่ไม่มีวงเงินหรือไม่พบแผนที่ตรงกัน · ช่องว่าง/ข้อมูลไม่ถูกต้องไม่ถือเป็นศูนย์หรือปกติ · การประเมินนี้ไม่ใช่สถานะการส่งอีเมล Grafana</p>
    </>}
  </section>;
}

export function AnnualForecastPanel({ actualRows, planRows, fiscalYear }: { actualRows: TRPlanRow[]; planRows: GroupRow[]; fiscalYear: number }) {
  const today = useMemo(() => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Bangkok", year: "numeric", month: "numeric" }).formatToParts(new Date());
    return { year: Number(parts.find(p => p.type === "year")?.value), month: Number(parts.find(p => p.type === "month")?.value) };
  }, []);
  const forecast = useMemo(() => calculateAnnualForecast(actualRows, planRows, fiscalYear, today), [actualRows, planRows, fiscalYear, today]);
  const balance = forecast.income !== null && forecast.expense !== null ? forecast.income - forecast.expense : null;
  return <section className="glass-card space-y-4 p-4 sm:p-6" aria-labelledby="annual-forecast-heading">
    <div className="flex items-start gap-3"><span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-700"><TrendingUp className="size-6" /></span><div>
      <h2 id="annual-forecast-heading" className="text-lg font-bold tracking-tight">{forecast.elapsedMonths === 12 ? "ผลสะสมสิ้นปีงบประมาณ" : "ระบบประมาณการรายรับ–รายจ่าย ณ สิ้นปีงบประมาณ"}</h2>
      <p className="text-xs text-muted-foreground">ปีงบประมาณ {fiscalYear} · ใช้ข้อมูลทั้งโรงพยาบาล ไม่เปลี่ยนตามตัวกรอง Dashboard · {forecast.months.filter(m => m.income !== null && m.expense !== null).length}/{forecast.elapsedMonths} เดือนที่ผ่านพ้น</p>
    </div></div>
    {forecast.reason ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">ยังไม่สามารถประมาณการได้: {forecast.reason}</div> : <div className="grid gap-3 sm:grid-cols-3">
      {[{label:"รายรับ", value:forecast.income, plan:forecast.incomePlan, type:"income"},{label:"รายจ่าย",value:forecast.expense,plan:forecast.expensePlan,type:"expense"},{label:"ส่วนต่างรายรับ–รายจ่าย",value:balance,plan:null,type:"balance"}].map(card => {
        const breach = card.value !== null && (card.type === "balance" ? card.value < 0 : card.plan !== null && card.plan > 0 && (card.type === "expense" ? card.value > card.plan : card.value < card.plan));
        return <article key={card.type} className={cn("rounded-xl border p-4", breach ? "border-amber-200 bg-amber-50" : "border-blue-100 bg-blue-50/60")}><h3 className="text-sm font-semibold">{forecast.elapsedMonths === 12 ? "ยอดจริง " : "ประมาณการ "}{card.label}</h3><p className="my-2 break-words text-xl font-bold tabular-nums">{money(card.value)} <span className="text-xs">บาท</span></p>{card.plan !== null && <p className="text-xs text-muted-foreground">แผน {money(card.plan)} บาท</p>}{breach && <p className="mt-2 text-xs font-semibold text-amber-900">{card.type === "income" ? "ต่ำกว่าแผนรายรับ" : card.type === "expense" ? "สูงกว่าแผนรายจ่าย" : "รายจ่ายสูงกว่ารายรับ"}</p>}</article>;
      })}
    </div>}
    {forecast.months.length > 0 && <details className="rounded-lg border border-black/10 px-3 py-2"><summary className="cursor-pointer text-sm font-semibold">ตรวจสอบข้อมูลรายเดือนที่ใช้คำนวณ</summary><div className="mt-2 overflow-x-auto"><table className="w-full text-xs"><thead><tr className="text-muted-foreground"><th className="p-2 text-left">เดือน</th><th className="p-2 text-right">รายรับ (บาท)</th><th className="p-2 text-right">รายจ่าย (บาท)</th></tr></thead><tbody>{forecast.months.map(m => <tr key={m.year + "-" + m.month} className="border-t border-black/5"><td className="p-2">{getThaiMonthShort(m.month)} {m.year + 543}</td><td className="p-2 text-right tabular-nums">{money(m.income)}</td><td className="p-2 text-right tabular-nums">{money(m.expense)}</td></tr>)}</tbody></table></div></details>}
    <p className="text-xs leading-relaxed text-muted-foreground">วิธีประมาณการเบื้องต้น: ผลรวมเดือนที่ผ่านพ้นตามปฏิทิน ÷ จำนวนเดือน × 12 (อย่างน้อย 2 เดือนและข้อมูลครบต่อเนื่อง) ไม่รวมเดือนปัจจุบัน · ยังไม่ได้ยืนยันการปิดบัญชีแต่ละเดือน ไม่ปรับฤดูกาล ภาระผูกพัน หรือเหตุการณ์พิเศษ จึงไม่ใช่ผลพยากรณ์ที่ผ่านการทดสอบความแม่นยำหรือวงเงินสดคงเหลือ</p>
  </section>;
}
