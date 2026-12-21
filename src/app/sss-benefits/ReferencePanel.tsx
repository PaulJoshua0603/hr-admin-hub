"use client";

import { useState } from "react";
import { Button, Textarea } from "@/components/ui";
import { formatAmount } from "@/types";
import { DEFAULT_SSS_REFERENCE, type ScheduleRow, type SicknessRefRow, type SssReference } from "@/lib/sss/compute";
import { useNotifications } from "@/lib/notificationContext";

const SCHEDULE_COLUMNS: [keyof ScheduleRow, string][] = [
  ["from", "Range From"],
  ["to", "Range To"],
  ["mscRegular", "MSC Regular SS/EC"],
  ["mscMpf", "MSC MPF"],
  ["mscTotal", "MSC Total"],
  ["erRegular", "ER Regular SS"],
  ["erMpf", "ER MPF"],
  ["erEc", "ER EC"],
  ["erTotal", "ER Total"],
  ["eeRegular", "EE Regular SS"],
  ["eeMpf", "EE MPF"],
  ["eeTotal", "EE Total"],
  ["total", "TOTAL Contribution"],
];

/** Rows copied from Excel: tab- or space-separated numbers, "Over" allowed for Range To. */
function parsePaste(text: string, columns: number): (number | null)[][] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) =>
      line
        .split(/\t+|\s{2,}|\s(?=[\d(])/)
        .map((cell) => cell.trim())
        .filter(Boolean)
        .map((cell) => (/^over$/i.test(cell) ? null : Number(cell.replace(/[₱,\s]/g, ""))))
    )
    .filter((row) => row.length === columns && row.every((v) => v === null || Number.isFinite(v)));
}

/**
 * The SSS tables the two computations use, editable here so a new SSS schedule only needs
 * to be pasted in from Excel — no rebuild. Reset puts back the tables from HR's workbooks.
 */
export function ReferencePanel({ reference, save }: { reference: SssReference; save: (next: SssReference) => void }) {
  const { notify } = useNotifications();
  const [editing, setEditing] = useState<"" | "sickness2023" | "sickness2025" | "maternity2025">("");
  const [paste, setPaste] = useState("");

  function apply() {
    if (!editing) return;
    const columns = editing === "maternity2025" ? 13 : 3;
    const rows = parsePaste(paste, columns);
    if (rows.length < 5) {
      notify(`Paste at least 5 rows of ${columns} numbers (copied straight from the Excel table).`, "warn");
      return;
    }
    const next: SssReference = { ...reference, updatedAt: new Date().toISOString() };
    if (editing === "maternity2025") {
      next.maternity2025 = rows.map((r) =>
        Object.fromEntries(SCHEDULE_COLUMNS.map(([key], i) => [key, key === "to" ? r[i] : (r[i] ?? 0)]))
      ) as ScheduleRow[];
    } else {
      next[editing] = rows.map(([contribution, totalMsc, regularMsc]) => ({
        contribution: contribution ?? 0,
        totalMsc: totalMsc ?? 0,
        regularMsc: regularMsc ?? 0,
      }));
    }
    save(next);
    notify(`Updated ${rows.length} rows`, "updated");
    setEditing("");
    setPaste("");
  }

  const sicknessTable = (key: "sickness2023" | "sickness2025", title: string, rows: SicknessRefRow[]) => (
    <Section
      title={title}
      count={rows.length}
      onEdit={() => {
        setEditing(key);
        setPaste("");
      }}
    >
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-background text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            <th className="px-3 py-2 text-right">Total Contribution</th>
            <th className="px-3 py-2 text-right">Total MSC</th>
            <th className="px-3 py-2 text-right">Regular SS MSC</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.contribution} className="border-t border-border">
              <td className="px-3 py-1 text-right tabular-nums">{formatAmount(r.contribution)}</td>
              <td className="px-3 py-1 text-right tabular-nums">{formatAmount(r.totalMsc)}</td>
              <td className="px-3 py-1 text-right tabular-nums">{formatAmount(r.regularMsc)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-sm text-ink-muted">
          Taken from your two Excel workbooks and checked against the official SSS rules (2023: 14%, MSC ₱4,000–₱30,000;
          2025: 15%, MSC ₱5,000–₱35,000; EC ₱10 / ₱30; Regular SS MSC up to ₱20,000; MPF above). When SSS issues a new
          schedule, click <span className="font-semibold text-ink">Update</span> and paste the rows from Excel.
          {reference.updatedAt && ` Last updated ${new Date(reference.updatedAt).toLocaleDateString()}.`}
        </p>
        <Button
          variant="ghost"
          onClick={() => {
            if (window.confirm("Put back the tables from the Excel workbooks?")) save({ ...DEFAULT_SSS_REFERENCE });
          }}
        >
          Reset to workbook tables
        </Button>
      </div>

      {editing && (
        <div className="rounded-xl border border-accent/40 bg-accent-soft p-4">
          <p className="text-sm font-semibold text-ink">
            Paste the new rows for{" "}
            {editing === "maternity2025"
              ? "the Schedule of SSS Contributions (13 columns: Range From … TOTAL Contribution)"
              : "the Sickness reference (3 columns: Total Contribution, Total MSC, Regular SS MSC)"}
          </p>
          <Textarea rows={8} className="mt-2 font-mono text-xs" value={paste} onChange={(e) => setPaste(e.target.value)} />
          <div className="mt-2 flex gap-2">
            <Button onClick={apply}>Save table</Button>
            <Button variant="ghost" onClick={() => setEditing("")}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {sicknessTable("sickness2025", "Sickness — SSS Contribution Reference (2025)", reference.sickness2025)}
        {sicknessTable("sickness2023", "Sickness — SSS Contribution Reference (2023)", reference.sickness2023)}
      </div>

      <Section
        title="Maternity — Schedule of SSS Contributions, Business Employers and Employees (Effective January 2025)"
        count={reference.maternity2025.length}
        onEdit={() => {
          setEditing("maternity2025");
          setPaste("");
        }}
      >
        <table className="w-full min-w-[1100px] text-sm">
          <thead>
            <tr className="bg-background text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              {SCHEDULE_COLUMNS.map(([key, label]) => (
                <th key={key} className="px-2 py-2 text-right">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {reference.maternity2025.map((r) => (
              <tr key={r.from} className="border-t border-border">
                {SCHEDULE_COLUMNS.map(([key]) => (
                  <td key={key} className="px-2 py-1 text-right tabular-nums">
                    {key === "to" && r.to === null ? "Over" : formatAmount(Number(r[key] ?? 0))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </div>
  );
}

function Section({
  title,
  count,
  onEdit,
  children,
}: {
  title: string;
  count: number;
  onEdit: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <div className="flex items-center justify-between gap-3 bg-accent-soft px-3 py-2">
        <span className="text-xs font-bold text-accent">
          {title} · {count} rows
        </span>
        <button type="button" onClick={onEdit} className="text-xs font-semibold text-accent hover:underline">
          Update
        </button>
      </div>
      <div className="max-h-80 overflow-auto">{children}</div>
    </div>
  );
}
