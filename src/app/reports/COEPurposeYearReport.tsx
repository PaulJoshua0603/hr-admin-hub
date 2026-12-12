"use client";

import { useMemo, useState } from "react";
import { useSupabaseStore } from "@/lib/useSupabaseStore";
import { Button, CollapsibleSection } from "@/components/ui";
import { formatDate } from "@/lib/dates";
import { useNotifications } from "@/lib/notificationContext";
import type { COERequest, Employee } from "@/types";

const key = (name: string) => name.trim().toLowerCase();

/**
 * COE with Purpose — per year: everyone who requested one in the chosen year, how many
 * times, and each request's Date Issued and Purpose. Counted by the date requested.
 */
export function COEPurposeYearReport() {
  const { items: requests } = useSupabaseStore<COERequest>("hr_coe_requests", []);
  const { items: employees } = useSupabaseStore<Employee>("hr_employees", []);
  const { notify } = useNotifications();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [exporting, setExporting] = useState(false);

  const purpose = useMemo(() => requests.filter((r) => r.category !== "endOfEmployment"), [requests]);
  const years = useMemo(() => {
    const set = new Set(purpose.map((r) => +r.dateRequested.slice(0, 4)).filter(Boolean));
    set.add(thisYear);
    return [...set].sort((a, b) => b - a);
  }, [purpose, thisYear]);

  /** One group per employee, most requests first, each request in date order. */
  const groups = useMemo(() => {
    const byName = new Map(employees.map((e) => [key(e.name || ""), e]));
    const map = new Map<string, { name: string; position: string; department: string; rows: COERequest[] }>();
    purpose
      .filter((r) => +r.dateRequested.slice(0, 4) === year)
      .forEach((r) => {
        const k = key(r.employeeName);
        const e = byName.get(k);
        const g = map.get(k) || {
          name: r.employeeName,
          position: r.position || e?.position || "",
          department: r.department || e?.department || "",
          rows: [],
        };
        g.rows.push(r);
        map.set(k, g);
      });
    return [...map.values()]
      .map((g) => ({ ...g, rows: g.rows.sort((a, b) => a.dateRequested.localeCompare(b.dateRequested)) }))
      .sort((a, b) => b.rows.length - a.rows.length || a.name.localeCompare(b.name));
  }, [purpose, employees, year]);
  const total = groups.reduce((n, g) => n + g.rows.length, 0);
  const issued = (r: COERequest) => (r.dateGiven ? formatDate(r.dateGiven, "MMMM d, yyyy") : "Not yet issued");

  async function exportExcel() {
    setExporting(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet(`COE with Purpose ${year}`);
      const solid = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
      const thin = { style: "thin" as const, color: { argb: "FFBFBFBF" } };
      const box = { top: thin, left: thin, bottom: thin, right: thin };
      ws.columns = [{ width: 6 }, { width: 32 }, { width: 32 }, { width: 24 }, { width: 14 }, { width: 22 }, { width: 40 }];
      const title = ws.addRow([`COE with Purpose – ${year}`]);
      ws.mergeCells(title.number, 1, title.number, 7);
      title.getCell(1).font = { bold: true, size: 13, color: { argb: "FF0A2E2A" } };
      title.getCell(1).fill = solid("FFE4F0EE");
      title.getCell(1).alignment = { horizontal: "center" };
      const head = ws.addRow(["No.", "Employee Name", "Position", "Department", "Requests", "Date Issued", "Purpose"]);
      head.eachCell((c) => {
        c.font = { bold: true, color: { argb: "FFFFFFFF" } };
        c.fill = solid("FF0E5E56");
        c.border = box;
        c.alignment = { horizontal: "center", vertical: "middle" };
      });
      groups.forEach((g, gi) => {
        const first = ws.rowCount + 1;
        g.rows.forEach((r, i) => {
          const row = ws.addRow([
            i === 0 ? gi + 1 : "",
            i === 0 ? g.name : "",
            i === 0 ? g.position : "",
            i === 0 ? g.department : "",
            i === 0 ? g.rows.length : "",
            issued(r),
            r.purpose || "",
          ]);
          row.eachCell({ includeEmpty: true }, (c, col) => {
            c.border = box;
            c.alignment = { vertical: "middle", horizontal: col === 1 || col === 5 ? "center" : "left", wrapText: col === 7 };
          });
        });
        // Name, position, department and count once per employee, merged down their rows.
        if (g.rows.length > 1) [1, 2, 3, 4, 5].forEach((c) => ws.mergeCells(first, c, ws.rowCount, c));
      });
      ws.addRow([]);
      const totalRow = ws.addRow([`Total: ${total} request${total === 1 ? "" : "s"} from ${groups.length} employee${groups.length === 1 ? "" : "s"}`]);
      totalRow.getCell(1).font = { bold: true };
      [1, 2, 3].forEach((c) => (totalRow.getCell(c).fill = solid("FFFFFF00")));
      const buffer = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `COE with Purpose - ${year}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify(`Exported COE with Purpose for ${year}`, "created");
    } finally {
      setExporting(false);
    }
  }

  return (
    <CollapsibleSection
      title="COE with Purpose — Yearly Report"
      subtitle="Everyone who requested a COE with Purpose in the selected year, how many times, and each purpose."
      count={total}
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-ink-muted">
          Year
          <select
            value={year}
            onChange={(e) => setYear(+e.target.value)}
            className="h-9 min-w-[120px] rounded-lg border border-border bg-surface px-3 text-sm text-ink outline-none focus:border-accent"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        <p className="mb-2 text-sm font-medium text-ink">
          {total} request{total === 1 ? "" : "s"} · {groups.length} employee{groups.length === 1 ? "" : "s"}
        </p>
        <Button className="ml-auto" onClick={exportExcel} disabled={exporting || total === 0}>
          {exporting ? "Exporting…" : "Export to Excel"}
        </Button>
      </div>

      {groups.length === 0 ? (
        <div className="mt-3 rounded-lg border border-dashed border-border p-6 text-center text-sm text-ink-muted">
          No COE with Purpose requested in {year}.
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          {groups.map((g) => (
            <div key={g.name} className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
              {/* The employee once, with how many requests they made this year. */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border bg-background px-4 py-2.5">
                <span className="font-premium text-sm font-bold text-ink">{g.name}</span>
                <span className="text-xs text-ink-muted">{g.position || "—"}</span>
                <span className="text-xs text-ink-muted">· {g.department || "—"}</span>
                <span
                  className={`ml-auto rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    g.rows.length > 1 ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-accent-soft text-accent"
                  }`}
                >
                  {g.rows.length} request{g.rows.length === 1 ? "" : "s"}
                </span>
              </div>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="w-14 px-4 py-1.5 text-center">No.</th>
                    <th className="w-48 px-4 py-1.5">Date Issued</th>
                    <th className="px-4 py-1.5">Purpose</th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((r, i) => (
                    <tr key={r.id} className="border-t border-border/60">
                      <td className="px-4 py-2 text-center tabular-nums text-ink-muted">{i + 1}</td>
                      <td className={`whitespace-nowrap px-4 py-2 ${r.dateGiven ? "text-ink" : "italic text-ink-muted/60"}`}>
                        {issued(r)}
                      </td>
                      <td className="px-4 py-2 text-ink">{r.purpose || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </CollapsibleSection>
  );
}
