import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { ensureThaiFont } from "./pdfFont.ts";
import { formatCurrencyFull } from "./format.ts";

export interface TableExportRow {
  หมวด: string;
  รหัสบัญชี: string;
  รายการบัญชี: string;
  values: ReadonlyMap<string, number>;
  plan: number;
  total: number;
}

export interface TableExportMonth {
  key: string;
  label: string;
}

// Scope only the records card, without changing the annual plan or global filters.
// Include all recorded months from the fiscal-year start through the chosen month.
// Explicit zero values remain valid rows; a missing record is not invented.
export function scopeTableRowsByMonth<T extends { values: Map<string, number>; total: number }>(
  rows: T[],
  month: string,
): T[] {
  if (month === "all") return rows;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return [];
  const [year, monthNumber] = month.split("-").map(Number);
  const fiscalStart = `${monthNumber >= 10 ? year : year - 1}-10`;
  return rows.flatMap(row => {
    const values = new Map([...row.values].filter(([key]) => key >= fiscalStart && key <= month));
    if (!values.size) return [];
    const total = [...values.values()].reduce((sum, amount) => sum + amount, 0);
    return [{ ...row, values, total }];
  });
}

export function resolveTableMonth(month: string, availableMonths: readonly TableExportMonth[]): string {
  return availableMonths.some(m => m.key === month) ? month : "all";
}

type Cell = string | number;

// Keep the same ordering, fiscal year, amounts, and month selection as the table.
// The caller supplies the complete search result, not just the current page.
export function buildTableExportMatrix(
  rows: readonly TableExportRow[],
  months: readonly TableExportMonth[],
  fiscalYear: number,
): { headers: string[]; rows: Cell[][] } {
  const amount = (n: number): Cell => n === 0 ? "" : n;
  return {
    headers: ["หมวด", "รหัสบัญชี", "รายการบัญชี", `แผนปี ${fiscalYear}`, "รวม", ...months.map(m => m.label)],
    rows: rows.map(r => [
      r.หมวด, r.รหัสบัญชี, r.รายการบัญชี, amount(r.plan), amount(r.total),
      ...months.map(m => amount(r.values.get(m.key) ?? 0)),
    ]),
  };
}

export function buildTableCsv(
  rows: readonly TableExportRow[],
  months: readonly TableExportMonth[],
  fiscalYear: number,
): string {
  const matrix = buildTableExportMatrix(rows, months, fiscalYear);
  // Retain numeric amounts as numeric fields (no thousands separators).
  // Protect text fields that spreadsheet software might interpret as formulas.
  const escape = (cell: Cell) => {
    if (typeof cell === "number") return cell.toFixed(2);
    const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(cell) ? "'" + cell : cell;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  return "\uFEFF" + [matrix.headers, ...matrix.rows].map(row => row.map(escape).join(",")).join("\r\n");
}

// At most 3 month columns per section to retain readable type on A4 landscape.
// The identifying columns, annual plan and full selected-period total repeat.
export function splitTableMonths(months: readonly TableExportMonth[]): TableExportMonth[][] {
  if (months.length === 0) return [[]];
  const sections: TableExportMonth[][] = [];
  for (let i = 0; i < months.length; i += 3) sections.push(months.slice(i, i + 3));
  return sections;
}

export function tableExportFilename(fiscalYear: number, extension: "pdf" | "csv", now = new Date(), month = "all"): string {
  const date = now.toLocaleDateString("sv-SE", { timeZone: "Asia/Bangkok" });
  const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? `_through_${month}` : "";
  return `budget_records_${fiscalYear}${period}_${date}.${extension}`;
}

export async function createTablePdf(
  rows: readonly TableExportRow[],
  months: readonly TableExportMonth[],
  fiscalYear: number,
  now = new Date(),
): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const font = await ensureThaiFont(doc);
  if (!font) throw new Error("ไม่สามารถโหลดฟอนต์ภาษาไทยได้ กรุณารีเฟรชหน้าเว็บแล้วลองใหม่");
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const margin = 11;
  const sections = splitTableMonths(months);
  const value = (cell: Cell) => typeof cell === "number" ? formatCurrencyFull(cell) : cell;
  sections.forEach((section, index) => {
    if (index > 0) doc.addPage();
    const matrix = buildTableExportMatrix(rows, section, fiscalYear);
    const monthLabel = section.length ? section.map(m => m.label).join(" / ") : "ไม่มีคอลัมน์เดือน";
    autoTable(doc, {
      startY: 28,
      margin: { top: 28, bottom: 12, left: margin, right: margin },
      tableWidth: 275,
      head: [matrix.headers],
      body: matrix.rows.map(row => row.map(value)),
      showHead: "everyPage",
      rowPageBreak: "avoid",
      styles: { font, fontStyle: "normal", fontSize: 9, cellPadding: 1.5, overflow: "linebreak", valign: "middle", lineWidth: 0.1, lineColor: [220, 228, 229] },
      headStyles: { font, fontStyle: "bold", fillColor: [21, 91, 105], textColor: 255, halign: "center" },
      alternateRowStyles: { fillColor: [245, 249, 248] },
      columnStyles: {
        0: { cellWidth: 34 },
        1: { cellWidth: 32 },
        2: { cellWidth: 60 + 30 * (3 - section.length) },
        3: { cellWidth: 29, halign: "right" },
        4: { cellWidth: 30, halign: "right" },
        ...Object.fromEntries(section.map((_, i) => [i + 5, { cellWidth: 30, halign: "right" as const }])),
      },
      willDrawPage: () => {
        doc.setTextColor(30, 41, 59);
        doc.setFont(font, "bold");
        doc.setFontSize(13);
        doc.text(`บันทึกรายการแผนรายรับ–รายจ่าย เงินบำรุงโรงพยาบาลนางรอง ปีงบประมาณ ${fiscalYear}`, margin, 12);
        doc.setFont(font, "normal");
        doc.setFontSize(9);
        doc.text(`วันที่พิมพ์: ${now.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok" })}  |  ผลการค้นหา: ${rows.length.toLocaleString("th-TH")} รายการ  |  หน่วย: บาท`, margin, 18);
        doc.text(`ชุดเดือน ${index + 1}/${sections.length}: ${monthLabel}  |  คอลัมน์รวมเป็นยอดจริงของช่วงข้อมูลที่เลือกทั้งหมด`, margin, 23);
      },
    });
  });
  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page++) {
    doc.setPage(page);
    doc.setFont(font, "normal");
    doc.setFontSize(8);
    doc.setTextColor(90);
    doc.text(`หน้า ${page} / ${pageCount}`, W / 2, H - 6, { align: "center" });
  }
  return doc;
}
