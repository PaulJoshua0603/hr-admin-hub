"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { Employee } from "@/types";
import { Button } from "@/components/ui";
import { EmployeeAvatar, hdPathOf } from "@/components/ProfilePhoto";
import { supabase } from "@/lib/supabaseClient";
import { useNotifications } from "@/lib/notificationContext";
import { teamOf } from "@/lib/groceryPackage";

/** File names Windows accepts: no \ / : * ? " < > | */
const safeFileName = (name: string) => name.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "Employee";

/**
 * Pictures: the employees hired within the selected dates, with their photo, name,
 * position and department, and every photo downloadable as a JPG named after the person.
 */
const teamName = (e: Employee) => teamOf(e)?.team || "";
/** Folder name for a team: "Team Marketing and Business Development" → "Marketing and Business Development". */
const teamFolder = (team: string) => safeFileName(team.replace(/^Team\s+/i, ""));
const ALL = "";

/**
 * Two ways to pick: by the hire dates above, or by Team / Department alone. Choosing a
 * Team or Department switches to every current employee in it, so no dates are needed.
 */
export function PicturesView({
  employees: inRange,
  allCurrent,
  team,
  department,
  onTeam,
  onDepartment,
  periodLabel,
}: {
  employees: Employee[];
  allCurrent: Employee[];
  team: string;
  department: string;
  onTeam: (team: string) => void;
  onDepartment: (department: string) => void;
  periodLabel: string;
}) {
  const { notify } = useNotifications();
  const [exporting, setExporting] = useState(false);
  const byGroup = !!(team || department);
  const teams = useMemo(() => [...new Set(allCurrent.map(teamName).filter(Boolean))].sort(), [allCurrent]);
  const departments = useMemo(
    () =>
      [
        ...new Set(
          allCurrent
            .filter((e) => !team || teamName(e) === team)
            .map((e) => (e.department || "").trim())
            .filter(Boolean)
        ),
      ].sort(),
    [allCurrent, team]
  );
  const employees = (byGroup ? allCurrent : inRange).filter(
    (e) => (!team || teamName(e) === team) && (!department || (e.department || "").trim() === department)
  );
  const withPhoto = employees.filter((e) => e.photoPath);
  /** Pictures go in a folder named after the Team and/or Department picked. */
  const folder = [team && teamFolder(team), department && safeFileName(department)].filter(Boolean).join("/");

  async function exportJpgs() {
    if (withPhoto.length === 0) {
      notify("None of these employees has a profile picture yet.", "warn");
      return;
    }
    setExporting(true);
    try {
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      const used = new Set<string>();
      let added = 0;
      for (const e of withPhoto) {
        // The HD copy when there is one, otherwise the small picture.
        let file = (await supabase.storage.from("files").download(hdPathOf(e.photoPath!))).data;
        if (!file) file = (await supabase.storage.from("files").download(e.photoPath!)).data;
        if (!file) continue;
        let name = safeFileName(e.name);
        for (let n = 2; used.has(name.toLowerCase()); n++) name = `${safeFileName(e.name)} (${n})`;
        used.add(name.toLowerCase());
        zip.file(folder ? `${folder}/${name}.jpg` : `${name}.jpg`, file);
        added++;
      }
      const blob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Pictures - ${folder ? folder.replace("/", " - ") : periodLabel}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify(`Exported ${added} picture${added === 1 ? "" : "s"} as JPG`, "created");
    } catch (err) {
      notify(`Could not export the pictures: ${err instanceof Error ? err.message : "Unknown error"}`, "warn");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="mt-2">
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-ink-muted">
          Team
          <select
            value={team}
            onChange={(e) => {
              onTeam(e.target.value);
              onDepartment(ALL);
            }}
            className="h-9 min-w-[220px] rounded-lg border border-border bg-surface px-3 text-sm text-ink outline-none focus:border-accent"
          >
            <option value={ALL}>All teams</option>
            {teams.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-muted">
          Department
          <select
            value={department}
            onChange={(e) => onDepartment(e.target.value)}
            className="h-9 min-w-[200px] rounded-lg border border-border bg-surface px-3 text-sm text-ink outline-none focus:border-accent"
          >
            <option value={ALL}>All departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        {folder && (
          <span className="mb-2 rounded-full bg-accent-soft px-3 py-1 text-xs font-medium text-accent">
            Exports into folder: {folder}
          </span>
        )}
        {byGroup && (
          <button
            type="button"
            onClick={() => {
              onTeam(ALL);
              onDepartment(ALL);
            }}
            className="mb-2 text-xs font-medium text-accent hover:underline"
          >
            Clear · filter by dates instead
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-ink-muted">
          <span className="font-medium text-ink">Total Employees: {employees.length}</span> ·{" "}
          {byGroup
            ? "All current employees in the selected Team / Department (dates not used)"
            : "Employees hired/onboarded in the selected dates"}{" "}
          · {withPhoto.length} of {employees.length} with a picture.
        </p>
        <Button onClick={exportJpgs} disabled={exporting}>
          {exporting ? "Exporting…" : "Export Pictures as JPG"}
        </Button>
      </div>
      {employees.length === 0 ? (
        <div className="mt-3 rounded-lg border border-dashed border-border p-6 text-center text-sm text-ink-muted">
          {byGroup ? "No current employees in this Team / Department." : "No employees hired in this date range."}
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {employees.map((e) => (
            <Link
              key={e.id}
              href={`/employees/${e.id}`}
              className="flex flex-col items-center gap-2 rounded-xl border border-border bg-background p-4 text-center transition-colors hover:border-accent"
            >
              <EmployeeAvatar path={e.photoPath} name={e.name} size={96} />
              <span className="text-sm font-medium text-ink">{e.name}</span>
              <span className="text-xs text-ink-muted">{e.position || "—"}</span>
              <span className="text-xs text-ink-muted">{e.department || "—"}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
