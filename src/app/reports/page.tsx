"use client";

import { useState } from "react";
import { v4 as uuid } from "uuid";
import { useSupabaseStore } from "@/lib/useSupabaseStore";
import { Button, CollapsibleSection, Input, SectionHeading } from "@/components/ui";
import { EmployeeNameInput } from "@/components/EmployeeNameInput";
import { formatDate, todayISO } from "@/lib/dates";
import { useNotifications } from "@/lib/notificationContext";
import type { ER2ReportRow, COERequest, COECategory } from "@/types";
import { ReportExportSection } from "./ExportSection";
import { SixthMonthReport } from "./SixthMonthReport";
import { ER2FormSection } from "./ER2FormSection";
import { COEPurposeYearReport } from "./COEPurposeYearReport";

export default function ReportsPage() {
  return (
    <div>
      <SectionHeading
        title="Reports"
        subtitle="Click a report to open it. Everything here is automatically included whenever you export the Centralized COE Tracker to Excel."
      />
      <div className="flex flex-col gap-6">
        <ER2Table />
        <ER2FormSection />
        <COEReportSection />
        <COEPurposeYearReport />
        <SixthMonthReport />
        <ReportExportSection />
        
      </div>
    </div>
  );
}

/* ------------------------------ Shared bits ------------------------------ */

function RowActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  return (
    <div className="flex gap-3">
      <button onClick={onEdit} className="text-xs text-accent hover:underline">
        Edit
      </button>
      <button onClick={onDelete} className="text-xs text-ink-muted hover:text-warn">
        Delete
      </button>
    </div>
  );
}

function EditActions({ onSave, onCancel }: { onSave: () => void; onCancel: () => void }) {
  return (
    <div className="flex gap-3">
      <button onClick={onSave} className="text-xs text-accent hover:underline">
        Save
      </button>
      <button onClick={onCancel} className="text-xs text-ink-muted hover:text-ink">
        Cancel
      </button>
    </div>
  );
}

function toISO(day: string): string {
  return day ? new Date(day).toISOString() : "";
}

/** Record count for a table. Derived from the store, so it tracks add/edit/delete. */
function TableTotal({ label, count }: { label: string; count: number }) {
  return (
    <p className="mt-3 text-sm font-medium text-ink">
      {label}: {count}
    </p>
  );
}

/* ------------------------------ ER2 Form ------------------------------ */

type ER2Draft = { employeeName: string; position: string; department: string; dateCreated: string };

function ER2Table() {
  const { items, hydrated, add, update, remove } = useSupabaseStore<ER2ReportRow>("hr_report_er2", []);
  /** Latest first — the newest record is the one being worked on. */
  const sortedItems = [...items].sort((a, b) => (a.dateCreated < b.dateCreated ? 1 : -1));
  const { notify } = useNotifications();
  const [form, setForm] = useState<ER2Draft>({
    employeeName: "",
    position: "",
    department: "",
    dateCreated: todayISO().slice(0, 10),
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ER2Draft>({
    employeeName: "",
    position: "",
    department: "",
    dateCreated: todayISO().slice(0, 10),
  });

  function addRow() {
    if (!form.employeeName.trim()) return;
    add({
      id: uuid(),
      employeeName: form.employeeName,
      position: form.position,
      department: form.department,
      dateCreated: toISO(form.dateCreated) || todayISO(),
    });
    setForm({ employeeName: "", position: "", department: "", dateCreated: todayISO().slice(0, 10) });
    notify("ER2 row added", "created");
  }

  function startEdit(r: ER2ReportRow) {
    setEditingId(r.id);
    setDraft({
      employeeName: r.employeeName,
      position: r.position,
      department: r.department,
      dateCreated: r.dateCreated.slice(0, 10),
    });
  }

  function saveEdit(id: string) {
    if (!draft.employeeName.trim()) return;
    update(id, {
      employeeName: draft.employeeName,
      position: draft.position,
      department: draft.department,
      dateCreated: toISO(draft.dateCreated) || todayISO(),
    });
    setEditingId(null);
    notify("ER2 row updated", "updated");
  }

  if (!hydrated) return null;
  return (
    <CollapsibleSection title="ER2 Form for PhilHealth Report" count={items.length}>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-5">
        <EmployeeNameInput
          value={form.employeeName}
          onChange={(employeeName) => setForm((f) => ({ ...f, employeeName }))}
          onSelect={(e) =>
            setForm((f) => ({
              ...f,
              employeeName: e.name,
              position: e.position,
              department: e.department,
            }))
          }
        />
        <Input placeholder="Position" value={form.position} onChange={(e) => setForm((f) => ({ ...f, position: e.target.value }))} />
        <Input placeholder="Department" value={form.department} onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))} />
        <Input type="date" value={form.dateCreated} onChange={(e) => setForm((f) => ({ ...f, dateCreated: e.target.value }))} />
        <Button onClick={addRow}>+ Add</Button>
      </div>
      <TableTotal label="Total Employees" count={items.length} />
      {items.length > 0 && (
        <div className="mt-3 overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead>
              <tr className="bg-background text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-3 py-2">Employee Name</th>
                <th className="px-3 py-2">Position</th>
                <th className="px-3 py-2">Department</th>
                <th className="px-3 py-2">Date Created</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {sortedItems.map((r) =>
                editingId === r.id ? (
                  <tr key={r.id} className="border-t border-border">
                    <td className="px-3 py-2">
                      <EmployeeNameInput
                        value={draft.employeeName}
                        onChange={(employeeName) => setDraft((d) => ({ ...d, employeeName }))}
                        onSelect={(e) =>
                          setDraft((d) => ({
                            ...d,
                            employeeName: e.name,
                            position: e.position,
                            department: e.department,
                          }))
                        }
                        className="min-w-[180px]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Input value={draft.position} onChange={(e) => setDraft((d) => ({ ...d, position: e.target.value }))} />
                    </td>
                    <td className="px-3 py-2">
                      <Input value={draft.department} onChange={(e) => setDraft((d) => ({ ...d, department: e.target.value }))} />
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        type="date"
                        value={draft.dateCreated}
                        onChange={(e) => setDraft((d) => ({ ...d, dateCreated: e.target.value }))}
                        className="min-w-[150px]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <EditActions onSave={() => saveEdit(r.id)} onCancel={() => setEditingId(null)} />
                    </td>
                  </tr>
                ) : (
                  <tr key={r.id} className="border-t border-border">
                    <td className="px-3 py-2 text-ink">{r.employeeName}</td>
                    <td className="px-3 py-2 text-ink-muted">{r.position || "—"}</td>
                    <td className="px-3 py-2 text-ink-muted">{r.department || "—"}</td>
                    <td className="px-3 py-2 text-ink-muted">{formatDate(r.dateCreated, "MMMM d, yyyy")}</td>
                    <td className="px-3 py-2">
                      <RowActions
                        onEdit={() => startEdit(r)}
                        onDelete={() => {
                          remove(r.id);
                          notify("ER2 row deleted", "deleted");
                        }}
                      />
                    </td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>
      )}
    </CollapsibleSection>
  );
}

/* ------------------------------ COE tables ------------------------------ */

type COEDraft = {
  employeeName: string;
  position: string;
  department: string;
  email: string;
  purpose: string;
  dateRequested: string;
  dateGiven: string;
};

function emptyCOEDraft(): COEDraft {
  return {
    employeeName: "",
    position: "",
    department: "",
    email: "",
    purpose: "",
    dateRequested: todayISO().slice(0, 10),
    dateGiven: "",
  };
}

/**
 * Reads and writes the same `hr_coe_requests` store the Centralized COE Tracker on the
 * Employees page uses, so records stay in step in both places.
 */
function COEReportSection() {
  const { items, hydrated, add, update, remove } = useSupabaseStore<COERequest>("hr_coe_requests", []);
  const { notify } = useNotifications();

  if (!hydrated) return null;

  const sorted = [...items].sort((a, b) => (a.dateRequested < b.dateRequested ? 1 : -1));

  return (
    <div className="flex flex-col gap-6">
      <COECategoryTable
        category="withPurpose"
        title="COE with Purpose"
        rows={sorted.filter((r) => r.category !== "endOfEmployment")}
        add={add}
        update={update}
        remove={remove}
        notify={notify}
      />
      <COECategoryTable
        category="endOfEmployment"
        title="COE for Resigned Employees"
        rows={sorted.filter((r) => r.category === "endOfEmployment")}
        add={add}
        update={update}
        remove={remove}
        notify={notify}
      />
    </div>
  );
}

function COECategoryTable({
  category,
  title,
  rows,
  add,
  update,
  remove,
  notify,
}: {
  category: COECategory;
  title: string;
  rows: COERequest[];
  add: (item: COERequest) => void;
  update: (id: string, patch: Partial<COERequest>) => void;
  remove: (id: string) => void;
  notify: (message: string, kind?: "created" | "updated" | "deleted") => void;
}) {
  const withPurpose = category !== "endOfEmployment";
  const [form, setForm] = useState<COEDraft>(emptyCOEDraft());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<COEDraft>(emptyCOEDraft());

  function addRow() {
    if (!form.employeeName.trim()) return;
    add({
      id: uuid(),
      category,
      employeeName: form.employeeName.trim(),
      position: form.position,
      department: form.department,
      email: form.email,
      purpose: withPurpose ? form.purpose : "",
      dateRequested: toISO(form.dateRequested) || todayISO(),
      dateGiven: form.dateGiven ? toISO(form.dateGiven) : undefined,
    });
    setForm(emptyCOEDraft());
    notify(`${title} record added`, "created");
  }

  function startEdit(r: COERequest) {
    setEditingId(r.id);
    setDraft({
      employeeName: r.employeeName,
      position: r.position,
      department: r.department,
      email: r.email || "",
      purpose: r.purpose || "",
      dateRequested: r.dateRequested.slice(0, 10),
      dateGiven: r.dateGiven ? r.dateGiven.slice(0, 10) : "",
    });
  }

  function saveEdit(id: string) {
    if (!draft.employeeName.trim()) return;
    update(id, {
      employeeName: draft.employeeName.trim(),
      position: draft.position,
      department: draft.department,
      email: draft.email,
      purpose: withPurpose ? draft.purpose : "",
      dateRequested: toISO(draft.dateRequested) || todayISO(),
      dateGiven: draft.dateGiven ? toISO(draft.dateGiven) : undefined,
    });
    setEditingId(null);
    notify(`${title} record updated`, "updated");
  }

  return (
    <CollapsibleSection
      title={title}
      count={rows.length}
      subtitle="Shared with the Centralized COE Tracker under Employees — edits here show up there, and the other way around."
    >
      <div className={`mt-3 grid grid-cols-1 gap-2 sm:items-end ${withPurpose ? "sm:grid-cols-7" : "sm:grid-cols-6"}`}>
        <EmployeeNameInput
          value={form.employeeName}
          onChange={(employeeName) => setForm((f) => ({ ...f, employeeName }))}
          onSelect={(e) =>
            setForm((f) => ({
              ...f,
              employeeName: e.name,
              position: e.position,
              department: e.department,
              email: e.email || f.email,
            }))
          }
        />
        <Input placeholder="Position" value={form.position} onChange={(e) => setForm((f) => ({ ...f, position: e.target.value }))} />
        <Input placeholder="Department" value={form.department} onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))} />
        <Input placeholder="Email Address" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
        {withPurpose && (
          <Input placeholder="Purpose" value={form.purpose} onChange={(e) => setForm((f) => ({ ...f, purpose: e.target.value }))} />
        )}
        <label className="flex flex-col gap-1 text-[11px] text-ink-muted">
          Date Requested
          <Input type="date" value={form.dateRequested} onChange={(e) => setForm((f) => ({ ...f, dateRequested: e.target.value }))} />
        </label>
        <label className="flex flex-col gap-1 text-[11px] text-ink-muted">
          Date Issued
          <Input type="date" value={form.dateGiven} onChange={(e) => setForm((f) => ({ ...f, dateGiven: e.target.value }))} />
        </label>
      </div>
      <Button className="mt-2" onClick={addRow}>+ Add</Button>

      <TableTotal label="Total Employees" count={rows.length} />
      {rows.length > 0 && (
        <div className="mt-3 overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[1040px] text-left text-sm">
            <thead>
              <tr className="bg-background text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-3 py-2">Employee Name</th>
                <th className="px-3 py-2">Position</th>
                <th className="px-3 py-2">Department</th>
                <th className="px-3 py-2">Email Address</th>
                <th className="px-3 py-2">Date Requested</th>
                <th className="px-3 py-2">Purpose</th>
                <th className="px-3 py-2">Date Issued</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) =>
                editingId === r.id ? (
                  <tr key={r.id} className="border-t border-border">
                    <td className="px-3 py-2">
                      <EmployeeNameInput
                        value={draft.employeeName}
                        onChange={(employeeName) => setDraft((d) => ({ ...d, employeeName }))}
                        onSelect={(e) =>
                          setDraft((d) => ({
                            ...d,
                            employeeName: e.name,
                            position: e.position,
                            department: e.department,
                            email: e.email || d.email,
                          }))
                        }
                        className="min-w-[180px]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Input value={draft.position} onChange={(e) => setDraft((d) => ({ ...d, position: e.target.value }))} />
                    </td>
                    <td className="px-3 py-2">
                      <Input value={draft.department} onChange={(e) => setDraft((d) => ({ ...d, department: e.target.value }))} />
                    </td>
                    <td className="px-3 py-2">
                      <Input value={draft.email} onChange={(e) => setDraft((d) => ({ ...d, email: e.target.value }))} className="min-w-[180px]" />
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        type="date"
                        value={draft.dateRequested}
                        onChange={(e) => setDraft((d) => ({ ...d, dateRequested: e.target.value }))}
                        className="min-w-[150px]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      {withPurpose ? (
                        <Input value={draft.purpose} onChange={(e) => setDraft((d) => ({ ...d, purpose: e.target.value }))} />
                      ) : (
                        <span className="text-ink-muted">Resigned</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        type="date"
                        value={draft.dateGiven}
                        onChange={(e) => setDraft((d) => ({ ...d, dateGiven: e.target.value }))}
                        className="min-w-[150px]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <EditActions onSave={() => saveEdit(r.id)} onCancel={() => setEditingId(null)} />
                    </td>
                  </tr>
                ) : (
                  <tr key={r.id} className="border-t border-border">
                    <td className="px-3 py-2 text-ink">{r.employeeName}</td>
                    <td className="px-3 py-2 text-ink-muted">{r.position || "—"}</td>
                    <td className="px-3 py-2 text-ink-muted">{r.department || "—"}</td>
                    <td className="px-3 py-2 text-ink-muted">{r.email || "—"}</td>
                    <td className="px-3 py-2 text-ink-muted">{formatDate(r.dateRequested, "MMMM d, yyyy")}</td>
                    <td className="px-3 py-2 text-ink-muted">{withPurpose ? r.purpose || "—" : "Resigned"}</td>
                    <td className="px-3 py-2 text-ink-muted">
                      {r.dateGiven ? formatDate(r.dateGiven, "MMMM d, yyyy") : "—"}
                    </td>
                    <td className="px-3 py-2">
                      <RowActions
                        onEdit={() => startEdit(r)}
                        onDelete={() => {
                          remove(r.id);
                          notify(`COE record deleted for "${r.employeeName}"`, "deleted");
                        }}
                      />
                    </td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>
      )}
    </CollapsibleSection>
  );
}
