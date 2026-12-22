import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Link, useLocation } from "react-router";
import {
  RefreshCw,
  FileDown,
  Search,
  ChevronDown,
  X,
  Clock,
  FileText,
  CalendarDays,
  Printer,
  LayoutDashboard,
  ChartNoAxesCombined,
  ShieldCheck,
  ListTree,
  CalendarRange,
  TrendingUp,
  Activity,
  Grid3X3,
  TableProperties,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
} from "lucide-react";
import jsPDF from "jspdf";
import autoTable, { type CellHookData } from "jspdf-autotable";

import { fetchAllData, AVAILABLE_FISCAL_YEARS, type SheetData, type TRPlanRow } from "@/data/sheets";
import { calculatePeriodRisk } from "@/data/financialRisk";
import { normalizeRiskKey } from "@/data/detailedRisk";
import { ensureThaiFont } from "@/lib/pdfFont";
import { buildTableCsv, createTablePdf, resolveTableMonth, scopeTableRowsByMonth, tableExportFilename } from "@/lib/tableExport";
import {
  getThaiMonth,
  getThaiMonthShort,
  toBuddhistYear,
  monthYearKey,
  parseThaiMonth,
  formatCurrencyFull,
} from "@/lib/format";
import { cn } from "@/lib/utils";

import { MultiSelectFilter } from "@/components/MultiSelectFilter";
import { QuarterFilter, quarterRanges } from "@/components/QuarterFilter";
import { SummaryCards } from "@/components/SummaryCards";
import { FinancialRiskPanel, PeriodFinancialRiskPanel } from "@/components/FinancialRiskPanel";
import { DetailedFinancialRisk, AnnualForecastPanel } from "@/components/DetailedFinancialRisk";
import { CumulativeRiskPanel } from "@/components/CumulativeRiskPanel";
import { FinancialAnomalyPanel } from "@/components/FinancialAnomalyPanel";
import { FinancialHeatmapPanel } from "@/components/FinancialHeatmapPanel";
import { BarChartVertical } from "@/components/BarChartVertical";
import { PlanActualComparison } from "@/components/PlanActualComparison";
import { RevenueBreakdown, type RevenueBreakdownRow } from "@/components/RevenueBreakdown";
import { ExpenseBreakdown, type ExpenseBreakdownRow } from "@/components/ExpenseBreakdown";
import { downloadMonthlyReport, fiscalMonths, hasMonthlyActuals } from "@/lib/monthlyReport";
import { toast } from "sonner";

/* ─── helpers ──────────────────────────────────────────────── */

function parseMonthYear(str: string): { month: number; year: number } {
  const parts = str.trim().split(/\s+/);
  const month = parseThaiMonth(parts[0] ?? "");
  let year = parseInt(parts[1] ?? "", 10);
  if (!isNaN(year) && year > 2300) year -= 543;
  return { month, year };
}

function isInDateRange(
  row: TRPlanRow,
  sm: number,
  sy: number,
  em: number,
  ey: number,
): boolean {
  const { month, year } = parseMonthYear(row.เดือน);
  if (!month) return true;
  const key = monthYearKey(year, month);
  return key >= monthYearKey(sy, sm) && key <= monthYearKey(ey, em);
}

/* ─── filter column definitions ────────────────────────────── */

const FILTER_COLS = [
  { key: "ประเภท", label: "ประเภท" },
  { key: "เดือน", label: "รายเดือน" },
  { key: "หมวด", label: "หมวด" },
  { key: "รหัสบัญชี", label: "รหัสบัญชี" },
  { key: "รายการบัญชี", label: "รายการบัญชี" },
] as const;

// Columns whose filter options are scoped by the selected ประเภท (รายรับ/รายจ่าย)
const TYPE_SCOPED_COLS = ["หมวด", "รายการบัญชี"];
// รหัสบัญชี options are scoped by the selected หมวด (cascade: ประเภท → หมวด → รหัสบัญชี)

const MONTHS_PER_FY = 12;

/* ─── pivot table row (บันทึกรายการ shown as a month matrix) ── */

interface PivotRow {
  หมวด: string;
  รหัสบัญชี: string;
  รายการบัญชี: string;
  ประเภท: string;
  values: Map<string, number>; // monthYearKey -> sum of ยอดจริง
  total: number; // sum across all months
  plan: number; // annual plan (แผนปี 2569) for this รหัสบัญชี + รายการบัญชี
}

/* ─── Selectable table search ──────────────────────────────── */

function normalizeTableSearch(value: string) {
  return value.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
}

function TableSearch({
  value,
  onChange,
  rows,
}: {
  value: string;
  onChange: (value: string) => void;
  rows: PivotRow[];
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);

  const options = useMemo(() => {
    const categories = [...new Set(rows.map((r) => r.หมวด).filter(Boolean))];
    return [
      ...categories.map((category) => ({
        id: "category:" + category,
        query: category,
        label: category,
        detail: "หมวดบัญชี",
      })),
      ...rows.map((r) => ({
        id: "account:" + r.รหัสบัญชี + "||" + r.รายการบัญชี,
        query: [r.รหัสบัญชี, r.รายการบัญชี].filter(Boolean).join(" "),
        label: r.รายการบัญชี || r.รหัสบัญชี,
        detail: [r.รหัสบัญชี, r.หมวด].filter(Boolean).join(" · "),
      })),
    ];
  }, [rows]);

  const select = (query: string) => {
    onChange(query);
    setOpen(false);
    setActiveIndex(-1);
  };

  useEffect(() => {
    if (open && activeIndex >= 0) {
      document.getElementById("table-search-option-" + activeIndex)?.scrollIntoView({ block: "nearest" });
    }
  }, [open, activeIndex]);

  return (
    <div
      className="relative z-20 w-full min-w-0 sm:w-auto sm:flex-1 sm:min-w-44 @min-[740px]:min-w-0"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setOpen(false);
          setActiveIndex(-1);
        }
      }}
    >
      <div className="glass-input flex h-10 min-w-0 items-center gap-1.5 px-2.5 focus-within:ring-2 focus-within:ring-primary/30">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="ค้นหาและเลือกรายการบัญชี"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls="table-search-options"
          aria-activedescendant={open && activeIndex >= 0 && activeIndex < options.length ? "table-search-option-" + activeIndex : undefined}
          autoComplete="off"
          placeholder="ค้นหารายการ..."
          value={value}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setActiveIndex(-1);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") {
              setOpen(false);
              setActiveIndex(-1);
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setOpen(true);
              if (options.length) {
                setActiveIndex((i) =>
                  e.key === "ArrowDown"
                    ? Math.min(i + 1, options.length - 1)
                    : i <= 0 ? options.length - 1 : i - 1,
                );
              }
            } else if (e.key === "Enter" && open) {
              e.preventDefault();
              if (activeIndex >= 0 && options[activeIndex]) {
                select(options[activeIndex].query);
              } else {
                setOpen(false);
              }
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        {value && (
          <button
            type="button"
            aria-label="ล้างการค้นหารายการ"
            title="ล้างการค้นหา"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange("");
              setActiveIndex(-1);
              setOpen(true);
              inputRef.current?.focus();
            }}
            className="shrink-0 rounded p-1 text-muted-foreground hover:bg-black/10"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          aria-label={open ? "ปิดรายการแนะนำ" : "เปิดรายการแนะนำ"}
          aria-expanded={open}
          aria-controls="table-search-options"
          title="เลือกรายการ"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (open) {
              setOpen(false);
              setActiveIndex(-1);
            } else {
              inputRef.current?.focus();
              setOpen(true);
            }
          }}
          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-black/10"
        >
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl lg:min-w-64">
          <div className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">
            เลือกหมวดหรือรายการบัญชี ({options.length} ตัวเลือก)
          </div>
          <div id="table-search-options" role="listbox" aria-label="รายการแนะนำ" className="max-h-72 overflow-y-auto overscroll-contain p-1">
            {options.length === 0 && (
              <p className="px-3 py-3 text-sm text-muted-foreground">ไม่พบรายการที่ตรงกับคำค้น</p>
            )}
            {options.map((option, index) => (
              <button
                key={option.id}
                id={"table-search-option-" + index}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={index === activeIndex}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(option.query)}
                className={cn(
                  "block w-full rounded-lg px-3 py-2 text-left hover:bg-slate-100",
                  index === activeIndex && "bg-primary/10",
                )}
              >
                <span className="block break-words text-sm font-medium text-slate-900">{option.label}</span>
                <span className="block break-words text-xs text-slate-500">{option.detail}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── component ────────────────────────────────────────────── */

const NAV_GROUPS = [
  { label: "ข้อมูลการเงิน", items: [
    { id: "overview", label: "ภาพรวม", icon: LayoutDashboard, filtered: true },
    { id: "breakdown", label: "รายรับ–รายจ่าย", icon: ChartNoAxesCombined, filtered: true },
    { id: "records", label: "บันทึกรายการ", icon: TableProperties, filtered: true },
  ] },
  { label: "วิเคราะห์ความเสี่ยง", items: [
    { id: "risk", label: "เฝ้าระวังความเสี่ยง", icon: ShieldCheck, filtered: true },
    { id: "accounts", label: "ความเสี่ยงรายหมวด/บัญชี", icon: ListTree, filtered: true },
    { id: "cumulative", label: "ความเสี่ยงสะสม", icon: CalendarRange, filtered: false },
    { id: "forecast", label: "ประมาณการสิ้นปี", icon: TrendingUp, filtered: false },
    { id: "anomaly", label: "ตรวจจับความผิดปกติ", icon: Activity, filtered: false },
    { id: "heatmap", label: "แผนที่ความเสี่ยง", icon: Grid3X3, filtered: false },
  ] },
  { label: "เอกสาร", items: [
    { id: "reports", label: "รายงานและ PDF", icon: Printer, filtered: false },
  ] },
] as const;
const NAV_ITEMS = NAV_GROUPS.flatMap(group => [...group.items]);

export default function Dashboard() {
  const location = useLocation();
  const activeView = NAV_ITEMS.find(item => item.id === location.hash.slice(1)) ?? NAV_ITEMS[0];
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
    setMobileMenuOpen(false);
  }, [activeView.id]);

  const [fiscalYear, setFiscalYear] = useState<number>(AVAILABLE_FISCAL_YEARS[0] ?? 2569);
  const ranges = useMemo(() => quarterRanges(fiscalYear), [fiscalYear]);
  const [data, setData] = useState<SheetData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const requestSequence = useRef(0);
  const [exporting, setExporting] = useState(false);
  const [exportingTablePdf, setExportingTablePdf] = useState(false);
  const [reportMonth, setReportMonth] = useState(9);
  const [printingReport, setPrintingReport] = useState(false);

  // Filter state – each is multi-select
  const [filters, setFilters] = useState<Record<string, string[]>>({
    เดือน: [],
    รหัสบัญชี: [],
    หมวด: [],
    รายการบัญชี: [],
    ประเภท: [],
  });

  // Quarter filter (default: all quarters)
  const [selectedQuarter, setSelectedQuarter] = useState<string | null>(null);

  // Table search & pagination
  const [tableSearch, setTableSearch] = useState("");
  const [tableMonth, setTableMonth] = useState("all");
  const [tablePage, setTablePage] = useState(0);
  const PAGE_SIZE = 20;

  /* ─── data fetching ─────────────────────────────── */

  const fetchData = useCallback(async () => {
    const sequence = ++requestSequence.current;
    setSyncing(true);
    setLoadError(null);
    setData(null);
    try {
      const d = await fetchAllData(fiscalYear);
      if (sequence === requestSequence.current) setData(d);
    } catch (err) {
      if (sequence !== requestSequence.current) return;
      console.error("Fetch error:", err);
      setLoadError(`ไม่สามารถโหลดข้อมูลปีงบประมาณ ${fiscalYear} ได้ กรุณาตรวจสอบสิทธิ์การเผยแพร่ Google Sheets และชื่อแท็บ TRplan / group`);
    } finally {
      if (sequence === requestSequence.current) {
        setLoading(false);
        setTimeout(() => {
          if (sequence === requestSequence.current) setSyncing(false);
        }, 600);
      }
    }
  }, [fiscalYear]);

  const changeFiscalYear = (year: number) => {
    if (year === fiscalYear) return;
    requestSequence.current++;
    setFiscalYear(year);
    setSelectedQuarter(null);
    setFilters({ เดือน: [], รหัสบัญชี: [], หมวด: [], รายการบัญชี: [], ประเภท: [] });
    setTablePage(0);
    setTableSearch("");
    setTableMonth("all");
    setLoading(true);
    setReportMonth(9);
  };

  // Dashboard time selectors share one filter state. Month and quarter are alternatives.
  const changeDashboardMonths = (months: string[]) => {
    setFilters((prev) => ({ ...prev, เดือน: months }));
    setSelectedQuarter(null);
    if (months.length === 1) {
      const { month } = parseMonthYear(months[0]);
      if (month) setReportMonth(month);
    }
  };

  const changeDashboardQuarter = (quarter: string | null) => {
    setSelectedQuarter(quarter);
    setFilters((prev) => ({ ...prev, เดือน: [] }));
  };

  const resetDashboardFilters = () => {
    setFilters({ เดือน: [], รหัสบัญชี: [], หมวด: [], รายการบัญชี: [], ประเภท: [] });
    setSelectedQuarter(null);
    setTableSearch("");
    setTableMonth("all");
  };

  const printMonthlyReport = async () => {
    if (!data || printingReport) return;
    setPrintingReport(true);
    try {
      await downloadMonthlyReport(data, fiscalYear, reportMonth);
      toast.success("สร้างรายงานประจำเดือนเรียบร้อยแล้ว", { description: "เปิดไฟล์ PDF ที่ดาวน์โหลดเพื่อพิมพ์บนกระดาษแนวนอน" });
    } catch (error) {
      toast.error("ไม่สามารถสร้างรายงานได้", { description: error instanceof Error ? error.message : "กรุณาลองใหม่" });
    } finally {
      setPrintingReport(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  /* ─── filtered data ─────────────────────────────── */

  const timeFilteredData = useMemo(() => {
    if (!data) return [];
    const fiscalStartYear = fiscalYear - 544;
    let rows = data.trplan.filter((r) => {
      const p = parseMonthYear(r.เดือน);
      return !!p.month && !!p.year && isInDateRange(r, 10, fiscalStartYear, 9, fiscalStartYear + 1);
    });
    if (selectedQuarter) {
      const q = ranges[selectedQuarter];
      if (q) {
        rows = rows.filter((r) =>
          isInDateRange(
            r,
            q.startMonth,
            q.startYear,
            q.endMonth,
            q.endYear,
          ),
        );
      }
    }
    const monthKeys = new Set(filters.เดือน.map((value) => {
      const { month, year } = parseMonthYear(value);
      return monthYearKey(year, month);
    }));
    if (monthKeys.size) {
      rows = rows.filter((r) => {
        const { month, year } = parseMonthYear(r.เดือน);
        return monthKeys.has(monthYearKey(year, month));
      });
    }
    return rows;
  }, [data, filters.เดือน, selectedQuarter, fiscalYear, ranges]);

  // Period risk uses all accounts, even when the user filters a single category.
  const periodRisk = useMemo(() => {
    const q = selectedQuarter ? ranges[selectedQuarter] : null;
    const expected = fiscalMonths(fiscalYear).filter(({ label, month, year }) => {
      if (filters.เดือน.length) return filters.เดือน.includes(label);
      if (!q) return false;
      const key = monthYearKey(year - 543, month);
      return key >= monthYearKey(q.startYear, q.startMonth) && key <= monthYearKey(q.endYear, q.endMonth);
    });
    const monthsComplete = expected.filter(({ month, year }) => {
      const monthly = calculatePeriodRisk(timeFilteredData.filter(r => {
        const p = parseMonthYear(r.เดือน);
        return p.month === month && p.year === year - 543;
      }));
      return monthly.income !== null && monthly.expense !== null;
    }).length;
    return { risk: calculatePeriodRisk(timeFilteredData), monthsExpected: expected.length, monthsComplete };
  }, [timeFilteredData, filters.เดือน, selectedQuarter, fiscalYear, ranges]);

  const filteredData = useMemo(() => {
    let rows = timeFilteredData;
    for (const col of FILTER_COLS) {
      if (col.key === "เดือน") continue;
      const sel = filters[col.key];
      if (sel.length > 0) {
        rows = rows.filter((r) =>
          sel.includes(String(r[col.key] ?? "").trim()),
        );
      }
    }
    return rows;
  }, [timeFilteredData, filters]);

  // Unique options per filter column.
  // หมวด and รายการบัญชี options are scoped to the selected ประเภท (รายรับ/รายจ่าย),
  // and รหัสบัญชี options are scoped to the selected หมวด.
  const filterOptions = useMemo(() => {
    if (!data) return {} as Record<string, string[]>;
    const opts: Record<string, string[]> = {};
    const typeSel = filters["ประเภท"] ?? [];
    const catSel = filters["หมวด"] ?? [];
    for (const col of FILTER_COLS) {
      const seen = new Set<string>();
      for (const r of data.trplan.filter((r) => isInDateRange(r, 10, fiscalYear - 544, 9, fiscalYear - 543))) {
        if (TYPE_SCOPED_COLS.includes(col.key) && typeSel.length > 0) {
          const t = String(r.ประเภท ?? "").trim();
          if (!typeSel.includes(t)) continue;
        }
        if (col.key === "รหัสบัญชี" && catSel.length > 0) {
          const c = String(r.หมวด ?? "").trim();
          if (!catSel.includes(c)) continue;
        }
        const v = String((r as unknown as Record<string, unknown>)[col.key] ?? "").trim();
        if (v && !seen.has(v)) {
          seen.add(v);
          opts[col.key] = [...(opts[col.key] ?? []), v];
        }
      }
    }
    opts.เดือน = fiscalMonths(fiscalYear).map(({ label }) => label);
    return opts;
  }, [data, filters, fiscalYear]);

  // Drop selections that no longer match their parent scope:
  // หมวด / รายการบัญชี follow ประเภท, and รหัสบัญชี follows หมวด.
  useEffect(() => {
    if (!data) return;
    const typeSel = filters["ประเภท"] ?? [];
    const catSel = filters["หมวด"] ?? [];
    if (typeSel.length === 0 && catSel.length === 0) return;

    const validByCol: Record<string, Set<string>> = {};
    if (typeSel.length > 0) {
      const typeRows = data.trplan.filter((r) =>
        typeSel.includes(String(r.ประเภท ?? "").trim()),
      );
      validByCol["หมวด"] = new Set(typeRows.map((r) => String(r.หมวด ?? "").trim()));
      validByCol["รายการบัญชี"] = new Set(typeRows.map((r) => String(r.รายการบัญชี ?? "").trim()));
    }
    if (catSel.length > 0) {
      const catRows = data.trplan.filter((r) =>
        catSel.includes(String(r.หมวด ?? "").trim()),
      );
      validByCol["รหัสบัญชี"] = new Set(catRows.map((r) => String(r.รหัสบัญชี ?? "").trim()));
    }

    setFilters((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const col of [...TYPE_SCOPED_COLS, "รหัสบัญชี"]) {
        const valid = validByCol[col];
        if (!valid) continue;
        const cur = prev[col] ?? [];
        const pruned = cur.filter((v) => valid.has(v));
        if (pruned.length !== cur.length) {
          next[col] = pruned;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [data, filters["ประเภท"], filters["หมวด"]]);

  /* ─── summary metrics ───────────────────────────── */

  const { planIncome, planExpense, actualIncome, actualExpense } = useMemo(() => {
    if (!data) return { planIncome: 0, planExpense: 0, actualIncome: 0, actualExpense: 0 };

    // Actuals from filtered data
    let aInc = 0;
    let aExp = 0;
    for (const r of filteredData) {
      if (r.ประเภท === "รายรับ") aInc += r.ยอดจริง;
      else if (r.ประเภท === "รายจ่าย") aExp += r.ยอดจริง;
    }

    // Plan totals – sum every row in the group sheet (the sheet reuses the
    // same รหัสบัญชี across งบค่าเสื่อม/เงินบริจาค/เงินบำรุง rows, so deduping
    // by รหัสบัญชี would drop real plan amounts)
    let pInc = 0;
    let pExp = 0;
    for (const r of data.group) {
      pInc += r.แผนรายรับ;
      pExp += r.แผนรายจ่าย;
    }
    return { planIncome: pInc, planExpense: pExp, actualIncome: aInc, actualExpense: aExp };
  }, [data, filteredData]);

  /* ─── period label for breakdown cards ──────────── */

  const periodLabel = useMemo(() => {
    const months = filters.เดือน;
    if (months.length === 1) return `ประจำเดือน ${months[0]}`;
    if (months.length > 0) {
      const formatted = months
        .map((m) => {
          const { month, year } = parseMonthYear(m);
          if (!month || !year) return m;
          return `${getThaiMonthShort(month)} ${String(
            toBuddhistYear(year),
          ).slice(-2)}`;
        })
        .join(", ");
      return `ประจำเดือน ${formatted}`;
    }
    if (selectedQuarter) {
      const q = ranges[selectedQuarter];
      if (q) {
        const fmt = (mo: number, yr: number) =>
          `${getThaiMonthShort(mo)} ${String(toBuddhistYear(yr)).slice(-2)}`;
        return `ไตรมาสที่ ${selectedQuarter.slice(1)} (${fmt(
          q.startMonth,
          q.startYear,
        )} - ${fmt(q.endMonth, q.endYear)})`;
      }
    }
    return "ทุกเดือน";
  }, [filters.เดือน, selectedQuarter, ranges]);

  /* ─── revenue breakdown (แผนรายรับ by หมวด) ───── */

  const revenueRows = useMemo<RevenueBreakdownRow[]>(() => {
    if (!data) return [];

    // Income categories: หมวด that appear with ประเภท = "รายรับ" in TRplan
    const incomeCats = new Set<string>();
    for (const r of data.trplan) {
      if (String(r.ประเภท ?? "").trim() === "รายรับ") {
        incomeCats.add(String(r.หมวด ?? "").trim());
      }
    }

    // Plan per หมวด from group sheet (annual budget, not filtered by time)
    const planMap = new Map<string, number>();
    for (const r of data.group) {
      const key = String(r.หมวด ?? "").trim();
      if (incomeCats.has(key) && r.แผนรายรับ !== 0) {
        planMap.set(key, (planMap.get(key) ?? 0) + r.แผนรายรับ);
      }
    }

    // Actual per หมวด from filtered rows (รายรับ only)
    const actualMap = new Map<string, number>();
    for (const r of filteredData) {
      if (String(r.ประเภท ?? "").trim() !== "รายรับ") continue;
      const key = String(r.หมวด ?? "").trim();
      if (!key) continue;
      actualMap.set(key, (actualMap.get(key) ?? 0) + r.ยอดจริง);
    }

    const keys = new Set([...planMap.keys(), ...actualMap.keys()]);
    return [...keys]
      .map((key) => ({
        หมวด: key,
        แผน: planMap.get(key) ?? 0,
        ผล: actualMap.get(key) ?? 0,
      }))
      .filter((r) => r.แผน !== 0 || r.ผล !== 0)
      .sort((a, b) => {
        const na = parseInt(a.หมวด.match(/^(\d+)/)?.[1] ?? "99", 10);
        const nb = parseInt(b.หมวด.match(/^(\d+)/)?.[1] ?? "99", 10);
        return na - nb;
      });
  }, [data, filteredData]);

  /* ─── expense breakdown (แผนรายจ่าย by หมวด) ───── */

  const expenseRows = useMemo<ExpenseBreakdownRow[]>(() => {
    if (!data) return [];

    // Expense categories: หมวด that appear with ประเภท = "รายจ่าย" in TRplan
    const expenseCats = new Set<string>();
    for (const r of data.trplan) {
      if (String(r.ประเภท ?? "").trim() === "รายจ่าย") {
        expenseCats.add(String(r.หมวด ?? "").trim());
      }
    }

    // Plan per หมวด from group sheet (annual budget, not filtered by time)
    const planMap = new Map<string, number>();
    for (const r of data.group) {
      const key = String(r.หมวด ?? "").trim();
      if (expenseCats.has(key) && r.แผนรายจ่าย !== 0) {
        planMap.set(key, (planMap.get(key) ?? 0) + r.แผนรายจ่าย);
      }
    }

    // Actual per หมวด from filtered rows (รายจ่าย only)
    const actualMap = new Map<string, number>();
    for (const r of filteredData) {
      if (String(r.ประเภท ?? "").trim() !== "รายจ่าย") continue;
      const key = String(r.หมวด ?? "").trim();
      if (!key) continue;
      actualMap.set(key, (actualMap.get(key) ?? 0) + r.ยอดจริง);
    }

    const keys = new Set([...planMap.keys(), ...actualMap.keys()]);
    return [...keys]
      .map((key) => ({
        หมวด: key,
        แผน: planMap.get(key) ?? 0,
        ผล: actualMap.get(key) ?? 0,
      }))
      .filter((r) => r.แผน !== 0 || r.ผล !== 0);
  }, [data, filteredData]);

  /* ─── chart data (aggregated) ───────────────────── */

  const barChartData = useMemo(() => {
    // Actuals per month from filtered rows
    const monthMap = new Map<string, { inc: number; exp: number }>();
    for (const r of filteredData) {
      const { month, year } = parseMonthYear(r.เดือน);
      if (!month) continue;
      const key = monthYearKey(year, month);
      const entry = monthMap.get(key) ?? { inc: 0, exp: 0 };
      if (r.ประเภท === "รายรับ") entry.inc += r.ยอดจริง;
      else if (r.ประเภท === "รายจ่าย") entry.exp += r.ยอดจริง;
      monthMap.set(key, entry);
    }

    // Determine the full month range to display so every month shows,
    // including months without actual data
    const keys = new Set<string>();
    const addRange = (sm: number, sy: number, em: number, ey: number) => {
      let y = sy;
      let m = sm;
      while (y < ey || (y === ey && m <= em)) {
        keys.add(monthYearKey(y, m));
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
      }
    };
    if (selectedQuarter) {
      const q = ranges[selectedQuarter];
      if (q) addRange(q.startMonth, q.startYear, q.endMonth, q.endYear);
    } else if (filters.เดือน.length > 0) {
      for (const m of filters.เดือน) {
        const p = parseMonthYear(m);
        if (p.month) keys.add(monthYearKey(p.year, p.month));
      }
    }
    if (keys.size === 0) {
      // No time filter (or unparseable): show the complete fiscal year
      addRange(10, fiscalYear - 544, 9, fiscalYear - 543);
    }
    // Keep any data months outside the default range too
    for (const k of monthMap.keys()) keys.add(k);

    // Plan per month: annual budget spread evenly over the fiscal year (12 months)
    let totalPlanInc = 0;
    let totalPlanExp = 0;
    for (const r of data?.group ?? []) {
      totalPlanInc += r.แผนรายรับ;
      totalPlanExp += r.แผนรายจ่าย;
    }

    return [...keys]
      .sort((a, b) => a.localeCompare(b))
      .map((key) => {
        const [y, m] = key.split("-").map(Number);
        const v = monthMap.get(key) ?? { inc: 0, exp: 0 };
        return {
          name: `${getThaiMonthShort(m)} ${String(toBuddhistYear(y)).slice(-2)}`,
          แผนรายรับ: Math.round(totalPlanInc / MONTHS_PER_FY),
          แผนรายจ่าย: Math.round(totalPlanExp / MONTHS_PER_FY),
          ผลรายรับจริง: v.inc,
          ผลรายจ่ายจริง: v.exp,
        };
      });
  }, [filteredData, data, selectedQuarter, filters.เดือน, fiscalYear, ranges]);

  /* ─── pivot table (rows: หมวด×รหัสบัญชี, columns: เดือน) ── */

  const availablePivotMonths = useMemo(() => fiscalMonths(fiscalYear).map(({ month, year }) => ({
    key: monthYearKey(year - 543, month),
    label: `${getThaiMonthShort(month)} ${String(year).slice(-2)}`,
  })), [fiscalYear]);

  const activeTableMonth = resolveTableMonth(tableMonth, availablePivotMonths);
  // A chosen cumulative endpoint takes precedence over Dashboard date filters
  // in this card only. Account/category/type filters still apply.
  // "All months" retains the original Dashboard-filtered behavior.
  const tableInputRows = useMemo(() => {
    if (activeTableMonth === "all") return filteredData;
    let rows = (data?.trplan ?? []).filter(r => {
      const p = parseMonthYear(r.เดือน);
      return !!p.month && !!p.year && isInDateRange(r, 10, fiscalYear - 544, 9, fiscalYear - 543);
    });
    for (const col of FILTER_COLS) {
      if (col.key === "เดือน") continue;
      const selected = filters[col.key];
      if (selected.length) rows = rows.filter(r => selected.includes(String(r[col.key] ?? "").trim()));
    }
    return rows;
  }, [activeTableMonth, filteredData, data, fiscalYear, filters]);

  const pivotMonths = useMemo(() => {
    if (activeTableMonth !== "all") return availablePivotMonths.filter(m => m.key <= activeTableMonth);
    const seen = new Set(filteredData.map(r => {
      const { month, year } = parseMonthYear(r.เดือน);
      return monthYearKey(year, month);
    }));
    return availablePivotMonths.filter(m => seen.has(m.key));
  }, [availablePivotMonths, activeTableMonth, filteredData]);

  useEffect(() => {
    if (data && activeTableMonth !== tableMonth) setTableMonth(activeTableMonth);
  }, [data, tableMonth, activeTableMonth]);

  const pivotRows = useMemo<PivotRow[]>(() => {
    const rowMap = new Map<string, PivotRow>();

    // Annual plan (แผนปี 2569) per รหัสบัญชี + รายการบัญชี from the group sheet.
    // Each group row carries either แผนรายรับ or แผนรายจ่าย (never both), so
    // summing both columns yields the row's annual plan. Whitespace is
    // normalized so labels with double spaces in either sheet still match.
    const normKey = (s: string) => s.replace(/\s+/g, " ").trim();
    const planByKey = new Map<string, number>();
    for (const g of data?.group ?? []) {
      const k = `${normKey(g.รหัสบัญชี)}||${normKey(g.รายการบัญชี)}`;
      if (k === "||") continue;
      planByKey.set(k, (planByKey.get(k) ?? 0) + g.แผนรายรับ + g.แผนรายจ่าย);
    }

    for (const r of tableInputRows) {
      const cat = String(r.หมวด ?? "").trim();
      const code = String(r.รหัสบัญชี ?? "").trim();
      const item = String(r.รายการบัญชี ?? "").trim();
      if (!code && !item) continue;
      // One row per รหัสบัญชี + รายการบัญชี so all months land in the same row
      const key = `${code}||${item}`;
      let row = rowMap.get(key);
      if (!row) {
        row = {
          หมวด: cat,
          รหัสบัญชี: code,
          รายการบัญชี: item,
          ประเภท: String(r.ประเภท ?? "").trim(),
          values: new Map(),
          total: 0,
          plan: 0,
        };
        rowMap.set(key, row);
      }
      const { month, year } = parseMonthYear(r.เดือน);
      if (!month) continue;
      const mk = monthYearKey(year, month);
      row.values.set(mk, (row.values.get(mk) ?? 0) + r.ยอดจริง);
    }
    const rows = [...rowMap.values()];
    // Row total across every displayed month
    for (const row of rows) {
      let total = 0;
      for (const v of row.values.values()) total += v;
      row.total = total;
      row.plan =
        planByKey.get(
          `${normKey(row.รหัสบัญชี)}||${normKey(row.รายการบัญชี)}`,
        ) ?? 0;
    }
    // Group order: numeric prefix of หมวด (1., 2., …), then first-appearance order
    const catOrder = new Map<string, number>();
    for (const row of rows) {
      if (!catOrder.has(row.หมวด)) catOrder.set(row.หมวด, catOrder.size);
    }
    return rows.sort((a, b) => {
      const na = parseInt(a.หมวด.match(/^(\d+)/)?.[1] ?? "999", 10);
      const nb = parseInt(b.หมวด.match(/^(\d+)/)?.[1] ?? "999", 10);
      if (na !== nb) return na - nb;
      return (catOrder.get(a.หมวด) ?? 0) - (catOrder.get(b.หมวด) ?? 0);
    });
  }, [tableInputRows, data]);

  const scopedPivotRows = useMemo(() => scopeTableRowsByMonth(pivotRows, activeTableMonth), [pivotRows, activeTableMonth]);

  const pivotView = useMemo(() => {
    const q = normalizeTableSearch(tableSearch);
    if (!q) return scopedPivotRows;
    return scopedPivotRows.filter((r) =>
      [r.หมวด, r.รหัสบัญชี, r.รายการบัญชี, [r.รหัสบัญชี, r.รายการบัญชี].filter(Boolean).join(" ")].some((v) =>
        normalizeTableSearch(v).includes(q),
      ),
    );
  }, [scopedPivotRows, tableSearch]);

  const tableTotalPages = Math.max(1, Math.ceil(pivotView.length / PAGE_SIZE));
  const safePage = Math.min(tablePage, tableTotalPages - 1);
  const pagedPivotRows = useMemo(
    () =>
      pivotView.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE),
    [pivotView, safePage],
  );

  // Group the current page's rows by หมวด for a merged category cell
  const pageGroups = useMemo(() => {
    const groups: { cat: string; rows: PivotRow[] }[] = [];
    for (const r of pagedPivotRows) {
      const last = groups[groups.length - 1];
      if (last && last.cat === r.หมวด) last.rows.push(r);
      else groups.push({ cat: r.หมวด, rows: [r] });
    }
    return groups;
  }, [pagedPivotRows]);

  // Reset to first page when data or search changes
  useEffect(() => {
    setTablePage(0);
  }, [tableSearch, filteredData, activeTableMonth]);

  /* ─── exports ───────────────────────────────────── */

  const exportCSV = useCallback(() => {
    if (!pivotView.length) return;
    try {
      const csv = buildTableCsv(pivotView, pivotMonths, fiscalYear);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = tableExportFilename(fiscalYear, "csv", new Date(), activeTableMonth);
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(`ส่งออก CSV จำนวน ${pivotView.length} รายการแล้ว`);
    } catch {
      toast.error("ไม่สามารถส่งออก CSV ได้ กรุณาลองใหม่");
    }
  }, [pivotView, pivotMonths, fiscalYear, activeTableMonth]);

  const exportPDF = useCallback(async () => {
    if (!pivotView.length) return;
    setExportingTablePdf(true);
    try {
      const doc = await createTablePdf(pivotView, pivotMonths, fiscalYear);
      doc.save(tableExportFilename(fiscalYear, "pdf", new Date(), activeTableMonth));
      toast.success(`ส่งออก PDF จำนวน ${pivotView.length} รายการแล้ว`);
    } catch (error) {
      toast.error("ไม่สามารถสร้าง PDF ได้", { description: error instanceof Error ? error.message : "กรุณาลองใหม่" });
    } finally {
      setExportingTablePdf(false);
    }
  }, [pivotView, pivotMonths, fiscalYear, activeTableMonth]);

  /* ─── full-document PDF export (รายงานเบิกจ่ายเงินแผน/รายจ่าย สปส.4_ร) ─── */

  const exportDocumentPDF = useCallback(async () => {
    if (!data) return;
    setExporting(true);
    try {
      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const font = await ensureThaiFont(doc);
      const F = font ?? "helvetica";
      const W = doc.internal.pageSize.getWidth();
      const H = doc.internal.pageSize.getHeight();
      const M = 14; // page margin

      // ── รวมยอดรายการจากชีต TRplan ทั้งหมด (ไม่กรองตามตัวกรองหน้าจอ) ──
      const fmt = (n: number) =>
        n.toLocaleString("th-TH", { minimumFractionDigits: 2 });
      const norm = (s: string) => s.replace(/\s+/g, " ").trim();

      // เดือนที่มีข้อมูล เรียงจากน้อยไปมาก → ผลจ่ายเดือนก่อนหน้า = สะสมถึงเดือนก่อนเดือนสุดท้าย
      const monthKeys: string[] = [];
      for (const r of data.trplan) {
        const { month, year } = parseMonthYear(r.เดือน);
        if (!month) continue;
        const k = monthYearKey(year, month);
        if (!monthKeys.includes(k)) monthKeys.push(k);
      }
      monthKeys.sort((a, b) => a.localeCompare(b));
        const prevKey =
          monthKeys.length >= 2 ? monthKeys[monthKeys.length - 2] : null;

      // แผนทั้งปีต่อ รหัสบัญชี+รายการบัญชี (ชีต group แต่ละแถวมีคอลัมน์แผนเดียว)
      // เก็บ ord = ลำดับแถวแรกที่พบในชีต group เพื่อเรียงรายการเหมือนต้นฉบับ
      const planByKey = new Map<
        string,
        { plan: number; ord: number }
      >();
      for (const g of data.group) {
        const k = `${norm(g.รหัสบัญชี)}||${norm(g.รายการบัญชี)}`;
        if (k === "||") continue;
        const cur = planByKey.get(k);
        planByKey.set(k, {
          plan: (cur?.plan ?? 0) + g.แผนรายรับ + g.แผนรายจ่าย,
          ord: cur?.ord ?? planByKey.size,
        });
      }

      interface ReportItem {
        ประเภท: string;
        หมวด: string;
        item: string;
        prev: number;
        cum: number;
        plan: number;
        ord: number;
      }
      const itemMap = new Map<string, ReportItem>();
      for (const r of data.trplan) {
        const item = norm(r.รายการบัญชี);
        if (!item) continue;
        const code = norm(r.รหัสบัญชี);
        const k = `${code}||${item}`;
        let e = itemMap.get(k);
        if (!e) {
          e = {
            ประเภท: norm(r.ประเภท),
            หมวด: norm(r.หมวด),
            item,
            prev: 0,
            cum: 0,
            plan: planByKey.get(k)?.plan ?? 0,
            ord: planByKey.get(k)?.ord ?? Number.MAX_SAFE_INTEGER,
          };
          itemMap.set(k, e);
        }
        const { month, year } = parseMonthYear(r.เดือน);
        e.cum += r.ยอดจริง;
        if (prevKey && month && monthYearKey(year, month) <= prevKey) {
          e.prev += r.ยอดจริง;
        }
      }

      // ── สร้างแถวตาราง (รายรับ → รายจ่าย จัดกลุ่มตามหมวด) ──
      const rows: unknown[] = [];
      const totals: Record<string, { plan: number; prev: number; cum: number }> = {
        รายรับ: { plan: 0, prev: 0, cum: 0 },
        รายจ่าย: { plan: 0, prev: 0, cum: 0 },
      };
      for (const t of ["รายรับ", "รายจ่าย"]) {
        const items = [...itemMap.values()].filter((e) => e.ประเภท === t);
        if (items.length === 0) continue;
        const tt = totals[t];
        // หมวดเรียงตาม prefix ตัวเลข (1., 2., …) เพื่อตรงลำดับต้นฉบับ
        const cats = [...new Set(items.map((e) => e.หมวด))].sort((a, b) => {
          const na = parseInt(a.match(/^(\d+)/)?.[1] ?? "999", 10);
          const nb = parseInt(b.match(/^(\d+)/)?.[1] ?? "999", 10);
          if (na !== nb) return na - nb;
          return a.localeCompare(b);
        });
        for (const cat of cats) {
          rows.push({
            content: t === "รายรับ" ? "รายรับ" : "",
            colSpan: 6,
            styles: {
              fontStyle: "bold",
              fillColor: [242, 242, 242],
              halign: "left",
            },
          });
          rows.push({
            content: cat,
            colSpan: 6,
            styles: {
              fontStyle: "bold",
              fillColor: [240, 244, 248],
              halign: "left",
            },
          });
          for (const e of items
            .filter((it) => it.หมวด === cat)
            .sort((a, b) => {
              if (a.ord !== b.ord) return a.ord - b.ord;
              return a.item.localeCompare(b.item);
            })) {
            tt.plan += e.plan;
            tt.prev += e.prev;
            tt.cum += e.cum;
            const diff = e.plan - e.cum;
            // ภาพต้นฉบับ: ส่วนต่าง = ผลจ่ายสะสม − แผน (ติดลบ = ใช้เกินแผน)
            // ร้อยละ = ผลจ่ายสะสม ÷ แผน × 100 (คู่ส่วนต่างติดลบ)
            const sdiff = e.cum - e.plan;
            const pct = e.plan > 0 ? (e.cum / e.plan) * 100 : null;
            rows.push([
              e.item,
              fmt(e.plan),
              e.plan === 0 && e.prev === 0 && e.cum === 0 ? "" : e.prev !== 0 ? fmt(e.prev) : "-",
              e.plan === 0 && e.prev === 0 && e.cum === 0 ? "" : fmt(e.cum),
              sdiff === 0 ? "" : sdiff < 0 ? `${fmt(Math.abs(sdiff))} -` : fmt(sdiff),
              {
                content: pct === null
                  ? e.plan === 0 && e.cum === 0 ? "0.00" : "-"
                  : pct.toFixed(2),
                styles:
                  pct !== null && pct < 100
                    ? { textColor: [200, 0, 0] }
                    : {},
              },
            ]);
          }
        }
      }

      // ── แถวรวมท้ายตาราง (รวมรายรับ / รวมรายจ่าย) ──
      const footRow = (
        label: string,
        t: { plan: number; prev: number; cum: number },
      ): unknown => {
        const diff = t.cum - t.plan;
        const pct = t.plan > 0 ? (t.cum / t.plan) * 100 : null;
        return [
          {
            content: label,
            styles: {
              fontStyle: "bold",
              fillColor: [235, 235, 235],
              halign: "right",
            },
          },
          {
            content: fmt(t.plan),
            styles: { fontStyle: "bold", fillColor: [253, 234, 218] },
          },
          {
            content: fmt(t.plan === 0 && t.cum === 0 ? 0 : t.prev),
            styles: { fontStyle: "bold", fillColor: [227, 245, 218] },
          },
          {
            content: fmt(t.plan === 0 && t.cum === 0 ? 0 : t.cum),
            styles: { fontStyle: "bold", fillColor: [222, 245, 250] },
          },
          {
            content: diff === 0 ? "0.00" : diff < 0 ? `${fmt(Math.abs(diff))} -` : fmt(diff),
            styles: { fontStyle: "bold", fillColor: [235, 235, 235] },
          },
          {
            content: pct === null ? "0.00" : pct.toFixed(2),
            styles: {
              fontStyle: "bold",
              fillColor: [252, 236, 250],
              textColor: pct !== null && pct < 100 ? [200, 0, 0] : [200, 0, 0],
            },
          },
        ];
      };
      const footRows: unknown[] = [
        footRow("รวมรายรับ", totals["รายรับ"]),
        footRow("รวมรายจ่าย", totals["รายจ่าย"]),
      ];

      // ── หัวกระดาษเอกสารราชการ (วาดซ้ำทุกหน้า) ──
      const drawReportHeader = () => {
        doc.setFont(F, "bold");
        doc.setFontSize(13);
        doc.text("สำนักงานสาธารณสุขจังหวัดบุรีรัมย์", W / 2, 12, {
          align: "center",
        } as never);
        doc.setFontSize(12);
        doc.text(
          "โรงพยาบาลนางรอง รหัสไปรษณีย์ 10897",
          W / 2,
          17.5,
          { align: "center" } as never,
        );
        doc.text(
          "รายงานเบิกจ่ายเงินแผน/รายจ่าย – เงินบำรุงโรงพยาบาลนางรอง",
          W / 2,
          23,
          { align: "center" } as never,
        );
        doc.text(`ประจำปีงบประมาณ ${fiscalYear}`, W / 2, 28.5, {
          align: "center",
        } as never);
        doc.setFont(F, "normal");
        doc.setFontSize(9);
        doc.text("หน่วย : บาท", W - M, 28.5, { align: "right" } as never);
      };

      autoTable(doc, {
        startY: 32,
        margin: { top: 32, left: M, right: M, bottom: 12 },
        head: [
          [
            { content: "รายการ", rowSpan: 2, styles: { halign: "left" } },
            { content: "จำแนกเป็น", colSpan: 5 },
          ],
          [
            "แผนเบิกจ่ายรวมทั้งปี (ข้อมูลชุดที่ 2)",
            "ผลจ่ายเดือนก่อนหน้า",
            "ผลดำเนินการเดือนปัจจุบัน",
            "ส่วนต่าง",
            "ร้อยละแผน ดำเนินการ\nคิดเป็นของแผน",
          ],
        ],
        body: rows as never,
        foot: footRows as never,
        theme: "grid",
        styles: {
          fontSize: 8,
          cellPadding: 1.4,
          font: F,
          overflow: "linebreak",
          textColor: [20, 20, 20],
        },
        headStyles: {
          fontSize: 8.5,
          halign: "center",
          fontStyle: "bold",
          textColor: [20, 20, 20],
        },
        didParseCell: (d: CellHookData) => {
          if (d.section === "head") {
            const isTitleRow = d.row.index === 0;
            const fills: [number, number, number][] = [
              [242, 242, 242], // รายการ
              [252, 228, 214], // แผนเบิกจ่ายรวมทั้งปี
              [226, 239, 217], // ผลจ่ายเดือนก่อนหน้า
              [217, 235, 248], // ผลดำเนินการเดือนปัจจุบัน
              [242, 242, 242], // ส่วนต่าง
              [240, 217, 238], // ร้อยละแผนดำเนินการ
            ];
            d.cell.styles.fillColor = isTitleRow
              ? [242, 242, 242]
              : fills[d.column.index] ?? [242, 242, 242];
          }
        },
        columnStyles: {
          0: { halign: "left", cellWidth: 95 },
          1: { halign: "right", cellWidth: 38 },
          2: { halign: "right", cellWidth: 38 },
          3: { halign: "right", cellWidth: 38 },
          4: { halign: "right", cellWidth: 32 },
          5: { halign: "center", cellWidth: 24 },
        },
        didDrawPage: () => {
          drawReportHeader();
        },
      });

      // ── เลขหน้าท้ายกระดาษ & บันทึกไฟล์ ──
      const totalPages = doc.getNumberOfPages();
      for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);
        doc.setFont(F, "normal");
        doc.setFontSize(8);
        doc.setTextColor(120);
        doc.text(`หน้า ${i} / ${totalPages}`, W / 2, H - 6, {
          align: "center",
        } as never);
      }

      doc.save(
        `disbursement_report_${new Date().toISOString().slice(0, 10)}.pdf`,
      );
    } finally {
      setExporting(false);
    }
  }, [data, fiscalYear]);

  /* ─── render ────────────────────────────────────── */

  return (
    <div className="min-h-screen bg-[#f4f7f8] lg:flex" data-dashboard-shell>
      <aside data-dashboard-sidebar className={cn(
        "z-40 flex shrink-0 flex-col bg-[#123c38] text-[#eaf6f3] lg:sticky lg:top-0 lg:h-dvh",
        sidebarCollapsed ? "lg:w-[68px]" : "lg:w-[224px]",
      )}>
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-4 lg:min-h-[84px]">
          <img src="/logo.svg" alt="" className="size-9 shrink-0 rounded-full" />
          <div className={cn("min-w-0 flex-1", sidebarCollapsed && "lg:hidden")}>
            <p className="text-base font-bold leading-tight">Budget NRHOS</p>
            <p className="mt-1 text-[11px] text-emerald-100/75">โรงพยาบาลนางรอง</p>
          </div>
          <button type="button" onClick={() => setSidebarCollapsed(v => !v)}
            aria-label={sidebarCollapsed ? "ขยายเมนูด้านซ้าย" : "ย่อเมนูด้านซ้าย"}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? "ขยายเมนู" : "ย่อเมนู"}
            className={cn("hidden size-8 shrink-0 items-center justify-center rounded-lg text-emerald-100 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white lg:flex", sidebarCollapsed && "lg:absolute lg:top-[66px] lg:left-[18px] lg:bg-[#123c38] lg:ring-1 lg:ring-white/15")}>
            {sidebarCollapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
          <button type="button" onClick={() => setMobileMenuOpen(v => !v)}
            aria-label={mobileMenuOpen ? "ปิดเมนูหลัก" : "เปิดเมนูหลัก"} aria-expanded={mobileMenuOpen} aria-controls="dashboard-navigation"
            className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-white/20 hover:bg-white/10 lg:hidden">
            {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>

        <nav id="dashboard-navigation" aria-label="เมนูหลัก" className={cn(
          "min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-4 lg:block",
          mobileMenuOpen ? "block" : "hidden",
          sidebarCollapsed && "lg:space-y-3 lg:px-2 lg:pt-7",
        )}>
          {NAV_GROUPS.map(group => (
            <div key={group.label} className="space-y-1">
              <p className={cn("px-2 pb-1 text-[11px] font-medium text-emerald-100/70", sidebarCollapsed && "lg:sr-only")}>{group.label}</p>
              {group.items.map(({ id, label, icon: Icon }) => (
                <Link key={id} to={{ hash: "#" + id }} aria-current={activeView.id === id ? "page" : undefined} title={label} aria-label={label}
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn("flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-white",
                    activeView.id === id ? "bg-[#d1fae5] font-semibold text-[#123c38] shadow-sm" : "text-emerald-50/85 hover:bg-white/10 hover:text-white",
                    sidebarCollapsed && "lg:justify-center lg:px-0",
                  )}>
                  <Icon className="size-[18px] shrink-0" aria-hidden="true" />
                  <span className={cn("min-w-0 leading-snug", sidebarCollapsed && "lg:sr-only")}>{label}</span>
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className={cn("hidden border-t border-white/10 px-5 py-4 text-xs text-emerald-100/80 lg:block", sidebarCollapsed && "lg:px-2 lg:text-center")}>
          <span className={cn(sidebarCollapsed && "lg:sr-only")}>ปีงบประมาณ </span>{fiscalYear}
        </div>
      </aside>

      <main className="min-w-0 flex-1" data-dashboard-content>
        <div className="@container mx-auto max-w-[1760px] space-y-5 px-3 py-5 sm:px-5 xl:px-7">
          <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-4 shadow-sm sm:px-5">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">แผนรายรับ–รายจ่าย เงินบำรุงโรงพยาบาลนางรอง</p>
              <h1 className="mt-1 text-xl font-bold leading-snug tracking-tight text-[#163d39] sm:text-2xl" data-view-title>{activeView.label}</h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="glass-input flex min-h-10 items-center gap-2 px-3 text-sm">
                <CalendarDays className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
                <span className="text-xs text-slate-600">ปีงบประมาณ</span>
                <select value={fiscalYear} onChange={(e) => changeFiscalYear(Number(e.target.value))} className="min-w-0 bg-transparent font-semibold outline-none focus-visible:ring-2 focus-visible:ring-primary/40" aria-label="ปีงบประมาณ">
                  {AVAILABLE_FISCAL_YEARS.map(year => <option key={year} value={year}>{year}</option>)}
                </select>
              </label>
              {data && <div className="flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700" title="เชื่อมต่อข้อมูล Google Sheets">
                <span className="size-2 rounded-full bg-emerald-500" /> LIVE
              </div>}
              {data?.lastUpdated && <div className="flex items-center gap-1 text-xs text-slate-500" title="เวลาที่ดึงข้อมูลล่าสุดจาก Google Sheet">
                <Clock className="size-3.5 shrink-0" /> {data.lastUpdated.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
              </div>}
              <button type="button" onClick={fetchData} disabled={syncing} className="flex min-h-10 shrink-0 items-center gap-2 rounded-lg bg-[#146c5b] px-3 text-sm font-semibold text-white hover:bg-[#105646] disabled:opacity-50">
                <RefreshCw className={cn("size-4", syncing && "animate-spin")} /> ซิงก์ใหม่
              </button>
            </div>
          </header>

        {/* Dashboard filters above the report and results, independent from annual-risk evaluation. */}
        {data && !loading && activeView.filtered && (
          <section className="glass-card relative z-20 space-y-4 p-5" aria-labelledby="dashboard-filter-heading">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 id="dashboard-filter-heading" className="text-lg font-bold tracking-tight text-foreground">กรองข้อมูล Dashboard</h2>
                <p className="text-xs leading-relaxed text-muted-foreground">เลือกช่วงเวลาเพื่อดูยอดจริง กราฟ และตารางตามช่วงที่เลือก ความเสี่ยงตามช่วงเวลาจะเปลี่ยนด้วย ส่วนแผนและเกณฑ์สะสมประจำปีคงเดิม</p>
              </div>
              <button type="button" onClick={resetDashboardFilters} className="rounded-lg border border-black/10 px-3 py-1.5 text-sm font-medium text-foreground hover:bg-black/5">ล้างตัวกรองทั้งหมด</button>
            </div>
            <div className="grid min-w-0 gap-3 @min-[400px]:grid-cols-2 @min-[640px]:grid-cols-3 @min-[1000px]:grid-cols-6">
              <div>
                <label htmlFor="dashboard-month" className="mb-1 block text-xs font-semibold text-muted-foreground">รายเดือน (Dashboard)</label>
                <select id="dashboard-month" className="glass-input min-h-9 w-full rounded-lg px-2.5 py-1.5 text-sm font-semibold" value={filters.เดือน.length > 1 ? "__multiple" : filters.เดือน[0] ?? ""}
                  onChange={(e) => changeDashboardMonths(e.target.value ? [e.target.value] : [])}>
                  <option value="">ทุกเดือน</option>
                  {filters.เดือน.length > 1 && <option value="__multiple" disabled>เลือกหลายเดือน ({filters.เดือน.length})</option>}
                  {fiscalMonths(fiscalYear).map(({ label }) => <option key={label} value={label}>{label}</option>)}
                </select>
              </div>
              <QuarterFilter fiscalYear={fiscalYear} selected={selectedQuarter} onChange={changeDashboardQuarter} />
              {FILTER_COLS.filter((col) => col.key !== "เดือน").map((col) => (
                <MultiSelectFilter key={col.key} label={col.label} options={filterOptions[col.key] ?? []} selected={filters[col.key] ?? []}
                  onChange={(sel) => setFilters((prev) => ({ ...prev, [col.key]: sel }))} />
              ))}
            </div>
            <details className="max-w-xs">
              <summary className="cursor-pointer text-xs font-medium text-primary hover:underline">เลือกหลายเดือนพร้อมกัน</summary>
              <div className="mt-2">
                <MultiSelectFilter label="หลายเดือน" placeholder="ทุกเดือน" options={filterOptions.เดือน ?? []} selected={filters.เดือน} onChange={changeDashboardMonths} />
              </div>
            </details>
            <div className="flex flex-wrap items-center gap-2 text-sm" aria-live="polite">
              <span className="rounded-full bg-emerald-500/10 px-3 py-1 font-semibold text-emerald-800">ช่วงข้อมูล: {periodLabel}</span>
              {filteredData.length === 0 && <span className="text-amber-800" role="status">ไม่พบรายการที่ตรงกับช่วงเวลาและตัวกรองที่เลือก</span>}
            </div>
          </section>
        )}

        {loadError && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800">{loadError} <button type="button" onClick={fetchData} className="ml-2 font-bold underline">ลองอีกครั้ง</button></div>}

        {(loading || (!data && !loadError)) && <div role="status" className="glass-card flex items-center justify-center gap-3 p-10 text-muted-foreground"><RefreshCw className="size-5 animate-spin text-emerald-700" /> กำลังโหลดข้อมูลปีงบประมาณ {fiscalYear}...</div>}

        {data && !loading && <>

        {activeView.id === "overview" && <>
        {/* ── Summary Cards ──────────────── */}
        <SummaryCards
          planIncome={planIncome}
          planExpense={planExpense}
          actualIncome={actualIncome}
          actualExpense={actualExpense}
          periodLabel={periodLabel}
          isPeriodFiltered={filters.เดือน.length > 0 || !!selectedQuarter}
          hasActualRows={filteredData.length > 0}
        />

        {(filters.เดือน.length > 0 || !!selectedQuarter) && <PeriodFinancialRiskPanel {...periodRisk} periodLabel={periodLabel} />}
        <FinancialRiskPanel fiscalYear={fiscalYear} risk={data.financialRisk} />

        {/* ── Comparison charts row (สะสม + รายเดือน) ── */}
        {filteredData.length > 0 && <>
        <div className="grid min-w-0 grid-cols-1 gap-5 @min-[1020px]:grid-cols-5">
          <div className="min-w-0 @min-[1020px]:col-span-2">
            <PlanActualComparison
              planIncome={planIncome}
              planExpense={planExpense}
              actualIncome={actualIncome}
              actualExpense={actualExpense}
              periodLabel={periodLabel}
            />
          </div>
          <div className="min-w-0 @min-[1020px]:col-span-3">
            <BarChartVertical
              data={barChartData}
              title="แผน/ผล รายรับจริง – แผน/ผล รายจ่ายจริง จำแนกตามเดือน"
            />
            <p className="mt-2 px-2 text-xs text-muted-foreground">แผนรายเดือนในกราฟเป็นค่าเฉลี่ยจากแผนประจำปี ÷ 12</p>
          </div>
        </div>

        </>}
        </>}

        {activeView.id === "breakdown" && (filteredData.length > 0 ? <>
        {/* ── Revenue + Expense breakdowns ── */}
        <div className="grid min-w-0 grid-cols-1 gap-5 @min-[1240px]:grid-cols-2">
          <RevenueBreakdown rows={revenueRows} label={periodLabel} fiscalYear={fiscalYear} />
          <ExpenseBreakdown rows={expenseRows} label={periodLabel} fiscalYear={fiscalYear} />
        </div>

        </> : <div className="glass-card p-8 text-center text-sm text-muted-foreground">ไม่พบข้อมูลที่ตรงกับตัวกรอง</div>)}

        {activeView.id === "risk" && <>
        {(filters.เดือน.length > 0 || !!selectedQuarter) && (
          <PeriodFinancialRiskPanel {...periodRisk} periodLabel={periodLabel} />
        )}
        <FinancialRiskPanel fiscalYear={fiscalYear} risk={data.financialRisk} />
        </>}
        {activeView.id === "accounts" && <DetailedFinancialRisk key={"details-" + fiscalYear} fiscalYear={fiscalYear} periodLabel={periodLabel}
          actualRows={filteredData}
          planRows={data.group.filter(g => (["หมวด", "รหัสบัญชี", "รายการบัญชี"] as const).every(k => !filters[k].length || filters[k].some(v => normalizeRiskKey(v) === normalizeRiskKey(g[k]))))}
          expenseIncluded={!filters.ประเภท.length || filters.ประเภท.includes("รายจ่าย")}
        />}
        {activeView.id === "cumulative" && <CumulativeRiskPanel key={"cumulative-" + fiscalYear} fiscalYear={fiscalYear} actualRows={data.trplan} planRows={data.group} />}
        {activeView.id === "forecast" && <AnnualForecastPanel key={"forecast-" + fiscalYear} fiscalYear={fiscalYear} actualRows={data.trplan} planRows={data.group} />}

        {activeView.id === "anomaly" && <FinancialAnomalyPanel key={"anomaly-" + fiscalYear} fiscalYear={fiscalYear} actualRows={data.trplan} />}

        {activeView.id === "heatmap" && <FinancialHeatmapPanel key={"heatmap-" + fiscalYear} fiscalYear={fiscalYear} actualRows={data.trplan} planRows={data.group} />}

        {activeView.id === "reports" && <>
        {/* Monthly report uses the unfiltered fiscal-year data, independently of Dashboard filters. */}
        <section className="glass-card flex flex-col gap-4 border-l-4 border-l-blue-500 p-5 @min-[1050px]:flex-row @min-[1050px]:items-center @min-[1050px]:justify-between" aria-label="พิมพ์รายงานประจำเดือน">
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-xl bg-blue-500/15 text-blue-700"><Printer className="size-5" /></span>
            <div>
              <h2 className="font-bold text-foreground">พิมพ์รายงานประจำเดือน</h2>
              <p className="text-xs text-muted-foreground">รายงานเปรียบเทียบแผน/ผลรายรับ–รายจ่ายเงินบำรุง ตามแบบรายงานตัวอย่าง · ปีงบประมาณ {fiscalYear} · ไม่ขึ้นกับตัวกรอง Dashboard</p>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <label htmlFor="report-month" className="text-sm font-medium">เดือนสำหรับ PDF</label>
            <select id="report-month" value={reportMonth} onChange={(e) => setReportMonth(Number(e.target.value))} className="glass-input min-h-11 min-w-48 rounded-xl px-4 text-sm font-semibold">
              {fiscalMonths(fiscalYear).map(({ month, label }) => <option key={`${fiscalYear}-${month}`} value={month}>{label}</option>)}
            </select>
            <button type="button" onClick={printMonthlyReport} disabled={!data || printingReport || !hasMonthlyActuals(data, fiscalYear, reportMonth)} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
              <Printer className={cn("size-4", printingReport && "animate-pulse")} />{printingReport ? "กำลังสร้างรายงาน..." : "พิมพ์ / ดาวน์โหลด PDF"}
            </button>
          </div>
          {data && !hasMonthlyActuals(data, fiscalYear, reportMonth) && <p className="text-xs text-amber-700">เดือนที่เลือกยังไม่มียอดจริงใน Google Sheets จึงยังพิมพ์รายงานไม่ได้</p>}
        </section>

        <section className="glass-card flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="min-w-0"><h2 className="font-bold">รายงานเบิกจ่ายเงินแผน/รายจ่าย</h2><p className="mt-1 text-xs text-muted-foreground">รายงานทางการทั้งปี · ไม่ขึ้นกับตัวกรอง Dashboard</p></div>
          <button type="button" onClick={exportDocumentPDF} disabled={exporting || !data.trplan.length} aria-busy={exporting} className="flex min-h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40"><FileText className={cn("size-4", exporting && "animate-pulse")} /> เอกสาร PDF</button>
        </section>
        </>}

        {activeView.id === "records" && <>
        {/* ── Data Table ─────────────────── */}
        <div className="glass-card min-w-0 p-3 sm:p-5">
          <div className="mb-4 flex flex-col gap-3 @min-[1000px]:flex-row @min-[1000px]:items-center @min-[1000px]:gap-2.5" data-records-toolbar>
            <div className="shrink-0">
              <h2 className="whitespace-nowrap text-base font-bold tracking-tight text-foreground">
                บันทึกรายการ ({pivotView.length} รายการ)
              </h2>
              {activeTableMonth !== "all" && (
                <p className="mt-1 text-xs text-muted-foreground">ยอดสะสมตั้งแต่ต้นปีงบประมาณ</p>
              )}
            </div>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 @min-[740px]:flex-nowrap" data-records-controls>
              <label className="glass-input flex h-10 w-full min-w-0 items-center gap-1.5 px-2.5 text-sm sm:w-[230px] sm:shrink-0">
                <CalendarDays className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span className="shrink-0 text-xs font-medium text-muted-foreground">สะสมถึง</span>
                <select
                  aria-label="เลือกเดือนในบันทึกรายการ"
                  title="สะสมจากต้นปีงบประมาณถึงเดือนที่เลือก เฉพาะตารางนี้ (ทุกเดือนจะแสดงตามตัวกรอง Dashboard)"
                  value={activeTableMonth}
                  onChange={e => { setTableMonth(e.target.value); setTablePage(0); }}
                  className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  <option value="all">ทุกเดือน</option>
                  {availablePivotMonths.map(m => {
                    const [year, month] = m.key.split("-").map(Number);
                    return <option key={m.key} value={m.key}>{getThaiMonth(month)} {toBuddhistYear(year)}</option>;
                  })}
                </select>
              </label>
              {/* Table search: free text and selectable options from the displayed data. */}
              <TableSearch value={tableSearch} onChange={setTableSearch} rows={pivotView} />
              {/* Keep export actions together; never isolate a single button on desktop. */}
              <div className="flex w-full shrink-0 flex-wrap items-center gap-1.5 @min-[740px]:w-auto @min-[740px]:flex-nowrap" role="group" aria-label="ส่งออกบันทึกรายการ">
              <button
                type="button"
                onClick={exportDocumentPDF}
                disabled={exporting || !data?.trplan.length}
                aria-busy={exporting}
                title="รายงานทางการทั้งปี ไม่ขึ้นกับผลการค้นหาตาราง"
                className="flex h-10 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-blue-500/15 px-2.5 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-500/25 disabled:opacity-40"
              >
                <FileText
                  className={`size-3.5 ${exporting ? "animate-pulse" : ""}`}
                />
                เอกสาร PDF
              </button>
              <button
                type="button"
                onClick={exportPDF}
                disabled={exportingTablePdf || !pivotView.length}
                aria-busy={exportingTablePdf}
                title="ดาวน์โหลดตารางตามผลการค้นหาครบทุกหน้า (PDF)"
                className="flex h-10 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-orange-500/15 px-2.5 text-xs font-medium text-orange-600 transition-colors hover:bg-orange-500/25 disabled:opacity-40"
              >
                <FileDown className={cn("size-3.5", exportingTablePdf && "animate-pulse")} />
                ดาวน์โหลด PDF
              </button>
              <button
                type="button"
                onClick={exportCSV}
                disabled={!pivotView.length}
                title="ดาวน์โหลดตารางตามผลการค้นหาครบทุกหน้า (CSV)"
                className="flex h-10 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-emerald-500/15 px-2.5 text-xs font-medium text-emerald-600 transition-colors hover:bg-emerald-500/25 disabled:opacity-40"
              >
                <FileDown className="size-3.5" />
                ดาวน์โหลด CSV
              </button>
              </div>
            </div>
          </div>

          <div className="max-w-full overflow-x-auto rounded-xl border border-black/10">
            <table
              className="w-full table-fixed text-left text-sm"
              style={{ minWidth: 900 + pivotMonths.length * 92 }}
            >
              <colgroup>
                <col style={{ width: 240 }} />
                <col style={{ width: 120 }} />
                <col style={{ width: 300 }} />
                <col style={{ width: 120 }} /> {/* แผนปี 2569 */}
                <col style={{ width: 120 }} /> {/* รวม */}
                {pivotMonths.map((m) => (
                  <col key={m.key} style={{ width: 92 }} />
                ))}
              </colgroup>
              <thead>
                <tr className="border-b border-black/10 bg-slate-100/70 backdrop-blur-sm">
                  <th
                    rowSpan={2}
                    className="px-3 py-3 text-left align-middle text-[13px] font-bold text-slate-700"
                  >
                    หมวด
                  </th>
                  <th
                    rowSpan={2}
                    className="px-3 py-3 text-left align-middle text-[13px] font-bold text-slate-700"
                  >
                    รหัสบัญชี
                  </th>
                  <th
                    rowSpan={2}
                    className="border-r border-black/10 px-3 py-3 text-left align-middle text-[13px] font-bold text-slate-700"
                  >
                    รายการบัญชี
                  </th>
                  {pivotMonths.length > 0 && (
                    <th
                      rowSpan={2}
                      className="border-l border-black/10 bg-blue-500/10 px-2 py-3 text-center align-middle text-[13px] font-bold text-blue-700"
                    >
                      แผนปี {fiscalYear}
                    </th>
                  )}
                  {pivotMonths.length > 0 && (
                    <th
                      rowSpan={2}
                      className="border-l border-black/10 bg-emerald-500/10 px-2 py-3 text-center align-middle text-[13px] font-bold text-emerald-700"
                    >
                      รวม
                    </th>
                  )}
                  {pivotMonths.length > 0 && (
                    <th
                      colSpan={pivotMonths.length}
                      className="border-b border-l border-black/10 px-2 py-3 text-center align-middle text-[13px] font-bold text-slate-700"
                    >
                      เดือน
                    </th>
                  )}
                </tr>
                {pivotMonths.length > 0 && (
                  <tr className="border-b border-black/10 bg-slate-100/70 backdrop-blur-sm">
                    {pivotMonths.map((m) => (
                      <th
                        key={m.key}
                        className="border-l border-black/5 px-2 py-2 text-center align-middle text-xs font-semibold whitespace-nowrap text-slate-600"
                      >
                        {m.label}
                      </th>
                    ))}
                  </tr>
                )}
              </thead>
              <tbody>
                {pagedPivotRows.length === 0 && (
                  <tr>
                    <td
                      colSpan={5 + pivotMonths.length}
                      className="px-3 py-8 text-center text-sm text-muted-foreground"
                    >
                      ไม่พบข้อมูลที่ตรงกับตัวกรอง
                    </td>
                  </tr>
                )}
                {pageGroups.map((g, gi) =>
                  g.rows.map((r, ri) => (
                    <tr
                      key={`${safePage}-${gi}-${ri}`}
                      className="border-b border-black/5 transition-colors hover:bg-black/5"
                    >
                      {ri === 0 && (
                        <td
                          rowSpan={g.rows.length}
                          className="break-words px-3 py-2 text-left align-middle text-xs font-medium text-slate-700"
                        >
                          {g.cat}
                        </td>
                      )}
                      <td className="overflow-hidden whitespace-nowrap px-3 py-2 text-left align-middle text-xs font-medium text-slate-700">
                        {r.รหัสบัญชี}
                      </td>
                      <td className="break-words border-r border-black/10 px-3 py-2 text-left align-middle text-xs text-slate-800">
                        {r.รายการบัญชี}
                      </td>
                      {pivotMonths.length > 0 && (
                        <td
                          className={cn(
                            "border-l border-black/10 bg-blue-500/10 px-2 py-2 text-center align-middle text-xs font-bold whitespace-nowrap",
                            r.plan === 0 ? "text-slate-400" : "text-blue-700",
                          )}
                        >
                          {r.plan !== 0 ? formatCurrencyFull(r.plan) : ""}
                        </td>
                      )}
                      {pivotMonths.length > 0 && (
                        <td
                          className={cn(
                            "border-l border-black/10 bg-emerald-500/10 px-2 py-2 text-center align-middle text-xs font-bold whitespace-nowrap",
                            r.total === 0
                              ? "text-slate-400"
                              : r.ประเภท === "รายรับ"
                                ? "text-emerald-700"
                                : "text-orange-700",
                          )}
                        >
                          {r.total !== 0 ? formatCurrencyFull(r.total) : ""}
                        </td>
                      )}
                      {pivotMonths.map((m) => {
                        const v = r.values.get(m.key) ?? 0;
                        return (
                          <td
                            key={m.key}
                            className={cn(
                              "border-l border-black/5 px-2 py-2 text-center align-middle text-xs font-medium whitespace-nowrap",
                              v === 0
                                ? "text-slate-400"
                                : r.ประเภท === "รายรับ"
                                  ? "text-emerald-700"
                                  : "text-orange-700",
                            )}
                          >
                            {v !== 0 ? formatCurrencyFull(v) : ""}
                          </td>
                        );
                      })}
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {pivotView.length > PAGE_SIZE && (
            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                แสดง {safePage * PAGE_SIZE + 1}–{Math.min((safePage + 1) * PAGE_SIZE, pivotView.length)} จาก {pivotView.length} รายการ
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTablePage((p) => Math.max(0, p - 1))}
                  disabled={safePage === 0}
                  className="glass-input px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-black/10 disabled:opacity-30"
                >
                  ก่อนหน้า
                </button>
                {Array.from({ length: tableTotalPages }, (_, i) => i)
                  .filter((i) => {
                    if (tableTotalPages <= 7) return true;
                    if (i === 0 || i === tableTotalPages - 1) return true;
                    if (Math.abs(i - safePage) <= 1) return true;
                    return false;
                  })
                  .reduce<(number | "ellipsis")[]>((acc, i, idx, arr) => {
                    if (idx > 0 && typeof arr[idx - 1] === "number" && i - (arr[idx - 1] as number) > 1) {
                      acc.push("ellipsis");
                    }
                    acc.push(i);
                    return acc;
                  }, [])
                  .map((item, idx) =>
                    item === "ellipsis" ? (
                      <span key={`e${idx}`} className="px-1 text-xs text-muted-foreground">…</span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setTablePage(item)}
                        className={cn(
                          "min-w-[28px] rounded-lg px-2 py-1 text-xs font-medium transition-colors",
                          item === safePage
                            ? "bg-primary/20 text-primary"
                            : "text-muted-foreground hover:bg-black/5",
                        )}
                      >
                        {item + 1}
                      </button>
                    ),
                  )}
                <button
                  type="button"
                  onClick={() => setTablePage((p) => Math.min(tableTotalPages - 1, p + 1))}
                  disabled={safePage >= tableTotalPages - 1}
                  className="glass-input px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-black/10 disabled:opacity-30"
                >
                  ถัดไป
                </button>
              </div>
            </div>
          )}
        </div>

        </>}

        {/* ── Footer ─────────────────────── */}
        <footer className="pb-4">
          <div className="mb-3 h-px bg-gradient-to-r from-transparent via-black/10 to-transparent" />
          <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground/70">
            <img src="/logo.svg" alt="" className="size-5 shrink-0" />
            <span>
              อัปเดตครั้งสุดท้าย {data?.lastUpdated?.toLocaleString("th-TH") ?? "—"} · แผนรายรับ–รายจ่าย เงินบำรุงโรงพยาบาลนางรอง ปีงบประมาณ {fiscalYear}
            </span>
          </div>
        </footer>
        </>}
        </div>
      </main>
    </div>
  );
}
