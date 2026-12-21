"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui";
import { useNotifications } from "@/lib/notificationContext";
import { exportMaternityExcel, exportSheetJpg } from "./sicknessExport";
import type { Employee } from "@/types";
import { Input } from "@/components/ui";
import { addDays, computeMaternity, MATERNITY_DAYS, monthLabel, type SssContributionMonth, type SssReference } from "@/lib/sss/compute";
import { Block, num, peso, SheetTitle, useBenefitLogs, useEmployeeSss } from "./shared";

/** SSS Maternity Benefits Computation — the "Employee" sheet of HR's maternity workbook. */
export function MaternityForm({
  employees,
  months,
  reference,
}: {
  employees: Employee[];
  months: SssContributionMonth[];
  reference: SssReference;
}) {
  const who = useEmployeeSss(employees, months);
  const [deliveryDate, setDeliveryDate] = useState("");
  /** Gross typed per employee; otherwise the employee's Total Monthly Gross Compensation. */
  const [grossTyped, setGrossTyped] = useState<Record<string, string>>({});
  const [phic, setPhic] = useState("");
  const [hdmf, setHdmf] = useState("200");
  const [overrides, setOverrides] = useState<Record<string, string>>({});

  const grossKey = who.employee?.id || "_";
  const gross = grossTyped[grossKey] ?? (who.employee?.totalMonthlyGrossCompensation || "");
  const setGross = (v: string) => setGrossTyped((g) => ({ ...g, [grossKey]: v }));

  const contribution = (m: string) => (m in overrides ? num(overrides[m]) : (who.byMonth.get(m) ?? null));
  const r = computeMaternity({
    deliveryDate,
    monthlyGross: num(gross),
    phic: num(phic),
    hdmf: num(hdmf),
    contribution,
    reference,
  });

  const line = "flex items-center justify-between gap-3 border-t border-border px-3 py-2 text-sm first:border-t-0";
  const sheet = useRef<HTMLDivElement>(null);
  const { notify } = useNotifications();
  const [exporting, setExporting] = useState<"" | "jpg" | "xlsx">("");
  const { save } = useBenefitLogs();

  /** Keeps this computation on record; Reports by Date lists it by the 105 days it covers. */
  function saveToReports() {
    if (!r || !who.name.trim() || !deliveryDate) {
      notify("Enter the employee and the Expected Delivery Date first.", "warn");
      return;
    }
    save({
      type: "maternity",
      employeeId: who.employee?.id,
      name: who.name.trim(),
      position: who.employee?.position || "",
      department: who.employee?.department || "",
      sssNumber: who.sss,
      employeeNo: who.employeeNo,
      deliveryDate,
      semester: r.semester,
      coverageStart: deliveryDate,
      coverageEnd: addDays(deliveryDate, MATERNITY_DAYS - 1),
      monthlyGross: num(gross),
      totalMsc: r.totalMsc,
      maternityBenefit: r.maternityBenefit === null ? null : Math.round(r.maternityBenefit * 100) / 100,
      fullPay: r.fullPay,
      governmentTotal: r.governmentTotal,
      salaryDifferential: r.salaryDifferential,
    });
    notify(`Saved ${who.name}'s maternity benefit to Reports`, "created");
  }
  const fileName = `SSS Maternity Benefits - ${(who.name || "Employee").replace(/[\\/:*?"<>|]+/g, " ").trim()}`;

  async function exportAs(kind: "jpg" | "xlsx") {
    if (!r) {
      notify("Pick the employee and enter the Expected Delivery Date first.", "warn");
      return;
    }
    setExporting(kind);
    try {
      if (kind === "jpg" && sheet.current) {
        // HD (3×), in whichever theme is on screen, on that theme's background.
        await exportSheetJpg(sheet.current, `${fileName}.jpg`, getComputedStyle(sheet.current).backgroundColor);
      } else {
        await exportMaternityExcel(
          { name: who.name, sss: who.sss, employeeNo: who.employeeNo, deliveryDate, gross: num(gross), phic: num(phic), hdmf: num(hdmf) },
          r
        );
      }
      notify(`Exported SSS Maternity Benefits (${kind === "jpg" ? "JPG, HD" : "Excel"})`, "created");
    } catch (err) {
      notify(`Could not export: ${err instanceof Error ? err.message : "unknown error"}`, "warn");
    } finally {
      setExporting("");
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" disabled={!!exporting} onClick={() => void exportAs("jpg")}>
          {exporting === "jpg" ? "Exporting…" : "Export JPG (HD)"}
        </Button>
        <Button variant="ghost" onClick={saveToReports} title="Keep this computation on record and list it in Reports by Date">
          Save to Reports
        </Button>
        <Button disabled={!!exporting} onClick={() => void exportAs("xlsx")}>
          {exporting === "xlsx" ? "Exporting…" : "Export Excel"}
        </Button>
      </div>
    <div ref={sheet} className="flex flex-col gap-5 bg-surface p-1">
      <SheetTitle>SSS Maternity Benefits Computation</SheetTitle>
      {who.fields}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
          Expected Delivery Date
          <Input type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
          Monthly Gross Salary
          <Input inputMode="decimal" value={gross} placeholder="e.g. 26,250.00" onChange={(e) => setGross(e.target.value)} />
        </label>
        <div className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
          Semester of Contingency
          <div className="flex h-9 items-center rounded-lg border border-border bg-background px-3 text-sm font-normal text-ink">
            {r?.semester || "Enter the Expected Delivery Date"}
          </div>
        </div>
      </div>

      {r && (
        <>
          {/* Government share for 3 months: SSS (from the 2025 schedule) + PHIC + HDMF. */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="overflow-hidden rounded-xl border border-border">
              <div className={line}>
                <span className="font-semibold text-ink">SSS:</span>
                <span className="tabular-nums text-ink">{peso(r.sss)}</span>
              </div>
              <div className={line}>
                <span className="font-semibold text-ink">PHIC:</span>
                <Input className="h-8 w-32 text-right" inputMode="decimal" value={phic} placeholder="0.00" onChange={(e) => setPhic(e.target.value)} />
              </div>
              <div className={line}>
                <span className="font-semibold text-ink">HDMF:</span>
                <Input className="h-8 w-32 text-right" inputMode="decimal" value={hdmf} onChange={(e) => setHdmf(e.target.value)} />
              </div>
              <div className={line}>
                <span className="text-ink-muted">{r.government === null ? "" : `${peso(r.government)}*3`}</span>
              </div>
              <div className={`${line} bg-accent-soft font-bold`}>
                <span className="text-ink">TOTAL:</span>
                <span className="tabular-nums text-accent">{peso(r.governmentTotal)}</span>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-border">
              <div className="bg-accent-soft px-3 py-2 text-xs font-bold uppercase tracking-wider text-accent">Full pay</div>
              <div className={line}>
                <span className="text-ink">Monthly gross salary x 12 / 260</span>
                <span className="tabular-nums text-ink">{peso(r.fullPayDaily)}</span>
              </div>
              <div className={line}>
                <span className="text-ink">{r.fullPayDaily === null ? "x 260" : `${peso(r.fullPayDaily)} x 260`}</span>
                <span className="tabular-nums text-ink">{peso(r.fullPayAnnual)}</span>
              </div>
              <div className={line}>
                <span className="text-ink">x 105/360</span>
                <span className="tabular-nums text-ink">{peso(r.fullPay)}</span>
              </div>
              <div className={`${line} border-t-2`}>
                <span className="text-ink">Full pay</span>
                <span className="tabular-nums text-ink">{peso(r.fullPay)}</span>
              </div>
              <div className={line}>
                <span className="text-ink">Government (3 months)</span>
                <span className="tabular-nums text-ink">{peso(r.governmentTotal)}</span>
              </div>
              <div className={`${line} bg-accent-soft font-bold`}>
                <span className="text-ink">Salary differential</span>
                <span className="tabular-nums text-accent">{peso(r.salaryDifferential)}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <div className="flex flex-col gap-4">
              <Block title="Six Highest Contingency">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-background text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="px-3 py-2 text-left">Month</th>
                      <th className="px-3 py-2 text-right">Monthly Salary Credit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from({ length: 6 }, (_, i) => r.six[i]).map((s, i) => (
                      <tr key={i} className="border-t border-border">
                        <td className="px-3 py-1.5 text-ink">{s ? monthLabel(s.month) : "—"}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-ink">{s ? peso(s.msc) : ""}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-border bg-background font-bold">
                      <td className="px-3 py-1.5 text-ink">Total</td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-ink">{peso(r.totalMsc)}</td>
                    </tr>
                  </tbody>
                </table>
              </Block>
              <div className="overflow-hidden rounded-xl border border-border">
                <table className="w-full text-sm">
                  <tbody>
                    <tr>
                      <td className="px-3 py-2 text-ink">Total Monthly Salary Credit</td>
                      <td className="px-3 py-2 text-right text-ink-muted">
                        {r.totalMsc ? `${r.totalMsc.toLocaleString("en-US")} / 180 =` : ""}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-ink">{peso(r.averageDaily)}</td>
                    </tr>
                    <tr className="border-t border-border">
                      <td className="px-3 py-2 text-ink">Average daily salary credit</td>
                      <td />
                      <td className="px-3 py-2 text-right tabular-nums text-ink">{peso(r.averageDaily)}</td>
                    </tr>
                    <tr className="border-t border-border bg-accent-soft font-bold">
                      <td className="px-3 py-2 text-ink">Daily Maternity Allowance</td>
                      <td className="px-3 py-2 text-right font-normal text-ink-muted">
                        {r.averageDaily === null ? "" : `${peso(r.averageDaily)} * 105 days =`}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-accent">{peso(r.maternityBenefit)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <Block title="12-Month Coverage / Contribution">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-background text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="px-3 py-2 text-left">Month</th>
                    <th className="px-3 py-2 text-right">Total SSS Contribution</th>
                    <th className="px-3 py-2 text-right">Regular SS MSC</th>
                    <th className="px-3 py-2 text-center">Rank</th>
                  </tr>
                </thead>
                <tbody>
                  {r.months.map((m) => (
                    <tr key={m.month} className={`border-t border-border ${m.rank ? "bg-emerald-50 dark:bg-emerald-900/20" : ""}`}>
                      <td className="px-3 py-1 text-ink">{monthLabel(m.month)}</td>
                      <td className="px-3 py-1 text-right">
                        <Input
                          className="h-8 w-28 text-right tabular-nums"
                          value={m.month in overrides ? overrides[m.month] : m.contribution === null ? "" : String(m.contribution)}
                          placeholder="—"
                          title={who.byMonth.has(m.month) ? "From the SSS contribution list — type to override" : "Not on the list — type it in"}
                          onChange={(e) => setOverrides((o) => ({ ...o, [m.month]: e.target.value }))}
                        />
                      </td>
                      <td className="px-3 py-1 text-right tabular-nums text-ink">{m.rank ? peso(m.regularMsc) : ""}</td>
                      <td className="px-3 py-1 text-center font-semibold text-accent">{m.rank ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Block>
          </div>
        </>
      )}
    </div>
    </div>
  );
}
