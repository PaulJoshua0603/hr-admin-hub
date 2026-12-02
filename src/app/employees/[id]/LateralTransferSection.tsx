"use client";

import { useState } from "react";
import { v4 as uuid } from "uuid";
import type { Employee, LateralTransfer } from "@/types";
import { BoxTitle, Button, FieldGroup, Input } from "@/components/ui";
import { formatDate } from "@/lib/dates";
import { dayISO } from "@/lib/dateRanges";
import { GROCERY_TEAMS, teamOf, transferTeam } from "@/lib/groceryPackage";
import { exportLateralTransferDocx, probationNoticeName, teamLetterLabel } from "@/lib/docExport";

type Draft = {
  documentDate: string;
  effectiveDate: string;
  previousPosition: string;
  newPosition: string;
  previousDepartment: string;
  newDepartment: string;
  previousTeam: string;
  newTeam: string;
  salutation: string;
};

const iso = (day: string) => `${day}T00:00:00.000Z`;
const TEAMS = [...GROCERY_TEAMS].map((t) => t.team).sort((a, b) => a.localeCompare(b));

/** A fresh form: "before" is whatever the profile holds right now. */
function newDraft(e: Employee): Draft {
  return {
    documentDate: dayISO(new Date()),
    effectiveDate: "",
    previousPosition: e.position || "",
    newPosition: "",
    previousDepartment: e.department || "",
    newDepartment: e.department || "",
    previousTeam: teamOf(e)?.team || "",
    newTeam: "",
    salutation: probationNoticeName(e).first,
  };
}

function draftOf(t: LateralTransfer): Draft {
  return {
    documentDate: t.documentDate.slice(0, 10),
    effectiveDate: t.effectiveDate.slice(0, 10),
    previousPosition: t.previousPosition,
    newPosition: t.newPosition,
    previousDepartment: t.previousDepartment,
    newDepartment: t.newDepartment,
    previousTeam: t.previousTeam || "",
    newTeam: t.newTeam || "",
    salutation: t.salutation,
  };
}

const landingTeam = transferTeam;

function departmentTeamText(e: Employee, t: Pick<LateralTransfer, "newDepartment" | "newTeam">): string {
  const team = landingTeam(e, t.newDepartment, t.newTeam);
  return [t.newDepartment, team ? teamLetterLabel(team) : ""].filter(Boolean).join(" / ");
}

/** Newest effective date first; ties by when they were entered. */
const byLatest = (a: LateralTransfer, b: LateralTransfer) =>
  b.effectiveDate.localeCompare(a.effectiveDate) || b.createdAt.localeCompare(a.createdAt);

function DraftFields({
  draft,
  setDraft,
  departments,
  disabled,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  departments: string[];
  disabled: boolean;
}) {
  const set = (k: keyof Draft) => (ev: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setDraft({ ...draft, [k]: ev.target.value });
  const dateHint = (day: string) =>
    day ? <span className="text-[11px] text-ink-muted">{formatDate(iso(day), "MMMM d, yyyy")}</span> : null;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
      <FieldGroup label="Document Date (created)">
        <div className="flex w-full flex-col gap-1">
          <Input type="date" value={draft.documentDate} disabled={disabled} onChange={set("documentDate")} />
          {dateHint(draft.documentDate)}
        </div>
      </FieldGroup>
      <FieldGroup label="Transfer Effective Date">
        <div className="flex w-full flex-col gap-1">
          <Input type="date" value={draft.effectiveDate} disabled={disabled} onChange={set("effectiveDate")} />
          {dateHint(draft.effectiveDate)}
        </div>
      </FieldGroup>
      <FieldGroup label="Dear (first name)">
        <Input value={draft.salutation} disabled={disabled} onChange={set("salutation")} />
      </FieldGroup>
      <FieldGroup label="Previous Position">
        <Input value={draft.previousPosition} disabled={disabled} onChange={set("previousPosition")} />
      </FieldGroup>
      <FieldGroup label="New Position">
        <Input
          value={draft.newPosition}
          placeholder="e.g. Production Estimator"
          disabled={disabled}
          onChange={set("newPosition")}
        />
      </FieldGroup>
      <FieldGroup label="Previous Department">
        <Input value={draft.previousDepartment} disabled={disabled} onChange={set("previousDepartment")} />
      </FieldGroup>
      <FieldGroup label="New Department">
        <Input
          value={draft.newDepartment}
          list="lateral-transfer-departments"
          disabled={disabled}
          onChange={set("newDepartment")}
        />
      </FieldGroup>
      <FieldGroup label="Previous Team">
        <Input value={draft.previousTeam} disabled={disabled} onChange={set("previousTeam")} />
      </FieldGroup>
      <FieldGroup label="New Team">
        <select
          value={draft.newTeam}
          disabled={disabled}
          onChange={set("newTeam")}
          className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
        >
          <option value="">Default for the department</option>
          {TEAMS.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </FieldGroup>
      <datalist id="lateral-transfer-departments">
        {departments.map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>
    </div>
  );
}

/**
 * Lateral Transfer: records the move, makes the new position/department/team the
 * employee's current details, generates the Notification of Lateral Transfer, and keeps
 * every earlier transfer as editable history.
 */
export function LateralTransferSection({
  employee,
  departments,
  isEditing,
  update,
  notify,
}: {
  employee: Employee;
  departments: string[];
  isEditing: boolean;
  update: (id: string, patch: Partial<Employee>) => void;
  notify: (message: string, tone: "created" | "updated" | "deleted" | "warn") => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => newDraft(employee));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Draft | null>(null);
  const history = [...(employee.lateralTransfers || [])].sort(byLatest);

  function toRecord(d: Draft, base?: LateralTransfer): LateralTransfer {
    const now = new Date().toISOString();
    return {
      id: base?.id || uuid(),
      documentDate: iso(d.documentDate),
      effectiveDate: iso(d.effectiveDate),
      previousPosition: d.previousPosition.trim(),
      newPosition: d.newPosition.trim(),
      previousDepartment: d.previousDepartment.trim(),
      newDepartment: d.newDepartment.trim(),
      previousTeam: d.previousTeam.trim() || undefined,
      newTeam: d.newTeam || undefined,
      salutation: d.salutation.trim() || probationNoticeName(employee).first,
      createdAt: base?.createdAt || now,
      ...(base ? { updatedAt: now } : {}),
    };
  }

  function valid(d: Draft): boolean {
    if (!d.documentDate || !d.effectiveDate || !d.newPosition.trim() || !d.newDepartment.trim()) {
      notify("Enter the Document Date, Effective Date, New Position and New Department.", "warn");
      return false;
    }
    return true;
  }

  /** The profile follows the latest transfer. */
  function currentDetails(t: LateralTransfer): Partial<Employee> {
    return { position: t.newPosition, department: t.newDepartment, team: t.newTeam };
  }

  async function download(t: LateralTransfer) {
    await exportLateralTransferDocx(employee, {
      documentDate: t.documentDate,
      effectiveDate: t.effectiveDate,
      previousPosition: t.previousPosition,
      newPosition: t.newPosition,
      departmentTeam: departmentTeamText(employee, t),
      salutation: t.salutation,
    });
  }

  async function saveNew() {
    if (!valid(draft)) return;
    const record = toRecord(draft);
    const list = [...(employee.lateralTransfers || []), record];
    const latest = [...list].sort(byLatest)[0];
    update(employee.id, {
      lateralTransfers: list,
      ...(latest.id === record.id ? currentDetails(record) : {}),
    });
    await download(record);
    notify(`Lateral Transfer saved for "${employee.name}" — ${record.newPosition}`, "created");
    setDraft({
      ...newDraft(employee),
      previousPosition: record.newPosition,
      previousDepartment: record.newDepartment,
      newDepartment: record.newDepartment,
      previousTeam: landingTeam(employee, record.newDepartment, record.newTeam),
    });
  }

  function saveEdit() {
    if (!editDraft || !editingId) return;
    if (!valid(editDraft)) return;
    const base = (employee.lateralTransfers || []).find((t) => t.id === editingId);
    if (!base) return;
    const record = toRecord(editDraft, base);
    const list = (employee.lateralTransfers || []).map((t) => (t.id === editingId ? record : t));
    const latest = [...list].sort(byLatest)[0];
    update(employee.id, { lateralTransfers: list, ...currentDetails(latest) });
    notify(`Lateral Transfer updated for "${employee.name}"`, "updated");
    setEditingId(null);
    setEditDraft(null);
  }

  function removeRecord(t: LateralTransfer) {
    if (!window.confirm(`Delete the lateral transfer to "${t.newPosition}"?`)) return;
    const list = (employee.lateralTransfers || []).filter((x) => x.id !== t.id);
    const wasLatest = history[0]?.id === t.id;
    const nextLatest = [...list].sort(byLatest)[0];
    // Removing the latest move puts the profile back to what it was before that move.
    const restore: Partial<Employee> = !wasLatest
      ? {}
      : nextLatest
        ? currentDetails(nextLatest)
        : { position: t.previousPosition, department: t.previousDepartment, team: t.previousTeam };
    update(employee.id, { lateralTransfers: list.length ? list : undefined, ...restore });
    notify(`Lateral Transfer deleted for "${employee.name}"`, "deleted");
  }

  return (
    <div className="mt-4 border-t border-border pt-4">
      <div className="rounded-md border border-border p-3">
        <BoxTitle
          title="Lateral Transfer"
          subtitle="Saving updates the employee's Position, Department and Team and downloads the Notification of Lateral Transfer (Word)."
        />
        <DraftFields draft={draft} setDraft={setDraft} departments={departments} disabled={!isEditing} />
        <Button className="mt-3" variant="primary" disabled={!isEditing} onClick={saveNew}>
          Save &amp; Generate Letter (Word)
        </Button>
      </div>

      <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-ink-muted">
        Transfer History ({history.length})
      </p>
      {history.length === 0 ? (
        <p className="mt-1 text-xs text-ink-muted">No lateral transfers recorded yet.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {history.map((t, i) =>
            editingId === t.id && editDraft ? (
              <li key={t.id} className="rounded-md border border-accent/40 p-3">
                <DraftFields draft={editDraft} setDraft={setEditDraft} departments={departments} disabled={false} />
                <div className="mt-3 flex gap-3">
                  <Button variant="primary" onClick={saveEdit}>
                    Save changes
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setEditingId(null);
                      setEditDraft(null);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </li>
            ) : (
              <li
                key={t.id}
                className="flex flex-col gap-2 rounded-md bg-background px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-ink">
                    {t.previousPosition || "—"} → <span className="font-medium">{t.newPosition}</span>
                    {i === 0 && <span className="ml-2 text-[11px] text-accent">Current</span>}
                  </p>
                  <p className="text-xs text-ink-muted">
                    {[t.previousDepartment, t.previousTeam].filter(Boolean).join(" · ") || "—"} →{" "}
                    {[t.newDepartment, landingTeam(employee, t.newDepartment, t.newTeam)].filter(Boolean).join(" · ")}
                  </p>
                  <p className="text-xs text-ink-muted">
                    Effective {formatDate(t.effectiveDate, "MMMM d, yyyy")} · Letter dated{" "}
                    {formatDate(t.documentDate, "MMMM d, yyyy")}
                  </p>
                </div>
                <div className="flex shrink-0 gap-3">
                  <button onClick={() => download(t)} className="text-xs text-accent hover:underline">
                    Download
                  </button>
                  <button
                    disabled={!isEditing}
                    onClick={() => {
                      setEditingId(t.id);
                      setEditDraft(draftOf(t));
                    }}
                    className="text-xs text-accent hover:underline disabled:opacity-50"
                  >
                    Edit
                  </button>
                  <button
                    disabled={!isEditing}
                    onClick={() => removeRecord(t)}
                    className="text-xs text-ink-muted hover:text-warn disabled:opacity-50"
                  >
                    Delete
                  </button>
                </div>
              </li>
            )
          )}
        </ul>
      )}
    </div>
  );
}
