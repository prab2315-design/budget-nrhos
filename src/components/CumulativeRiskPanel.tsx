import { useMemo, useState } from "react";
import { CalendarRange, ChevronDown } from "lucide-react";
import type { GroupRow, TRPlanRow } from "@/data/sheets";
import { calculateCumulativeRisk, getFiscalMonthIndex, type CumulativeMetric, type CumulativeStatus } from "@/data/cumulativeRisk";
import { formatCurrencyFull } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DetailedFinancialRisk } from "./DetailedFinancialRisk";

const style: Record<CumulativeStatus, string> = {
  normal: "bg-emerald-100 text-emerald-800",
  warning: "bg-amber-100 text-amber-900",
  critical: "bg-red-100 text-red-800",
  unplanned: "bg-red-100 text-red-800",
  unavailable: "bg-slate-100 text-slate-700",
};
function statusText(status: CumulativeStatus, type: "income" | "expense") {
  if (status === "unavailable") return "ประเมินไม่ได้";
  if (status === "unplanned") return "ไม่มีวงเงินแผน";
  if (status === "warning") return "เฝ้าระวัง";
  if (status === "critical") return type === "income" ? "รายรับต่ำกว่าเกณฑ์" : "รายจ่ายสูงกว่าเกณฑ์";
  return "อยู่ในเกณฑ์";
}
const money = (v: number | null) => v === null ? "—" : formatCurrencyFull(v);
function percent(metric: CumulativeMetric, type: "income" | "expense") {
  if (metric.ratio === null) return "—";
  const value = metric.ratio.toFixed(2);
  if (value === "90.00" && (type === "income" ? metric.status === "critical" : metric.status === "normal")) return "< 90.00%";
  if (value === "100.00" && type === "income" && metric.status === "warning") return "< 100.00%";
  if (value === "100.00" && type === "expense" && metric.status === "critical") return "> 100.00%";
  return value + "%";
}
function Badge({ metric, type }: { metric: CumulativeMetric; type: "income" | "expense" }) {
  return <span className={cn("inline-block max-w-full rounded-full px-2.5 py-1 text-center text-xs font-semibold [overflow-wrap:anywhere]", style[metric.status])}>{statusText(metric.status, type)}</span>;
}
function MetricCard({ metric, type }: { metric: CumulativeMetric; type: "income" | "expense" }) {
  const color = metric.status === "normal" ? "text-emerald-800" : metric.status === "warning" ? "text-amber-800" : metric.status === "unavailable" ? "text-slate-600" : "text-red-800";
  return <article className="min-w-0 rounded-2xl border border-black/10 bg-white/70 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-bold">{type === "income" ? "รายรับสะสม" : "รายจ่ายสะสม"}</h3>
      <Badge type={type} metric={metric}/>
    </div>
    <div className="my-3">
      <p className={cn("text-3xl font-bold tabular-nums [overflow-wrap:anywhere]", color)}>{percent(metric, type)}</p>
      <p className="mt-1 text-xs text-muted-foreground">ยอดจริงเทียบเกณฑ์ประมาณการสะสม</p>
    </div>
    <dl className="grid min-w-0 grid-cols-1 gap-3 rounded-xl bg-slate-50/80 p-3 sm:grid-cols-2">
      {[{label:"เกณฑ์ประมาณการสะสม (บาท)",value:metric.plan},{label:"ยอดจริงสะสม (บาท)",value:metric.actual},
        {label:"ส่วนต่างจริง − เกณฑ์ (บาท)",value:metric.variance},{label:"แผนประจำปี (บาท)",value:metric.annualPlan}].map(({ label, value }) => <div key={label} className="min-w-0">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="mt-1 font-semibold tabular-nums [overflow-wrap:anywhere]">{money(value)}</dd>
      </div>)}
    </dl>
    <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{type === "income" ? "อยู่ในเกณฑ์ ≥100% · เฝ้าระวัง 90%–ต่ำกว่า 100% · ต่ำกว่าเกณฑ์ <90%" : "อยู่ในเกณฑ์ <90% · เฝ้าระวัง 90–100% · สูงกว่าเกณฑ์ >100%"}</p>
  </article>;
}
export function CumulativeRiskPanel({ fiscalYear, actualRows, planRows }: { fiscalYear: number; actualRows: TRPlanRow[]; planRows: GroupRow[] }) {
  const today = useMemo(() => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Bangkok", year: "numeric", month: "numeric" }).formatToParts(new Date());
    return { year: Number(parts.find(p => p.type === "year")?.value), month: Number(parts.find(p => p.type === "month")?.value) };
  }, []);
  const result = useMemo(() => calculateCumulativeRisk(actualRows, planRows, fiscalYear, today), [actualRows, planRows, fiscalYear, today]);
  const [selected, setSelected] = useState<number | null>(null);
  const index = selected ?? (result.latestComplete || result.elapsedMonths);
  const month = result.months[index - 1];
  const prefix = useMemo(() => actualRows.filter(row => {
    const n = getFiscalMonthIndex(row.เดือน, fiscalYear);
    return n > 0 && n <= index;
  }), [actualRows, fiscalYear, index]);
  return <section className="glass-card min-w-0 space-y-4 p-4 sm:p-6" aria-labelledby="cumulative-risk-heading">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-1 basis-72 items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-teal-500/10 text-teal-800"><CalendarRange className="size-6" aria-hidden="true"/></span>
        <div className="min-w-0">
          <h2 id="cumulative-risk-heading" className="text-lg font-bold tracking-tight">วิเคราะห์ความเสี่ยงตามแผนสะสมรายเดือน</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">ปีงบประมาณ {fiscalYear} · เกณฑ์ประมาณการจากแผนประจำปี ÷ 12 × จำนวนเดือนสะสม · ระดับโรงพยาบาล ไม่ขึ้นกับตัวกรอง Dashboard</p>
        </div>
      </div>
      <label className="flex w-full min-w-0 flex-col gap-1 text-xs font-semibold sm:w-auto">
        เดือนสิ้นสุดการสะสม
        <select aria-label="เดือนสิ้นสุดการสะสม" className="glass-input w-full max-w-full px-3 py-2.5 text-sm" value={index} disabled={!result.elapsedMonths} onChange={e => setSelected(Number(e.target.value))}>
          {!result.elapsedMonths && <option value={0}>ยังไม่ถึงช่วงประเมิน</option>}
          {result.months.map(m => <option key={m.index} value={m.index} disabled={!m.elapsed}>{m.label}{!m.elapsed ? " (ยังไม่ผ่านพ้น)" : m.income.actual === null || m.expense.actual === null ? " (ข้อมูลไม่ครบ)" : ""}</option>)}
        </select>
      </label>
    </div>
    {month ? <>
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-teal-50 px-3 py-2 text-xs text-teal-900">
        <span className="font-semibold">ช่วงสะสม: ตุลาคม {fiscalYear - 1} – {month.label} ({index} เดือน)</span>
        <span>· เกณฑ์คิดเป็น {(index / 12 * 100).toFixed(2)}% ของแผนรายปี</span>
      </div>
      {(month.income.actual === null || month.expense.actual === null) && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">ข้อมูลจริงสะสมของรายรับหรือรายจ่ายไม่ครบต่อเนื่องหรือไม่ถูกต้อง จึงไม่แสดงยอดและสถานะของส่วนที่ประเมินไม่ได้</p>}
      <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        <MetricCard metric={month.income} type="income"/>
        <MetricCard metric={month.expense} type="expense"/>
      </div>
      <details className="group min-w-0 rounded-xl border border-black/10 p-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold">เปรียบเทียบยอดสะสมแต่ละเดือน<ChevronDown className="size-4 shrink-0 group-open:rotate-180" aria-hidden="true"/></summary>
        <div className="mt-3 space-y-2">
          <div className="hidden gap-3 px-3 text-xs font-semibold text-muted-foreground md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,2fr)]"><span>เดือนสิ้นสุด</span><span>รายรับสะสม</span><span>รายจ่ายสะสม</span></div>
          {result.months.filter(m => m.elapsed).map(m => <div key={m.index} className={cn("grid min-w-0 gap-3 rounded-lg border p-3 text-xs md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,2fr)]", m.index === index ? "border-teal-300 bg-teal-50/60" : "border-slate-100")}>
            <button type="button" onClick={() => setSelected(m.index)} aria-pressed={index === m.index} className="min-w-0 text-left font-bold text-teal-800 underline [overflow-wrap:anywhere]">{m.label}</button>
            {([{ type:"income", value:m.income, label:"รายรับ" },{ type:"expense", value:m.expense,label:"รายจ่าย" }] as const).map(({type,value,label}) => <div key={type} className="min-w-0 space-y-1">
              <span className="block font-semibold md:hidden">{label}</span>
              <p className="font-semibold tabular-nums [overflow-wrap:anywhere]">จริง {money(value.actual)} บาท</p>
              <p className="text-muted-foreground tabular-nums [overflow-wrap:anywhere]">เกณฑ์ {money(value.plan)} บาท</p>
              <div className="flex flex-wrap items-center gap-2"><span className="font-semibold tabular-nums">{percent(value, type)}</span><Badge metric={value} type={type}/></div>
            </div>)}
          </div>)}
        </div>
      </details>
      {month.expense.actual !== null && <details className="group min-w-0 rounded-xl border border-black/10 p-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold">เจาะลึกความเสี่ยงรายหมวดและรายบัญชีตามเกณฑ์สะสม<ChevronDown className="size-4 shrink-0 group-open:rotate-180" aria-hidden="true"/></summary>
        <div className="mt-3 min-w-0"><DetailedFinancialRisk key={"cumulative-" + fiscalYear + "-" + index} fiscalYear={fiscalYear} periodLabel={"สะสมถึง " + month.label} actualRows={prefix} planRows={planRows} expenseIncluded comparisonMonths={index} cumulative/></div>
      </details>}
    </> : <p className="rounded-lg bg-slate-50 p-3 text-sm text-muted-foreground">ยังไม่มีเดือนที่ผ่านพ้นตามปฏิทินในปีงบประมาณที่เลือก</p>}
    <p className="border-t border-black/5 pt-3 text-xs leading-relaxed text-muted-foreground">เกณฑ์ประมาณการเฉลี่ยเท่ากันทุกเดือน ไม่ใช่แผนจัดสรรรายเดือนที่ได้รับอนุมัติ และไม่สะท้อนฤดูกาล ภาระผูกพัน หรือกำหนดการจ่ายจริง · ใช้เฉพาะเดือนที่ผ่านพ้นตามปฏิทิน โดยยังไม่ได้ยืนยันการปิดบัญชี · สถานะนี้เป็นเกณฑ์วิเคราะห์เพิ่มเติม ไม่ใช่สถานะแจ้งเตือน Grafana</p>
  </section>;
}
