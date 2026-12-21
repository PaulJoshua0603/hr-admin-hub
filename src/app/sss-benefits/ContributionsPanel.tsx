"use client";

import { useState } from "react";
import { buttonClasses, Input } from "@/components/ui";
import { formatAmount } from "@/types";
import { monthLabel, readEcclPdf, ssDigits, type SssContributionMonth } from "@/lib/sss/compute";
import { useNotifications } from "@/lib/notificationContext";

/**
 * The SSS contribution history the computations read: one Electronic Contribution
 * Collection List per month, uploaded as the PDF SSS issues. Uploading a month again
 * replaces it, so a month is never counted twice.
 */
export function ContributionsPanel({
  months,
  save,
}: {
  months: SssContributionMonth[];
  save: (next: SssContributionMonth[]) => void;
}) {
  const { notify } = useNotifications();
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const sorted = [...months].sort((a, b) => b.month.localeCompare(a.month));

  async function upload(files: File[]) {
    setBusy(true);
    const lines: string[] = [];
    const next = new Map(months.map((m) => [m.id, m]));
    for (const file of files) {
      try {
        const { month, stated } = await readEcclPdf(file);
        const replaced = next.has(month.id);
        next.set(month.id, month);
        const check = stated === null ? "" : stated === month.rows.length ? " ✓ matches the SSS total" : ` ⚠ SSS says ${stated}`;
        lines.push(`${monthLabel(month.month)}: ${month.rows.length} employees${check}${replaced ? " (replaced)" : ""}`);
      } catch (err) {
        lines.push(`${file.name}: ${err instanceof Error ? err.message : "could not be read"}`);
      }
    }
    save([...next.values()]);
    setReport(lines);
    setBusy(false);
    notify(`SSS contributions updated (${files.length} file${files.length === 1 ? "" : "s"})`, "created");
  }

  const q = search.trim().toLowerCase();
  const qDigits = ssDigits(search);
  const history =
    q.length < 3
      ? []
      : sorted
          .map((m) => ({
            month: m.month,
            row: m.rows.find((r) => (qDigits.length >= 6 ? ssDigits(r.ssNumber).includes(qDigits) : r.name.toLowerCase().includes(q))),
          }))
          .filter((x) => x.row);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-ink-muted">
          Upload the monthly <span className="font-semibold text-ink">SSS Electronic Contribution Collection List</span> PDFs
          (several at once is fine). Each employee is matched by SSS Number; uploading a month again replaces it.
        </p>
        <label className={busy ? "cursor-not-allowed" : "cursor-pointer"}>
          <span className={`${buttonClasses("primary")} ${busy ? "pointer-events-none opacity-50" : ""}`}>
            {busy ? "Reading…" : "Upload SSS Contribution PDFs"}
          </span>
          <input
            type="file"
            accept="application/pdf,.pdf"
            multiple
            className="hidden"
            disabled={busy}
            onChange={(e) => {
              const files = [...(e.target.files || [])];
              e.target.value = "";
              if (files.length) void upload(files);
            }}
          />
        </label>
      </div>

      {report.length > 0 && (
        <ul className="rounded-xl border border-accent/30 bg-accent-soft px-4 py-3 text-xs text-ink">
          {report.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead>
            <tr className="bg-background text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              <th className="px-3 py-2">Applicable Month</th>
              <th className="px-3 py-2 text-right">Employees</th>
              <th className="px-3 py-2 text-right">Total Contributions</th>
              <th className="px-3 py-2">File</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-ink-muted">
                  No contribution lists yet — upload the 2025 and 2026 PDFs.
                </td>
              </tr>
            ) : (
              sorted.map((m) => (
                <tr key={m.id} className="border-t border-border">
                  <td className="px-3 py-2 font-medium text-ink">{monthLabel(m.month)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{m.rows.length}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    ₱{formatAmount(m.rows.reduce((s, r) => s + r.total, 0))}
                  </td>
                  <td className="max-w-[280px] truncate px-3 py-2 text-xs text-ink-muted" title={m.source}>
                    {m.source}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(`Remove ${monthLabel(m.month)}?`)) save(months.filter((x) => x.id !== m.id));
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

      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
          Check an employee&apos;s contributions
          <Input className="max-w-sm" placeholder="Surname or SSS Number" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        {q.length >= 3 && (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="bg-background text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  <th className="px-3 py-2">Month</th>
                  <th className="px-3 py-2">Name on List</th>
                  <th className="px-3 py-2">SSS Number</th>
                  <th className="px-3 py-2 text-right">SS</th>
                  <th className="px-3 py-2 text-right">EC</th>
                  <th className="px-3 py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {history.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-center text-ink-muted">
                      Not found on the uploaded lists.
                    </td>
                  </tr>
                ) : (
                  history.map(({ month, row }) => (
                    <tr key={month} className="border-t border-border">
                      <td className="px-3 py-1.5 text-ink">{monthLabel(month)}</td>
                      <td className="px-3 py-1.5 text-ink-muted">{row!.name}</td>
                      <td className="px-3 py-1.5 text-ink-muted">{row!.ssNumber}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{formatAmount(row!.ss)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{formatAmount(row!.ec)}</td>
                      <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-ink">{formatAmount(row!.total)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
