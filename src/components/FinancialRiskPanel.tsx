import { AlertCircle, AlertTriangle, CalendarDays, CheckCircle2, CircleDollarSign, MinusCircle, ShieldCheck } from "lucide-react";
import { type FinancialRisk, type PeriodRisk, type RiskRule, type RiskState } from "@/data/financialRisk";
import { formatCurrencyFull } from "@/lib/format";
import { cn } from "@/lib/utils";

interface FinancialRiskPanelProps {
  fiscalYear: number;
  risk: FinancialRisk;
}

const ruleLabels: Record<RiskRule["id"], { title: string; condition: string; unit: "%" | "บาท" }> = {
  balance: { title: "ส่วนต่างรายรับ–รายจ่ายสะสม", condition: "วิกฤตเมื่อส่วนต่างต่ำกว่า 0 บาท", unit: "บาท" },
  expense_ratio: { title: "สัดส่วนรายจ่ายต่อรายรับ", condition: "เฝ้าระวังเมื่อสูงกว่า 85%", unit: "%" },
  expense_plan_warning: { title: "การใช้จ่ายถึงเกณฑ์เฝ้าระวัง", condition: "เฝ้าระวังเมื่ออยู่ในช่วง 90–100%", unit: "%" },
  expense_plan_critical: { title: "การใช้จ่ายเกินแผนประจำปี", condition: "วิกฤตเมื่อสูงกว่า 100%", unit: "%" },
};

const stateStyles = {
  normal: { label: "ปกติ", wrap: "border-emerald-200 bg-emerald-50/60", badge: "bg-emerald-100 text-emerald-800", number: "text-emerald-800", Icon: CheckCircle2 },
  warning: { label: "เฝ้าระวัง", wrap: "border-amber-200 bg-amber-50", badge: "bg-amber-100 text-amber-900", number: "text-amber-900", Icon: AlertTriangle },
  critical: { label: "วิกฤต", wrap: "border-red-200 bg-red-50", badge: "bg-red-100 text-red-800", number: "text-red-800", Icon: AlertCircle },
  unavailable: { label: "ข้อมูลไม่เพียงพอ", wrap: "border-slate-200 bg-slate-50", badge: "bg-slate-200 text-slate-700", number: "text-slate-600", Icon: MinusCircle },
  outOfBand: { label: "เกินช่วงเฝ้าระวัง", wrap: "border-slate-200 bg-slate-50", badge: "bg-slate-200 text-slate-700", number: "text-slate-800", Icon: AlertCircle },
} satisfies Record<RiskState, { label: string; wrap: string; badge: string; number: string; Icon: typeof CheckCircle2 }>;

function RuleCard({ rule, titleOverride }: { rule: RiskRule; titleOverride?: string }) {
  const { title, condition, unit } = ruleLabels[rule.id];
  const style = stateStyles[rule.state];
  const Icon = style.Icon;
  return (
    <article data-risk-rule={rule.id} data-risk-state={rule.state} className={cn("flex min-w-0 flex-col justify-between gap-3 rounded-xl border p-4 sm:p-5", style.wrap)}>
      <div className="flex min-w-0 items-start gap-2">
        <Icon className={cn("mt-0.5 size-5 shrink-0", style.number)} aria-hidden="true" />
        <h3 className="text-sm font-bold leading-snug text-foreground">{titleOverride ?? title}</h3>
      </div>
      <div>
        <p className={cn("break-words text-xl font-bold tabular-nums sm:text-2xl", style.number)}>
          {rule.value === null
            ? "—"
            : unit === "บาท" ? formatCurrencyFull(rule.value) : `${rule.value.toFixed(2)}%`}
        </p>
        {unit === "บาท" && <span className="text-xs text-muted-foreground">บาท</span>}
      </div>
      <div>
        <p className="text-xs leading-relaxed text-muted-foreground">{condition}</p>
        <span className={cn("mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold", style.badge)}>
          <Icon className="size-3.5 shrink-0" aria-hidden="true" />
          {style.label}
        </span>
        {rule.state === "outOfBand" && <p className="mt-1.5 text-xs text-slate-600">ตรวจสอบกฎวิกฤต &gt; 100%</p>}
      </div>
    </article>
  );
}

export function FinancialRiskPanel({ fiscalYear, risk }: FinancialRiskPanelProps) {
  const firing = risk.rules.filter((r) => r.state === "critical" || r.state === "warning").length;
  const unavailable = risk.rules.filter((r) => r.state === "unavailable").length;
  const severity = risk.rules.some((r) => r.state === "critical") ? "critical"
    : risk.rules.some((r) => r.state === "warning") ? "warning"
    : unavailable ? "unavailable" : "normal";
  const summary = firing
    ? `เข้าเกณฑ์แจ้งเตือน ${firing} จาก 4 กฎ${unavailable ? ` · ประเมินไม่ได้ ${unavailable} กฎ` : ""}`
    : unavailable ? `ประเมินไม่ได้ ${unavailable} จาก 4 กฎ` : "ไม่เข้าเกณฑ์แจ้งเตือนทั้ง 4 กฎ";
  return (
    <section className="glass-card space-y-4 p-4 sm:p-6" aria-labelledby="financial-risk-heading">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-700">
            <ShieldCheck className="size-6" aria-hidden="true" />
          </span>
          <div>
            <h2 id="financial-risk-heading" className="text-lg font-bold tracking-tight text-foreground">ระบบเฝ้าระวังความเสี่ยงทางการเงิน (สะสมประจำปี)</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              ปีงบประมาณ {fiscalYear} · ยอดสะสมทั้งปีจากข้อมูลที่บันทึก · ไม่เปลี่ยนตามตัวกรองรายเดือนหรือหมวดบัญชี
            </p>
          </div>
        </div>
        <span aria-live="polite" className={cn("self-start rounded-full px-3 py-1.5 text-xs font-semibold", stateStyles[severity].badge)}>
          {summary}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {risk.rules.map((rule) => <RuleCard key={rule.id} rule={rule} />)}
      </div>

      <div className="flex flex-col gap-2 border-t border-black/5 pt-3 text-xs leading-relaxed text-muted-foreground sm:flex-row sm:items-start sm:justify-between">
        <p className="flex items-start gap-1.5">
          <CircleDollarSign className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>แผนรายจ่ายรวมที่ใช้คำนวณ: {risk.expensePlanTotal === null ? "ไม่พบข้อมูล" : `${formatCurrencyFull(risk.expensePlanTotal)} บาท`} (ชีต group คอลัมน์ F เฉพาะลำดับมากกว่า 0{fiscalYear === 2570 ? " รวมภาระผูกพันรอบแรก" : ""})</span>
        </p>
        <p className="sm:max-w-md sm:text-right">เกณฑ์เฝ้าระวังภายใน คำนวณจากข้อมูลที่ซิงก์ล่าสุด ไม่ใช่สถานะ Alert/การส่งอีเมลจาก Grafana</p>
      </div>
    </section>
  );
}

interface PeriodFinancialRiskPanelProps {
  risk: PeriodRisk;
  periodLabel: string;
  monthsExpected: number;
  monthsComplete: number;
}

export function PeriodFinancialRiskPanel({ risk, periodLabel, monthsExpected, monthsComplete }: PeriodFinancialRiskPanelProps) {
  const incomplete = monthsComplete < monthsExpected;
  // Avoid reporting a normal period where one or more months lack usable data.
  // Observed threshold breaches are still shown, but marked as provisional.
  const rules = risk.rules.map(rule => incomplete && rule.state === "normal"
    ? { ...rule, state: "unavailable" as const } : rule);
  const firing = rules.filter(rule => rule.state === "warning" || rule.state === "critical").length;
  const unavailable = rules.some(rule => rule.state === "unavailable");
  const severity = rules.some(rule => rule.state === "critical") ? "critical"
    : firing ? "warning" : unavailable || incomplete ? "unavailable" : "normal";
  const summary = incomplete
    ? firing ? `ข้อมูลไม่ครบ · พบความเสี่ยง ${firing} เกณฑ์จากยอดที่บันทึก` : "ข้อมูลช่วงเวลาไม่ครบ"
    : firing ? `พบความเสี่ยง ${firing} จาก 2 เกณฑ์${unavailable ? " · บางเกณฑ์ประเมินไม่ได้" : ""}`
    : unavailable ? "ข้อมูลไม่เพียงพอต่อการประเมิน" : "ไม่เข้าเกณฑ์เฝ้าระวังทั้ง 2 ข้อ";
  return (
    <section className="glass-card space-y-4 p-4 sm:p-6" aria-labelledby="period-risk-heading">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-700">
            <CalendarDays className="size-6" aria-hidden="true" />
          </span>
          <div>
            <h2 id="period-risk-heading" className="text-lg font-bold tracking-tight text-foreground">ความเสี่ยงทางการเงินตามช่วงเวลาที่เลือก</h2>
            <p className="mt-0.5 text-sm font-semibold text-blue-800">{periodLabel}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">ยอดจริงของโรงพยาบาลทุกบัญชี ไม่เปลี่ยนตามตัวกรองประเภทหรือหมวด/รหัสบัญชี</p>
          </div>
        </div>
        <span aria-live="polite" className={cn("self-start rounded-full px-3 py-1.5 text-xs font-semibold", stateStyles[severity].badge)}>{summary}</span>
      </div>
      {incomplete && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">พบข้อมูลรายรับและรายจ่ายที่ประเมินได้ {monthsComplete} จาก {monthsExpected} เดือน ผลสะท้อนเฉพาะข้อมูลที่บันทึก ยังสรุปว่าปกติทั้งช่วงไม่ได้</p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {rules.map(rule => <RuleCard key={rule.id} rule={rule} titleOverride={rule.id === "balance" ? "ส่วนต่างรายรับ–รายจ่ายตามช่วงเวลา" : "สัดส่วนรายจ่ายต่อรายรับตามช่วงเวลา"} />)}
      </div>
      <p className="border-t border-black/5 pt-3 text-xs leading-relaxed text-muted-foreground">เกณฑ์เฝ้าระวังภายในตามช่วงเวลาบนเว็บไซต์เท่านั้น · ไม่ส่งอีเมลจาก Grafana</p>
    </section>
  );
}
