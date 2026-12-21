"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui";
import { useNotifications } from "@/lib/notificationContext";
import { exportSicknessExcel, exportSicknessJpg } from "./sicknessExport";
import type { Employee } from "@/types";
import {
  addDays,
  addMonths,
  computeSickness,
  monthLabel,
  type SssContributionMonth,
  type SssReference,
} from "@/lib/sss/compute";
import { num, peso, useBenefitLogs, useEmployeeSss, useManualContributions } from "./shared";

/* The app's deep teal for the bands (white text), soft teal tints for cells, in both themes. */
const BAND = "bg-[#0E5E56] text-white dark:bg-[#0F6A61] dark:text-white";
const CELL = "bg-[#E4F0EE] dark:bg-[#1D3634]";
const PICKED = "bg-[#D3EAE5] dark:bg-[#21413D]";
const INPUT =
  "h-8 w-full rounded-md border border-[#B9DAD3] bg-[#F1F8F6] px-2 text-sm text-ink outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/15 dark:border-[#2E4F4B] dark:bg-[#18292A]";

/** "Jul-25", as the coverage column shows months. */
const shortMonth = (ym: string) =>
  `${new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1).toLocaleDateString("en-US", { month: "short" })}-${ym.slice(2, 4)}`;

/** SSS Sickness Benefits Computation — laid out like the "Employee" sheet of HR's workbook. */
export function SicknessForm({
  employees,
  months,
  reference,
}: {
  employees: Employee[];
  months: SssContributionMonth[];
  reference: SssReference;
}) {
  const who = useEmployeeSss(employees, months);
  const [dateOfSickness, setDateOfSickness] = useState("");
  const [days, setDays] = useState("");
  /** Contribution typed over the uploaded list, per month. */
  /** Months typed in for this employee, saved so they're there next time. */
  const manual = useManualContributions(who.sss, who.name);
  /** What's being typed in a cell, until it's saved on leaving the cell. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [fillValue, setFillValue] = useState("");
  const contribution = (m: string) => manual.get(m) ?? who.byMonth.get(m) ?? null;
  const commit = (m: string) => {
    if (!(m in drafts)) return;
    const typed = drafts[m].trim();
    const value = typed === "" ? null : num(typed);
    // Typing the list's own figure back in is not a manual entry.
    manual.set(m, value !== null && value === who.byMonth.get(m) ? null : value);
    setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== m)));
  };
  const result = computeSickness({
    dateOfSickness,
    daysApproved: num(days),
    contribution,
    reference,
  });
  const last = result?.months[11]?.month;
  const semesterStart = last ? addMonths(last, 4) : "";

  const label = "py-1.5 pr-4 text-sm font-semibold text-ink";
  const sheet = useRef<HTMLDivElement>(null);
  const { notify } = useNotifications();
  const [exporting, setExporting] = useState<"" | "jpg" | "xlsx">("");
  const { save } = useBenefitLogs();

  /** Keeps this computation on record; Reports by Date lists it by the days it covers. */
  function saveToReports() {
    const daysApproved = num(days);
    if (!result || !who.name.trim() || !dateOfSickness || !daysApproved) {
      notify("Enter the employee, Date of Sickness and No. of Days Approved first.", "warn");
      return;
    }
    save({
      type: "sickness",
      employeeId: who.employee?.id,
      name: who.name.trim(),
      position: who.employee?.position || "",
      department: who.employee?.department || "",
      sssNumber: who.sss,
      employeeNo: who.employeeNo,
      dateOfSickness,
      daysApproved,
      coverageStart: dateOfSickness,
      coverageEnd: addDays(dateOfSickness, daysApproved - 1),
      totalMsc: result.totalMsc,
      dailyAllowance: result.dailyAllowance,
      sicknessAllowance: result.allowance,
    });
    notify(`Saved ${who.name}'s sickness benefit to Reports`, "created");
  }

  async function exportAs(kind: "jpg" | "xlsx") {
    if (!result) {
      notify("Pick the employee and enter the Date of Sickness first.", "warn");
      return;
    }
    setExporting(kind);
    try {
      if (kind === "jpg" && sheet.current) {
        // Captured in whichever theme is on screen — light or dark — on that theme's background.
        const background = getComputedStyle(sheet.current).backgroundColor;
        await exportSicknessJpg(sheet.current, who.name || "Employee", background);
      } else {
        await exportSicknessExcel(
          {
            name: who.name,
            sss: who.sss,
            employeeNo: who.employeeNo,
            dateOfSickness,
            days,
          },
          result,
        );
      }
      notify(
        `Exported SSS Sickness Benefits (${kind === "jpg" ? "JPG, HD" : "Excel"})`,
        "created",
      );
    } catch (err) {
      notify(
        `Could not export: ${err instanceof Error ? err.message : "unknown error"}`,
        "warn",
      );
    } finally {
      setExporting("");
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="secondary"
          disabled={!!exporting}
          onClick={() => void exportAs("jpg")}
        >
          {exporting === "jpg" ? "Exporting…" : "Export JPG (HD)"}
        </Button>
        <Button variant="ghost" onClick={saveToReports} title="Keep this computation on record and list it in Reports by Date">
          Save to Reports
        </Button>
        <Button disabled={!!exporting} onClick={() => void exportAs("xlsx")}>
          {exporting === "xlsx" ? "Exporting…" : "Export Excel"}
        </Button>
      </div>
      <div
        ref={sheet}
        className="overflow-hidden rounded-2xl border border-[#B9DAD3] bg-surface shadow-sm dark:border-[#2E4F4B]"
      >
        {/* Title band */}
        <div className={`${BAND} px-6 py-5 text-center`}>
          <p className="font-premium text-lg font-bold tracking-wide">
            SSS Sickness Benefits Computation
          </p>
          <p className="mt-0.5 text-[11px] font-medium opacity-70">
            Six highest Monthly Salary Credits in the 12 months before the
            semester of sickness
          </p>
        </div>

        <div className="flex flex-col gap-6 p-5 sm:p-6">
          {/* Employee details, label beside value like the sheet */}
          <div className="grid max-w-2xl grid-cols-[170px_1fr] items-center gap-x-2 gap-y-1.5">
            <span className={label}>Name</span>
            <div>{who.parts.name}</div>
            <span className={label}>SSS Number</span>
            <div>
              {who.parts.sss}
              {who.parts.sssNote && (
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  {who.parts.sssNote}
                </p>
              )}
            </div>
            <span className={label}>Employee Number</span>
            <div>{who.parts.employeeNo}</div>
            <span className={label}>Date of Sickness</span>
            <input
              type="date"
              className={INPUT}
              value={dateOfSickness}
              onChange={(e) => setDateOfSickness(e.target.value)}
            />
            <span className="h-2" />
            <span className="h-2" />
            <span className={label}>No. of Days Approved</span>
            <input
              inputMode="numeric"
              className={`${INPUT} max-w-[120px] text-right`}
              value={days}
              placeholder="15"
              onChange={(e) => setDays(e.target.value)}
            />
            {semesterStart && (
              <>
                <span className={`${label} text-ink-muted`}>
                  Applicable Months
                </span>
                <span className="text-xs text-ink-muted">
                  {monthLabel(result!.months[0].month)} – {monthLabel(last!)} ·
                  before the semester {monthLabel(semesterStart)} –{" "}
                  {monthLabel(addMonths(semesterStart, 5))}
                </span>
              </>
            )}
          </div>

          {result && result.months.every((m) => m.contribution === null) && who.sss && (
          // No Realcognita contributions in the window: say why, and what to do.
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-ink">
            <p className="font-semibold text-amber-700 dark:text-amber-300">
              No contributions found for {who.name || "this employee"} from {monthLabel(result.months[0].month)} to{" "}
              {monthLabel(result.months[11].month)}.
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              {who.byMonth.size > 0
                ? `On Realcognita's SSS lists from ${monthLabel([...who.byMonth.keys()].sort()[0])} only — `
                : "Not on any uploaded SSS list — "}
              the 12 months before the semester of sickness fall before that. Contributions from a previous employer are not
              on Realcognita&apos;s lists: type them into the table below from the member&apos;s SSS contribution record.
            </p>
          </div>
        )}
        {result ? (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
              {/* Left: Six Highest MSC and the computation */}
              <div className="flex flex-col gap-5">
                <div className="overflow-hidden rounded-xl border border-[#B9DAD3] dark:border-[#2E4F4B]">
                  <div
                    className={`${BAND} px-4 py-2 text-center text-sm font-bold`}
                  >
                    Six Highest Monthly Salary Credits (MSC)
                  </div>
                  <table className="w-full text-sm">
                    <tbody>
                      {Array.from({ length: 6 }, (_, i) => result.six[i]).map(
                        (s, i) => (
                          <tr key={i}>
                            <td className="w-1/2 px-4 py-1.5 text-right text-ink">
                              {s ? monthLabel(s.month) : "—"}
                            </td>
                            <td
                              className={`px-4 py-1.5 text-right tabular-nums text-ink ${i === 5 ? "border-b-2 border-ink/70" : ""}`}
                            >
                              {s ? peso(s.msc) : ""}
                            </td>
                          </tr>
                        ),
                      )}
                      <tr>
                        <td />
                        <td className="px-4 py-2 text-right font-bold tabular-nums text-ink">
                          {result.totalMsc === null ? (
                            <span className="text-xs font-normal text-warn">
                              Needs 6 months
                            </span>
                          ) : (
                            peso(result.totalMsc)
                          )}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <table className="w-full text-sm">
                  <tbody>
                    {[
                      [
                        "Total Monthly Salary Credit",
                        peso(result.totalMsc),
                        "/ 180 days =",
                        peso(result.averageDaily),
                        false,
                      ],
                      [
                        "Average Daily Salary Credit",
                        peso(result.averageDaily),
                        "* 90% =",
                        peso(result.dailyAllowance),
                        false,
                      ],
                      [
                        "Daily Sickness Allowance",
                        peso(result.dailyAllowance),
                        days ? `* ${days} days =` : "* days =",
                        peso(result.allowance),
                        true,
                      ],
                    ].map(([name, a, op, b, total]) => (
                      <tr
                        key={String(name)}
                        className={total ? "border-t-8 border-transparent" : ""}
                      >
                        <td className="py-1.5 pr-2 font-semibold text-ink">
                          {name}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-ink">
                          {a}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-ink-muted">
                          {op}
                        </td>
                        <td
                          className={`rounded-md px-3 py-1.5 text-right tabular-nums ${
                            total && b ? `${BAND} text-base font-bold` : "text-ink"
                          }`}
                        >
                          {b}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Right: 12-Month Coverage / Contribution Input */}
              <div className="overflow-hidden rounded-xl border border-[#B9DAD3] dark:border-[#2E4F4B]">
                <div
                  className={`${BAND} px-4 py-2 text-center text-sm font-bold`}
                >
                  12-Month Coverage / Contribution Input
                </div>
                <div
                  data-no-export="true"
                  className={`${CELL} flex flex-wrap items-center gap-2 border-b border-[#DCEDE9] px-3 py-2 text-xs dark:border-[#263B3A]`}
                >
                  <span className="font-semibold text-ink">Manual input:</span>
                  <span className="text-ink-muted">type any month below, or fill the empty ones</span>
                  <input
                    className={`${INPUT} h-7 w-28 text-right`}
                    placeholder="e.g. 5,280.00"
                    value={fillValue}
                    onChange={(e) => setFillValue(e.target.value)}
                  />
                  <button
                    type="button"
                    disabled={!manual.ready || num(fillValue) === null}
                    onClick={() => {
                      const v = num(fillValue);
                      if (v === null) return;
                      manual.setMany(
                        Object.fromEntries(result.months.filter((m) => m.contribution === null).map((m) => [m.month, v]))
                      );
                      setFillValue("");
                    }}
                    className="rounded-md bg-[#0E5E56] px-2.5 py-1 font-semibold text-white disabled:opacity-40"
                  >
                    Fill empty months
                  </button>
                  {Object.keys(manual.months).length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm("Remove every month typed in for this employee?")) manual.clear();
                      }}
                      className="ml-auto font-semibold text-warn hover:underline"
                    >
                      Clear manual entries ({Object.keys(manual.months).length})
                    </button>
                  )}
                  {!manual.ready && <span className="w-full text-warn">Pick the employee or enter the SSS Number first.</span>}
                </div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className={`${CELL} text-xs font-bold text-ink`}>
                      <th className="px-3 py-2 text-center">Month</th>
                      <th className="px-3 py-2 text-right">
                        Total SSS Contribution
                      </th>
                      <th className="px-3 py-2 text-right">Regular SS MSC</th>
                      <th className="px-3 py-2 text-right">Selection Rank</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.months.map((m) => {
                      const picked = m.rank !== null;
                      return (
                        <tr
                          key={m.month}
                          className={`border-t border-[#DCEDE9] dark:border-[#263B3A] ${picked ? PICKED : ""}`}
                        >
                          <td
                            className={`px-3 py-1 text-center ${picked ? "font-bold text-ink" : "text-ink-muted"}`}
                          >
                            {shortMonth(m.month)}
                          </td>
                          <td className="px-3 py-1 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <span
                                data-no-export="true"
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                  manual.get(m.month) !== null
                                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                    : who.byMonth.has(m.month)
                                      ? "bg-[#D3EAE5] text-[#0E5E56] dark:bg-[#21413D] dark:text-[#9FE3D6]"
                                      : "hidden"
                                }`}
                              >
                                {manual.get(m.month) !== null ? "Manual" : "SSS list"}
                              </span>
                              <input
                                className={`${INPUT} max-w-[130px] text-right tabular-nums ${picked ? "font-semibold" : ""} ${
                                  manual.get(m.month) !== null ? "border-amber-400 dark:border-amber-500/60" : ""
                                }`}
                                value={m.month in drafts ? drafts[m.month] : m.contribution === null ? "" : peso(m.contribution)}
                                placeholder="0.00"
                                disabled={!manual.ready}
                                title={
                                  who.byMonth.has(m.month)
                                    ? "From the SSS contribution list — type to override"
                                    : "Not on the list — type the contribution from the member's SSS record"
                                }
                                onChange={(e) => setDrafts((d) => ({ ...d, [m.month]: e.target.value }))}
                                onBlur={() => commit(m.month)}
                                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                              />
                            </div>
                            {m.contribution !== null && m.contribution > 0 && m.regularMsc === null && (
                              <p data-no-export="true" className="mt-0.5 text-[10px] text-warn">
                                Not an amount in the SSS table — check it
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-1 text-right font-semibold tabular-nums text-ink">
                            {picked ? peso(m.selectedMsc) : ""}
                          </td>
                          <td className="px-3 py-1 text-right font-bold tabular-nums text-ink">
                            {m.rank ?? ""}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-[#B9DAD3] px-4 py-8 text-center text-sm text-ink-muted dark:border-[#2E4F4B]">
              Pick the employee and enter the Date of Sickness — the 12-month
              coverage, six highest MSC and allowance fill in automatically.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
