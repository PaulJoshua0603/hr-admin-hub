"use client";

import { useSupabaseStore } from "@/lib/useSupabaseStore";
import { formatAmount } from "@/types";
import { SSS_LOGS_KEY, type SssBenefitLog } from "@/lib/sss/compute";
import { useNotifications } from "@/lib/notificationContext";

const day = (d?: string) =>
  d ? new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
const money = (n?: number | null) => (n === null || n === undefined ? "—" : `₱${formatAmount(n)}`);

/** Every computation saved with "Save to Reports", newest first — remove any saved by mistake. */
export function RecordsPanel() {
  const { items, remove } = useSupabaseStore<SssBenefitLog>(SSS_LOGS_KEY, []);
  const { notify } = useNotifications();
  const logs = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ink-muted">
        Computations kept with <span className="font-semibold text-ink">Save to Reports</span>. They appear in{" "}
        <span className="font-semibold text-ink">Reports → Reports by Date</span> when the days they cover fall in the
        selected dates.
      </p>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[1000px] text-left text-sm">
          <thead>
            <tr className="bg-background text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              <th className="px-3 py-2">Benefit</th>
              <th className="px-3 py-2">Employee</th>
              <th className="px-3 py-2">Position · Department</th>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Date Coverage</th>
              <th className="px-3 py-2 text-right">Amount</th>
              <th className="px-3 py-2">Saved</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {logs.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-ink-muted">
                  Nothing saved yet — use Save to Reports on a Sickness or Maternity computation.
                </td>
              </tr>
            ) : (
              logs.map((l) => (
                <tr key={l.id} className="border-t border-border align-top">
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        l.type === "sickness"
                          ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                          : "bg-pink-500/15 text-pink-700 dark:text-pink-300"
                      }`}
                    >
                      {l.type === "sickness" ? "Sickness" : "Maternity"}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <p className="font-medium text-ink">{l.name}</p>
                    <p className="text-xs text-ink-muted">{l.sssNumber || "—"}</p>
                  </td>
                  <td className="px-3 py-2 text-ink-muted">
                    {l.position || "—"}
                    <br />
                    <span className="text-xs">{l.department || "—"}</span>
                  </td>
                  <td className="px-3 py-2 text-ink-muted">
                    {l.type === "sickness" ? (
                      <>
                        Sick {day(l.dateOfSickness)}
                        <br />
                        <span className="text-xs">{l.daysApproved} days approved</span>
                      </>
                    ) : (
                      <>
                        Delivery {day(l.deliveryDate)}
                        <br />
                        <span className="text-xs">Semester {l.semester}</span>
                      </>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-ink">
                    {day(l.coverageStart)} – {day(l.coverageEnd)}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums text-ink">
                    {money(l.type === "sickness" ? l.sicknessAllowance : l.maternityBenefit)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-ink-muted">{new Date(l.createdAt).toLocaleDateString()}</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        if (!window.confirm(`Remove ${l.name}'s ${l.type} record?`)) return;
                        remove(l.id);
                        notify("Record removed", "deleted");
                      }}
                      className="text-xs text-ink-muted hover:text-warn"
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
