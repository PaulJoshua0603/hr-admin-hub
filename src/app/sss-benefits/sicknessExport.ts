/**
 * Exports of the SSS Sickness Benefits Computation: an HD JPG of the sheet as shown, and
 * an Excel file laid out like HR's workbook sheet (same cells, same bands).
 */
import type { SicknessResult } from "@/lib/sss/compute";
import { monthLabel } from "@/lib/sss/compute";

const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "Employee";

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** The sheet as an image at 3× resolution, in the theme on screen (light or dark). */
export async function exportSicknessJpg(node: HTMLElement, employeeName: string, background = "#ffffff") {
  const { toJpeg } = await import("html-to-image");
  const dataUrl = await toJpeg(node, {
    quality: 0.97,
    pixelRatio: 3,
    backgroundColor: background,
    cacheBust: true,
    filter: (el) => !(el instanceof HTMLElement && el.dataset.noExport === "true"),
  });
  const blob = await (await fetch(dataUrl)).blob();
  download(blob, `SSS Sickness Benefits - ${safe(employeeName)}.jpg`);
}

const shortMonth = (ym: string) =>
  `${new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1).toLocaleDateString("en-US", { month: "short" })}-${ym.slice(2, 4)}`;

/** HR's sheet in Excel: A–C details and Six Highest MSC, E–H the 12-month coverage. */
export async function exportSicknessExcel(
  details: { name: string; sss: string; employeeNo: string; dateOfSickness: string; days: string },
  result: SicknessResult
) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("SSS Sickness Benefits", {
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 1 },
    views: [{ showGridLines: false }],
  });
  const BAND = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFD8E4BC" } };
  const CELL = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFEBF1DE" } };
  const MONEY = "#,##0.00";
  ws.columns = [{ width: 30 }, { width: 18 }, { width: 14 }, { width: 14 }, { width: 12 }, { width: 22 }, { width: 18 }, { width: 16 }];

  ws.mergeCells("A1:H2");
  const title = ws.getCell("A1");
  title.value = "SSS Sickness Benefits Computation";
  title.font = { bold: true, size: 14 };
  title.alignment = { horizontal: "center", vertical: "middle" };
  title.fill = BAND;
  ws.getRow(1).height = 22;
  ws.getRow(2).height = 22;

  const detail = (row: number, label: string, value: string | number | Date, fmt?: string) => {
    ws.getCell(`A${row}`).value = label;
    ws.getCell(`A${row}`).font = { bold: true };
    const c = ws.getCell(`B${row}`);
    c.value = value;
    c.fill = CELL;
    if (fmt) c.numFmt = fmt;
    c.alignment = { horizontal: typeof value === "string" ? "left" : "right" };
  };
  detail(4, "Name", details.name);
  detail(5, "SSS Number", details.sss);
  detail(6, "Employee Number", details.employeeNo);
  if (details.dateOfSickness) {
    const [y, m, d] = details.dateOfSickness.split("-").map(Number);
    detail(7, "Date of Sickness", new Date(Date.UTC(y, m - 1, d)), "dd-mmm-yyyy");
  }
  detail(9, "No. of Days Approved", details.days ? Number(details.days) : "");

  ws.mergeCells("A11:B11");
  ws.getCell("A11").value = "Six Highest Monthly Salary Credits (MSC)";
  ws.mergeCells("E11:H11");
  ws.getCell("E11").value = "12-Month Coverage / Contribution Input";
  ["A11", "E11"].forEach((a) => {
    ws.getCell(a).font = { bold: true };
    ws.getCell(a).alignment = { horizontal: "center" };
    ws.getCell(a).fill = BAND;
  });
  ["Month", "Total SSS Contribution", "Regular SS MSC", "Selection Rank"].forEach((h, i) => {
    const c = ws.getCell(12, 5 + i);
    c.value = h;
    c.font = { bold: true };
    c.fill = CELL;
    c.alignment = { horizontal: i === 0 ? "center" : "right" };
  });

  // Six highest, in month order (rows 13–18), total under a rule (row 19).
  for (let i = 0; i < 6; i++) {
    const s = result.six[i];
    const a = ws.getCell(13 + i, 1);
    const b = ws.getCell(13 + i, 2);
    a.value = s ? monthLabel(s.month) : "";
    a.alignment = { horizontal: "right" };
    b.value = s ? s.msc : "";
    b.numFmt = MONEY;
  }
  ws.getCell("B18").border = { bottom: { style: "thin" } };
  ws.getCell("B19").value = result.totalMsc ?? "";
  ws.getCell("B19").numFmt = MONEY;
  ws.getCell("B19").font = { bold: true };

  // 12 months, rows 13–24; picked months highlighted like the sheet.
  result.months.forEach((m, i) => {
    const r = 13 + i;
    const cells = [ws.getCell(r, 5), ws.getCell(r, 6), ws.getCell(r, 7), ws.getCell(r, 8)];
    cells[0].value = shortMonth(m.month);
    cells[0].alignment = { horizontal: "right" };
    cells[1].value = m.contribution ?? 0;
    cells[1].numFmt = MONEY;
    cells[2].value = m.rank ? m.selectedMsc : "";
    cells[2].numFmt = MONEY;
    cells[3].value = m.rank ?? "";
    if (m.rank) {
      cells.forEach((c) => (c.fill = BAND));
      cells[0].font = { bold: true };
    } else cells[1].fill = CELL;
  });

  // The computation, rows 21, 22 and 24 like the sheet.
  const line = (row: number, label: string, a: number | null, op: string, b: number | null, total = false) => {
    ws.getCell(`A${row}`).value = label;
    ws.getCell(`A${row}`).font = { bold: true };
    ws.getCell(`B${row}`).value = a ?? "";
    ws.getCell(`B${row}`).numFmt = MONEY;
    ws.getCell(`C${row}`).value = op;
    const c = ws.getCell(`D${row}`);
    c.value = b ?? "";
    c.numFmt = MONEY;
    if (total) {
      c.fill = BAND;
      c.font = { bold: true };
    }
  };
  line(21, "Total Monthly Salary Credit", result.totalMsc, "/ 180 days =", result.averageDaily);
  line(22, "Average Daily Salary Credit", result.averageDaily, "* 90% =", result.dailyAllowance);
  line(24, "Daily Sickness Allowance", result.dailyAllowance, details.days ? `* ${details.days} days =` : "* days =", result.allowance, true);

  const buffer = await wb.xlsx.writeBuffer();
  download(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `SSS Sickness Benefits - ${safe(details.name)}.xlsx`
  );
}

/** Any computation sheet as an HD JPG (3×), in the theme on screen. */
export async function exportSheetJpg(node: HTMLElement, fileName: string, background = "#ffffff") {
  const { toJpeg } = await import("html-to-image");
  const dataUrl = await toJpeg(node, {
    quality: 0.97,
    pixelRatio: 3,
    backgroundColor: background,
    cacheBust: true,
    filter: (el) => !(el instanceof HTMLElement && el.dataset.noExport === "true"),
  });
  download(await (await fetch(dataUrl)).blob(), fileName);
}

/** HR's maternity sheet in Excel: A–C the computation, G–J the 12-month coverage. */
export async function exportMaternityExcel(
  details: { name: string; sss: string; employeeNo: string; deliveryDate: string; gross: number | null; phic: number | null; hdmf: number | null },
  r: import("@/lib/sss/compute").MaternityResult
) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("SSS Maternity Benefits", {
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 1 },
    views: [{ showGridLines: false }],
  });
  const BAND = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFD8E4BC" } };
  const CELL = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFEBF1DE" } };
  const MONEY = "#,##0.00";
  ws.columns = [{ width: 34 }, { width: 22 }, { width: 16 }, { width: 4 }, { width: 4 }, { width: 4 }, { width: 12 }, { width: 22 }, { width: 16 }, { width: 8 }];
  const peso = (n: number | null) => (n === null ? "" : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

  ws.mergeCells("A1:J2");
  const title = ws.getCell("A1");
  title.value = "SSS Maternity Benefits Computation";
  title.font = { bold: true, size: 14 };
  title.alignment = { horizontal: "center", vertical: "middle" };
  title.fill = BAND;
  ws.getRow(1).height = 22;
  ws.getRow(2).height = 22;

  const set = (addr: string, value: string | number | Date | null, o: { bold?: boolean; fmt?: string; fill?: typeof BAND; right?: boolean } = {}) => {
    const c = ws.getCell(addr);
    c.value = value ?? "";
    if (o.bold) c.font = { bold: true };
    if (o.fmt) c.numFmt = o.fmt;
    if (o.fill) c.fill = o.fill;
    if (o.right) c.alignment = { horizontal: "right" };
  };
  set("A4", "Name:", { bold: true });
  set("B4", details.name, { fill: CELL });
  set("A5", "SSS Number:", { bold: true });
  set("B5", details.sss, { fill: CELL });
  set("A6", "Employee Number:", { bold: true });
  set("B6", details.employeeNo, { fill: CELL });
  set("A7", "Semester of Contingency", { bold: true });
  set("B7", r.semester, { right: true });
  set("A8", "Expected Delivery Date", { bold: true });
  if (details.deliveryDate) {
    const [y, m, d] = details.deliveryDate.split("-").map(Number);
    set("B8", new Date(Date.UTC(y, m - 1, d)), { fmt: "dd-mmm-yyyy", fill: CELL, right: true });
  }
  set("A9", "Monthly Gross Salary", { bold: true });
  set("B9", details.gross, { fmt: MONEY, fill: CELL });

  set("A11", "SSS:", { bold: true });
  set("B11", r.sss, { fmt: MONEY });
  set("A12", "PHIC:", { bold: true });
  set("B12", details.phic, { fmt: MONEY, fill: CELL });
  set("A13", "HDMF:", { bold: true });
  set("B13", details.hdmf, { fmt: MONEY, fill: CELL });
  ws.getCell("B13").border = { bottom: { style: "thin" } };
  set("A14", r.government === null ? "" : `${peso(r.government)}*3`);
  set("A15", "TOTAL:", { bold: true });
  set("B15", r.governmentTotal, { fmt: MONEY, bold: true, fill: BAND });

  ws.mergeCells("A17:B17");
  set("A17", "Six Highest Contingency", { bold: true, fill: BAND });
  ws.getCell("A17").alignment = { horizontal: "center" };
  set("B18", "Monthly Salary Credit", { bold: true, right: true });
  for (let i = 0; i < 6; i++) {
    const s = r.six[i];
    set(`A${19 + i}`, s ? new Date(+s.month.slice(0, 4), +s.month.slice(5, 7) - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" }) : "");
    set(`B${19 + i}`, s ? s.msc : null, { fmt: MONEY });
  }
  ws.getCell("B24").border = { bottom: { style: "thin" } };
  set("B25", r.totalMsc, { fmt: MONEY, bold: true });

  set("A27", "Total Monthly Salary Credit", { bold: true });
  set("B27", r.totalMsc ? `${r.totalMsc.toLocaleString("en-US")} / 180 =` : "");
  set("C27", r.averageDaily === null ? null : Math.round(r.averageDaily * 100) / 100, { fmt: MONEY });
  set("A29", "Average daily salary credit", { bold: true });
  set("B29", r.averageDaily === null ? null : Math.round(r.averageDaily * 100) / 100, { fmt: MONEY });
  set("A31", "Daily Maternity Allowance", { bold: true });
  set("B31", r.averageDaily === null ? "" : `${peso(r.averageDaily)} * 105 days =`);
  set("C31", r.maternityBenefit === null ? null : Math.round(r.maternityBenefit * 100) / 100, { fmt: MONEY, bold: true, fill: BAND });

  set("A34", "Full pay", { bold: true });
  set("A35", "Monthly gross salary x 12 / 260");
  set("B35", r.fullPayDaily, { fmt: MONEY });
  set("A36", r.fullPayDaily === null ? "x 260" : `${peso(r.fullPayDaily)} x 260`);
  set("B36", r.fullPayAnnual, { fmt: MONEY });
  set("A37", "x 105/360");
  set("B37", r.fullPay, { fmt: MONEY });

  set("A41", "Full pay", { bold: true });
  set("B41", r.fullPay, { fmt: MONEY });
  set("A42", "Government (3 months)", { bold: true });
  set("B42", r.governmentTotal, { fmt: MONEY });
  ws.getCell("B42").border = { bottom: { style: "thin" } };
  set("A43", "Salary differential", { bold: true });
  set("B43", r.salaryDifferential, { fmt: MONEY, bold: true, fill: BAND });

  ws.mergeCells("G17:J17");
  set("G17", "12-Month Coverage/Contribution", { bold: true, fill: BAND });
  ws.getCell("G17").alignment = { horizontal: "center" };
  ["Month", "Total SSS Contribution", "Regular SS MSC", "Rank"].forEach((h, i) => {
    const c = ws.getCell(18, 7 + i);
    c.value = h;
    c.font = { bold: true };
    c.fill = CELL;
    c.alignment = { horizontal: i === 0 ? "center" : "right" };
  });
  r.months.forEach((m, i) => {
    const row = 19 + i;
    const cells = [ws.getCell(row, 7), ws.getCell(row, 8), ws.getCell(row, 9), ws.getCell(row, 10)];
    cells[0].value = shortMonth(m.month);
    cells[0].alignment = { horizontal: "right" };
    cells[1].value = m.contribution ?? "";
    cells[1].numFmt = MONEY;
    cells[2].value = m.rank ? m.regularMsc : "";
    cells[2].numFmt = MONEY;
    cells[3].value = m.rank ?? "";
    if (m.rank) {
      cells.forEach((c) => (c.fill = BAND));
      cells[0].font = { bold: true };
    } else cells[1].fill = CELL;
  });

  const buffer = await wb.xlsx.writeBuffer();
  download(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `SSS Maternity Benefits - ${safe(details.name)}.xlsx`
  );
}
