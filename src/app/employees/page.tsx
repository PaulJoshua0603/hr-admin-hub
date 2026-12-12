"use client";

import { useState } from "react";
import Link from "next/link";
import { v4 as uuid } from "uuid";
import { format } from "date-fns";
import { useSupabaseStore } from "@/lib/useSupabaseStore";
import {
  addDaysISO,
  formatDate,
  isOverdue,
  todayISO,
} from "@/lib/dates";
import {
  Button,
  buttonClasses,
  Card,
  FileButton,
  Input,
  Pill,
  SectionHeading,
  StatCard,
  StatusSelect,
  TableWrap,
  Textarea,
  ToolbarDivider,
} from "@/components/ui";
import {
  DEFAULT_WORK_LOCATION,
  defaultOnboardingChecklist,
  emptyPreEmploymentChecklist,
  emptyRequirements,
  getLackingRequirements,
  getMissingCriticalItems,
  type COERequest,
  type Employee,
  type ER2ReportRow,
  type MilestoneNote,
  regularizationNewGross,
  REGULARIZATION_RAISE_REASON,
  formatAmount,
  parseAmount,
  regularizationIncrease,
  withNotesTaskListAdditions,
} from "@/types";
import { useNotifications } from "@/lib/notificationContext";
import {
  buildPerformanceEvaluationDocx,
  performanceEvaluationDocxFileName,
} from "@/lib/performanceEvalDocx";
import {
  groupEmployees,
  resignedCoeIndex,
  isAbsorbed,
  isTemporaryReliever,
  relieverTag as relieverTagOf,
  separationDate as separationDateOf,
  separationReason,
  hasLeft,
  lastDayArrived,
  PROBATION_TERMINATION_REASON,
  terminationReasonOf,
} from "@/lib/employeeStatus";
import { EmployeeRelieverTag, RelieverTag } from "@/components/RelieverTag";
import {
  NOT_SET_LABEL,
  milestoneNoteTone,
  NOT_REGULARIZED,
  sixthMonthNoteLabels,
  sixthMonthNoteOptions,
  thirdMonthNoteLabels,
  thirdMonthNoteOptions,
} from "@/lib/milestoneNotes";
import { EmployeeNameInput } from "@/components/EmployeeNameInput";
import { employeeNameParts } from "@/lib/employeeNamePdf";
import GroceryPackage from "./GroceryPackage";
import { teamOf } from "@/lib/groceryPackage";
import { dayISO } from "@/lib/dateRanges";
import { PicturesView } from "./PicturesView";
import { EmployeeAvatar } from "@/components/ProfilePhoto";
import {
  buildThirdMonthEvaluationDocx,
  thirdMonthEvaluationFileName,
} from "@/lib/thirdMonthEvaluation";

function isProfileComplete(e: Employee): boolean {
  const hasDetails = !!e.birthday && !!e.dateHired;
  const hasCompensation = !!e.basicSalary && !!e.totalMonthlyGrossCompensation;
  const hasIdentification =
    !!e.philhealthNo && !!e.companyIdNumber && !!e.biometricsNo && !!e.realcognitaEmail && !!e.homeAddress;
  const hasRequirements = getLackingRequirements(e).length === 0;
  const hasOnboarding = (e.onboardingChecklist?.length || 0) > 0;
  return hasDetails && hasCompensation && hasIdentification && hasRequirements && hasOnboarding;
}

/**
 * Employee Status values in the HR export that mean the person has left. AWOL belongs
 * here — someone absent without leave has gone, they just have no separation date on
 * record, which is why those rows show "Not yet set". "End of Contract" is deliberately
 * excluded: the source data lists those people among the active staff.
 */
function isSeparatedStatus(status: string): boolean {
  return /resign|terminat|awol/i.test(status.trim());
}

/**
 * Status values known to mean the person is still employed. Anything that is neither
 * these nor a separation status is reported back rather than assumed — an unrecognised
 * value used to count silently as active, so a status this app had never seen would keep
 * someone in the headcount with nothing to show for it.
 */
function isKnownActiveStatus(status: string): boolean {
  return /^(active|regular|probationary|probation|project[- ]based|contractual|consultant|part[- ]time|full[- ]time|trainee|intern)$/i.test(
    status.trim()
  );
}

function isActive(e: Employee): boolean {
  return !hasLeft(e);
}

export default function EmployeesPage() {
  const { items: employees, hydrated, add, remove, setItems } = useSupabaseStore<Employee>(
    "hr_employees",
    []
  );
  const { notify } = useNotifications();
  const [showForm, setShowForm] = useState(false);
  const [importing, setImporting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncPreview, setSyncPreview] = useState<{
    changes: StatusSyncChange[];
    examined: number;
    unmatched: string[];
    /** Status values in the file this app does not recognise, with how often they appear. */
    unknownStatuses: { status: string; count: number }[];
  } | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [confirmBulkComplete, setConfirmBulkComplete] = useState(false);
  const [confirmDateFix, setConfirmDateFix] = useState(false);
  const [confirmTaskListSync, setConfirmTaskListSync] = useState(false);
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [name, setName] = useState("");
  const [lastName, setLastName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [middleName, setMiddleName] = useState("");
  /** Set once the full name is typed over, so editing the parts stops overwriting it. */
  const [nameEdited, setNameEdited] = useState(false);
  const [isReliever, setIsReliever] = useState(false);
  const [relieverEndDate, setRelieverEndDate] = useState("");
  const [replacedEmployeeName, setReplacedEmployeeName] = useState("");
  const [relieverReason, setRelieverReason] = useState("");
  const [replacedPosition, setReplacedPosition] = useState("");
  const [replacedJobDuties, setReplacedJobDuties] = useState("");
  const [workLocation, setWorkLocation] = useState(DEFAULT_WORK_LOCATION);
  const [position, setPosition] = useState("");
  const [department, setDepartment] = useState("");
  const [client, setClient] = useState("");
  const [resignationReason, setResignationReason] = useState("");
  const [dateHired, setDateHired] = useState("");


  /**
   * Re-reads the HR export and corrects only employment status and separation date on
   * records that already exist, matched on Employee ID. Everything else on the record is
   * left alone, so this can be re-run against a fresh export without disturbing data
   * that was maintained inside this app.
   */
  type StatusSyncChange = {
    employee: Employee;
    employeeId: string;
    status: string;
    nextResigned: boolean;
    nextLastDay?: string;
    reasons: string[];
  };

  async function handleStatusSync(file: File) {
    setSyncing(true);
    try {
      const XLSX = await import("@e965/xlsx");
      const data = await file.arrayBuffer();
      const wb = XLSX.read(data, { cellDates: true });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });

      const byId = new Map<string, Employee>();
      const byName = new Map<string, Employee>();
      employees.forEach((e) => {
        if (e.companyIdNumber) byId.set(String(e.companyIdNumber).trim(), e);
        byName.set(e.name.trim().toLowerCase(), e);
      });

      const changes: StatusSyncChange[] = [];
      const unmatched: string[] = [];
      const unknown = new Map<string, number>();
      let examined = 0;

      for (const row of rows) {
        const employeeId = String(row["Employee ID"] || "").trim();
        const status = String(row["Employee Status"] || "").trim();
        if (!employeeId && !status) continue;

        let name = String(row["Employee Name"] || "").trim();
        if (!name) {
          name = formatFullName(
            String(row["First Name"] || "").trim(),
            String(row["Middle Name"] || "").trim(),
            String(row["Last Name"] || "").trim()
          );
        }
        const employee =
          (employeeId && byId.get(employeeId)) || byName.get(name.trim().toLowerCase());
        if (!employee) {
          if (employeeId || name) unmatched.push(`${employeeId || "no ID"} ${name}`.trim());
          continue;
        }
        examined++;

        const nextResigned = isSeparatedStatus(status);
        if (status && !nextResigned && !isKnownActiveStatus(status)) {
          unknown.set(status, (unknown.get(status) || 0) + 1);
        }
        const nextLastDay = parseExcelDate(row["Separation Date"]);
        const wasResigned = employee.resignedStatus === "resigned" || !!employee.lastDay;
        const reasons: string[] = [];

        if (nextResigned !== wasResigned) {
          reasons.push(nextResigned ? `marked resigned (${status || "no status"})` : "restored to active");
        }
        if ((nextLastDay || "") !== (employee.lastDay || "")) {
          reasons.push(
            nextLastDay
              ? `separation date → ${formatDate(nextLastDay, "MMMM d, yyyy")}`
              : "separation date cleared"
          );
        }
        if (reasons.length > 0) {
          changes.push({ employee, employeeId, status, nextResigned, nextLastDay, reasons });
        }
      }

      const unknownStatuses = [...unknown.entries()]
        .map(([status, count]) => ({ status, count }))
        .sort((a, b) => b.count - a.count);
      setSyncPreview({ changes, examined, unmatched, unknownStatuses });
      if (changes.length === 0) {
        notify(`Checked ${examined} matching records — everything already matches the file.`, "info");
      }
    } catch {
      notify("Could not read that file. Export it as .xlsx and try again.", "warn");
    } finally {
      setSyncing(false);
    }
  }

  function applyStatusSync() {
    if (!syncPreview) return;
    const next = employees.map((e) => {
      const change = syncPreview.changes.find((c) => c.employee.id === e.id);
      if (!change) return e;
      return {
        ...e,
        resignedStatus: change.nextResigned ? ("resigned" as const) : ("active" as const),
        lastDay: change.nextLastDay,
      };
    });
    setItems(next);
    notify(`Updated status and separation date on ${syncPreview.changes.length} employees`, "updated");
    setSyncPreview(null);
  }

  /**
   * The full name, built from the parts the same way an import builds it ("First M. Last")
   * unless it has been typed over by hand.
   */
  const composedName = formatFullName(firstName, middleName, lastName);
  const effectiveName = nameEdited || !composedName ? name : composedName;

  function handleAdd() {
    const finalName = effectiveName.trim();
    if (!finalName) return;
    const dateAdded = todayISO();
    // No longer asked for on the form; the requirements clock starts the day they're added,
    // and the date can still be set on the employee's own page.
    const sentISO = dateAdded;
    add({
      id: uuid(),
      name: finalName,
      // Kept separately from the display name so forms needing "SURNAME, FIRST MIDDLE"
      // can print the full middle name rather than an initial.
      firstName: firstName.trim() || undefined,
      middleName: middleName.trim() || undefined,
      lastName: lastName.trim() || undefined,
      position: position.trim() || undefined,
      department: department.trim() || undefined,
      client: client.trim() || undefined,
      reasonForLeaving: resignationReason.trim() || undefined,
      // Only carried when this is a reliever, so an ordinary hire keeps a clean record.
      isReliever: isReliever || undefined,
      relieverEndDate: isReliever && relieverEndDate ? new Date(relieverEndDate).toISOString() : undefined,
      replacedEmployeeName: isReliever ? replacedEmployeeName.trim() || undefined : undefined,
      relieverReason: isReliever ? relieverReason.trim() || undefined : undefined,
      replacedPosition: isReliever ? replacedPosition.trim() || undefined : undefined,
      replacedJobDuties: isReliever ? replacedJobDuties.trim() || undefined : undefined,
      workLocation: isReliever ? workLocation.trim() || undefined : undefined,
      dateAdded,
      dateRequirementsSent: sentISO,
      dateHired: dateHired ? new Date(dateHired).toISOString() : undefined,
      requirementsDeadline: addDaysISO(sentISO, 14),
      requirements: emptyRequirements(),
      preEmploymentChecklist: emptyPreEmploymentChecklist(),
      onboardingChecklist: defaultOnboardingChecklist(),
      isRegular: false,
    });
    notify(`Employee added: "${finalName}"`, "created");
    setName("");
    setLastName("");
    setFirstName("");
    setMiddleName("");
    setNameEdited(false);
    setIsReliever(false);
    setRelieverEndDate("");
    setReplacedEmployeeName("");
    setRelieverReason("");
    setReplacedPosition("");
    setReplacedJobDuties("");
    setWorkLocation(DEFAULT_WORK_LOCATION);
    setPosition("");
    setDepartment("");
    setClient("");
    setResignationReason("");
    setDateHired("");
    setShowForm(false);
  }

  function parseExcelDate(val: unknown): string | undefined {
    if (!val) return undefined;
    if (val instanceof Date) {
      // Re-anchor to UTC midnight using the LOCAL calendar fields the xlsx
      // library gave us, so the imported day never shifts due to timezone.
      return new Date(Date.UTC(val.getFullYear(), val.getMonth(), val.getDate())).toISOString();
    }
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (!trimmed || /not yet set/i.test(trimmed)) return undefined;
      const d = new Date(trimmed);
      if (isNaN(d.getTime())) return undefined;
      return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString();
    }
    if (typeof val === "number") {
      // Excel serial date (days since 1899-12-30), UTC-anchored directly.
      const utcMs = Math.round((val - 25569) * 86400 * 1000);
      const d = new Date(utcMs);
      if (isNaN(d.getTime())) return undefined;
      return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
    }
    return undefined;
  }

  function toTitleCase(text: string): string {
    return text
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  }

  function formatFullName(first: string, middle: string, last: string): string {
    const firstFormatted = toTitleCase(first);
    const lastFormatted = toTitleCase(last);
    const middleInitial = middle.trim() ? `${middle.trim().charAt(0).toUpperCase()}.` : "";
    return [firstFormatted, middleInitial, lastFormatted].filter(Boolean).join(" ").trim();
  }

  function formatGrossAmount(val: unknown): string | undefined {
    let num: number | undefined;
    if (typeof val === "number") num = val;
    else if (typeof val === "string" && val.trim()) {
      const parsed = parseFloat(val.replace(/,/g, ""));
      if (!isNaN(parsed)) num = parsed;
    }
    if (num === undefined) return undefined;
    return num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  async function handleImportExcel(file: File) {
    setImporting(true);
    try {
      const XLSX = await import("@e965/xlsx");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array", cellDates: true });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });

      const imported: Employee[] = [];
      for (const row of rows) {
        const fullNameCol = String(row["Full Name"] || row["Employee Name"] || "").trim();
        const firstName = String(row["First Name"] || "").trim();
        const middleName = String(row["Middle Name"] || "").trim();
        const lastName = String(row["Last Name"] || "").trim();
        let name = fullNameCol;
        if (!name) name = formatFullName(firstName, middleName, lastName);
        if (!name || /^admin\b/i.test(name)) continue;

        const statusRaw = String(row["Employee Status"] || "").trim();
        const resigned = isSeparatedStatus(statusRaw);
        const rawAddress = String(row["Address"] || "")
          .replace(/^\s*Address\s*1:\s*/i, "")
          .replace(/\s*Philippines\.?\s*$/i, "")
          .replace(/\n+/g, " ")
          .trim();
        const dateAdded = todayISO();
        const gross = formatGrossAmount(row["Monthly Gross"]);
        const basicSalary = formatGrossAmount(row["Base Salary"]);
        const lastDay = parseExcelDate(row["Separation Date"]);
        const emailRaw = String(row["Email"] || row["Contact Info"] || "")
          .replace(/^\s*Email:\s*/i, "")
          .trim();

        imported.push({
          id: uuid(),
          name,
          position: String(row["Position"] || "").trim() || undefined,
          department: String(row["Department"] || "").trim() || undefined,
          gender: String(row["Gender"] || "").trim() || undefined,
          birthday: parseExcelDate(row["Birthday"]),
          dateAdded,
          requirementsDeadline: addDaysISO(dateAdded, 14),
          requirements: emptyRequirements(),
          preEmploymentChecklist: emptyPreEmploymentChecklist(),
          onboardingChecklist: defaultOnboardingChecklist(),
          isRegular: statusRaw.toLowerCase() === "regular",
          resignedStatus: resigned ? "resigned" : "active",
          reasonForLeaving: String(row["Reason for Leaving"] || "").trim() || undefined,
          dateHired: parseExcelDate(row["Hire Date"]),
          lastDay,
          homeAddress: rawAddress || undefined,
          homeCity: String(row["City"] || "").trim() || undefined,
          firstName: firstName || undefined,
          middleName: middleName || undefined,
          lastName: lastName || undefined,
          companyIdNumber: String(row["Employee ID"] || "").trim() || undefined,
          biometricsNo: String(row["Biometric ID"] || "").trim() || undefined,
          philhealthNo: String(row["PhilHealth"] || "").trim() || undefined,
          basicSalary: basicSalary,
          totalMonthlyGrossCompensation: gross,
          realcognitaEmail: emailRaw || undefined,
          immediateSupervisor:
            String(row["Immediate Supervisor"] || "").trim() || undefined,
        });
      }

      if (imported.length === 0) {
        notify("No valid rows found to import.", "warn");
        return;
      }

      setItems([...employees, ...imported]);
      notify(`Imported ${imported.length} employee(s) from Excel`, "created");
    } catch (err) {
      notify(`Import failed: ${err instanceof Error ? err.message : "Unknown error"}`, "warn");
    } finally {
      setImporting(false);
    }
  }

  /**
   * Fills in the separate Last / Middle / First name columns on records that already
   * exist, matched on Employee ID and falling back to the display name.
   *
   * Records imported before those columns existed only have a display name like
   * "Patricia Mae B. Mallari", and a display name cannot be taken apart reliably — the
   * middle name has already been shortened to an initial, and a surname of two or three
   * words ("San Pedro III", "Dela Cruz") is indistinguishable from a middle name. That is
   * why the ER2 form can only print "MALLARI, PATRICIA MAE B." today. With the real parts
   * on file it prints the full middle name.
   *
   * Only the three name fields are written; the display name and everything else on the
   * record are left exactly as they are.
   */
  async function handleImportNameParts(file: File) {
    setImporting(true);
    try {
      const XLSX = await import("@e965/xlsx");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array", cellDates: true });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });

      const byId = new Map<string, Record<string, unknown>>();
      const byName = new Map<string, Record<string, unknown>>();
      for (const row of rows) {
        const id = String(row["Employee ID"] || "").trim();
        if (id) byId.set(id, row);
        const first = String(row["First Name"] || "").trim();
        const middle = String(row["Middle Name"] || "").trim();
        const last = String(row["Last Name"] || "").trim();
        const display = formatFullName(first, middle, last).toLowerCase();
        if (display) byName.set(display, row);
      }

      let matched = 0;
      let withMiddle = 0;
      const updated = employees.map((e) => {
        const row =
          byId.get(String(e.companyIdNumber || "").trim()) || byName.get(e.name.trim().toLowerCase());
        if (!row) return e;
        const firstName = String(row["First Name"] || "").trim();
        const middleName = String(row["Middle Name"] || "").trim();
        const lastName = String(row["Last Name"] || "").trim();
        if (!firstName && !middleName && !lastName) return e;
        matched += 1;
        if (middleName) withMiddle += 1;
        return {
          ...e,
          firstName: firstName || e.firstName,
          middleName: middleName || e.middleName,
          lastName: lastName || e.lastName,
        };
      });

      if (matched === 0) {
        notify(
          "No matching employees found. The file needs Employee ID, Last Name, Middle Name and First Name columns.",
          "warn"
        );
        return;
      }
      setItems(updated);
      notify(
        `Updated name parts on ${matched} employee(s) — ${withMiddle} now carry a full middle name`,
        "updated"
      );
    } catch (err) {
      notify(`Update failed: ${err instanceof Error ? err.message : "Unknown error"}`, "warn");
    } finally {
      setImporting(false);
    }
  }

  async function handleImportEmailSupervisor(file: File) {
    setImporting(true);
    try {
      const XLSX = await import("@e965/xlsx");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array", cellDates: true });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });

      let matched = 0;
      const updated = employees.map((e) => {
        const row = rows.find(
          (r) =>
            String(r["Employee Name"] || "").trim().toLowerCase() === e.name.trim().toLowerCase()
        );
        if (!row) return e;
        const email = String(row["Email"] || "").trim();
        const supervisor = String(row["Immediate Supervisor"] || "").trim();
        if (!email && !supervisor) return e;
        matched += 1;
        return {
          ...e,
          realcognitaEmail: email || e.realcognitaEmail,
          immediateSupervisor: supervisor || e.immediateSupervisor,
        };
      });

      if (matched === 0) {
        notify("No matching employee names found to update.", "warn");
        return;
      }
      setItems(updated);
      notify(`Updated Email/Supervisor for ${matched} employee(s)`, "updated");
    } catch (err) {
      notify(`Update failed: ${err instanceof Error ? err.message : "Unknown error"}`, "warn");
    } finally {
      setImporting(false);
    }
  }

  if (!hydrated) return null;

  const duplicateGroups = (() => {
    const byName = new Map<string, Employee[]>();
    employees.forEach((e) => {
      const key = e.name.trim().toLowerCase();
      if (!key) return;
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key)!.push(e);
    });
    return Array.from(byName.values()).filter((group) => group.length > 1);
  })();
  const duplicateCount = duplicateGroups.reduce((sum, g) => sum + g.length - 1, 0);

  function deleteDuplicate(id: string, name: string) {
    remove(id);
    notify(`Duplicate removed: "${name}"`, "deleted");
  }

  function keepNewestDeleteRest(group: Employee[]) {
    const sorted = [...group].sort((a, b) => (a.dateAdded < b.dateAdded ? 1 : -1));
    const [keep, ...rest] = sorted;
    setItems(employees.filter((e) => !rest.some((r) => r.id === e.id)));
    notify(`Kept "${keep.name}" (newest), removed ${rest.length} duplicate(s)`, "deleted");
  }

  function deleteAllEmployees() {
    setItems([]);
    notify(`Deleted all ${employees.length} employee(s)`, "deleted");
    setConfirmDeleteAll(false);
  }

  const SEPTEMBER_EXCLUDED_NAMES = [
    "Wilmar L. Gonzales",
    "Mark Joseph M. Cabalquinto",
    "Hazel E. Bayani",
    "Maria Elena S. Mirador",
    "Rachelle Jade A. Pedron",
    "Elaiza Laceda",
    "Precious G. Abalos",
  ].map((n) => n.trim().toLowerCase());

  function bulkMarkComplete() {
    const now = todayISO();
    const updated = employees.map((e) => {
      if (SEPTEMBER_EXCLUDED_NAMES.includes(e.name.trim().toLowerCase())) return e;
      return {
        ...e,
        requirements: { listOfRequirements: "complete", preEmploymentMedical: "complete" } as Employee["requirements"],
        requirementsCompletedAt: now,
        onboardingChecklist: (e.onboardingChecklist || []).map((cat) => ({
          ...cat,
          items: cat.items.map((it) => ({ ...it, checked: true })),
        })),
      };
    });
    setItems(updated);
    notify(
      `Marked requirements/onboarding complete for existing employees (excluded ${SEPTEMBER_EXCLUDED_NAMES.length} September hires)`,
      "updated"
    );
    setConfirmBulkComplete(false);
  }

  function bulkSyncTaskLists() {
    let added = 0;
    const updated = employees.map((e) => {
      const before = (e.onboardingChecklist || []).reduce((n, c) => n + c.items.length, 0);
      const onboardingChecklist = withNotesTaskListAdditions(e.onboardingChecklist || []);
      added += onboardingChecklist.reduce((n, c) => n + c.items.length, 0) - before;
      return { ...e, onboardingChecklist };
    });
    setItems(updated);
    notify(
      added
        ? `Added ${added} missing task list item(s) across ${employees.length} employee(s)`
        : "Every employee already has the full task list",
      added ? "updated" : "info"
    );
    setConfirmTaskListSync(false);
  }

  function bulkFixDateShift() {
    function plusOneDay(iso?: string): string | undefined {
      if (!iso) return iso;
      const d = new Date(iso);
      d.setUTCDate(d.getUTCDate() + 1);
      return d.toISOString();
    }
    const updated = employees.map((e) => ({
      ...e,
      birthday: plusOneDay(e.birthday),
      dateHired: plusOneDay(e.dateHired),
      lastDay: plusOneDay(e.lastDay),
      dateRequirementsSent: plusOneDay(e.dateRequirementsSent),
      lastPayDate: plusOneDay(e.lastPayDate),
    }));
    setItems(updated);
    notify(`Corrected date shift (+1 day) for ${employees.length} employee(s)`, "updated");
    setConfirmDateFix(false);
  }

  function statusOf(e: Employee) {
    const complete = Object.values(e.requirements).every(
      (s) => s === "complete"
    );
    if (complete) return { tone: "success" as const, label: "Complete" };
    if (isOverdue(e.requirementsDeadline))
      return { tone: "warn" as const, label: "Overdue" };
    return { tone: "accent" as const, label: "In progress" };
  }

  return (
    <div>
      <SectionHeading
        title="Employees"
        subtitle={`${employees.length} employee${employees.length === 1 ? "" : "s"} on file. Onboarding requirements, milestones, and regularization tracking.`}
        toolbar={
          <>
            {/* Everyday action first, then the data tools, then the destructive ones set
                apart — so "Delete all employees" is never a neighbour of a routine button. */}
            <Button onClick={() => setShowForm((s) => !s)}>+ Add employee</Button>

            <ToolbarDivider />

            <FileButton
              accept=".xlsx,.xls"
              disabled={importing}
              onFile={handleImportExcel}
              title="Add or update employee records from an HR export"
            >
              {importing ? "Importing…" : "Import from Excel"}
            </FileButton>
            <FileButton
              accept=".xlsx,.xls"
              disabled={importing}
              onFile={handleImportEmailSupervisor}
              title="Fill in company email and immediate supervisor on existing records"
            >
              {importing ? "Updating…" : "Update email / supervisor"}
            </FileButton>
            <FileButton
              accept=".xlsx,.xls"
              disabled={importing}
              onFile={handleImportNameParts}
              title="Fill in Last / Middle / First name on existing records so forms can print the full middle name"
            >
              {importing ? "Updating…" : "Update full names"}
            </FileButton>
            <FileButton
              accept=".xlsx,.xls"
              disabled={syncing}
              onFile={handleStatusSync}
              title="Re-read the HR export and correct employment status and separation dates"
            >
              {syncing ? "Checking…" : "Sync status / separation dates"}
            </FileButton>

            {duplicateCount > 0 && (
              <Button variant="ghost" onClick={() => setShowDuplicates((s) => !s)}>
                ⚠ {duplicateCount} duplicate{duplicateCount === 1 ? "" : "s"}
              </Button>
            )}

            {employees.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
                {confirmBulkComplete ? (
                  <>
                    <Button variant="danger" onClick={bulkMarkComplete}>
                      Confirm mark all complete
                    </Button>
                    <Button variant="ghost" onClick={() => setConfirmBulkComplete(false)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button variant="ghost" onClick={() => setConfirmBulkComplete(true)}>
                    Mark all complete
                  </Button>
                )}

                {confirmTaskListSync ? (
                  <>
                    <Button variant="danger" onClick={bulkSyncTaskLists}>
                      Confirm add task list items
                    </Button>
                    <Button variant="ghost" onClick={() => setConfirmTaskListSync(false)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="ghost"
                    onClick={() => setConfirmTaskListSync(true)}
                    title="Adds any standard Notes / Task List item an employee is missing, keeping their ticks and their own additions"
                  >
                    Sync onboarding task lists
                  </Button>
                )}

                {confirmDateFix ? (
                  <>
                    <Button variant="danger" onClick={bulkFixDateShift}>
                      Confirm +1 day fix
                    </Button>
                    <Button variant="ghost" onClick={() => setConfirmDateFix(false)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button variant="ghost" onClick={() => setConfirmDateFix(true)}>
                    Fix date shift (+1 day)
                  </Button>
                )}

                <ToolbarDivider />

                {confirmDeleteAll ? (
                  <>
                    <Button variant="danger" onClick={deleteAllEmployees}>
                      Confirm delete all ({employees.length})
                    </Button>
                    <Button variant="ghost" onClick={() => setConfirmDeleteAll(false)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button variant="danger" onClick={() => setConfirmDeleteAll(true)}>
                    Delete all employees
                  </Button>
                )}
              </div>
            )}
          </>
        }
      />

      {syncPreview && (
        <Card className="mb-6 border-accent">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Status sync — {syncPreview.changes.length} record
                {syncPreview.changes.length === 1 ? "" : "s"} will change
              </h2>
              <p className="mt-1 text-xs text-ink-muted">
                Matched {syncPreview.examined} employees by Employee ID. Only employment status and
                separation date are touched; nothing else on the record is altered.
                {syncPreview.unmatched.length > 0 &&
                  ` ${syncPreview.unmatched.length} row${
                    syncPreview.unmatched.length === 1 ? "" : "s"
                  } in the file had no matching employee and were skipped.`}
              </p>
              {syncPreview.unknownStatuses.length > 0 && (
                <p className="mt-2 text-xs text-warn">
                  Unrecognised Employee Status value
                  {syncPreview.unknownStatuses.length === 1 ? "" : "s"} in this file, left as
                  active:{" "}
                  {syncPreview.unknownStatuses
                    .map((u) => `"${u.status}" (${u.count})`)
                    .join(", ")}
                  . If any of these mean the person has left, tell me and I will add them.
                </p>
              )}
            </div>
            <div className="flex gap-2">
              <Button onClick={applyStatusSync} disabled={syncPreview.changes.length === 0}>
                Apply {syncPreview.changes.length} change
                {syncPreview.changes.length === 1 ? "" : "s"}
              </Button>
              <Button variant="ghost" onClick={() => setSyncPreview(null)}>
                Cancel
              </Button>
            </div>
          </div>

          {syncPreview.changes.length > 0 && (
            <TableWrap className="mt-3" maxHeight="24rem">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead>
                  <tr className="bg-background text-xs uppercase tracking-wide text-ink-muted">
                    <th className="px-3 py-2">Employee ID</th>
                    <th className="px-3 py-2">Employee Name</th>
                    <th className="px-3 py-2">Status in file</th>
                    <th className="px-3 py-2">What changes</th>
                  </tr>
                </thead>
                <tbody>
                  {syncPreview.changes.map((c) => (
                    <tr key={c.employee.id} className="border-t border-border">
                      <td className="px-3 py-2 text-ink-muted">{c.employeeId || "—"}</td>
                      <td className="px-3 py-2 text-ink">{c.employee.name}</td>
                      <td className="px-3 py-2">
                        <Pill tone={c.nextResigned ? "warn" : "success"}>{c.status || "—"}</Pill>
                      </td>
                      <td className="px-3 py-2 text-ink-muted">{c.reasons.join("; ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </Card>
      )}

      <EmployeeCountSummary employees={employees} />

      <AdvancedFilterView employees={employees} />
      <CentralizedCOETracker employees={employees} />

      {showDuplicates && duplicateGroups.length > 0 && (
        <Card className="mb-6">
          <h2 className="mb-1 text-sm font-semibold text-ink">
            Duplicate names ({duplicateGroups.length} group{duplicateGroups.length === 1 ? "" : "s"})
          </h2>
          <p className="mb-3 text-xs text-ink-muted">
            Employees sharing the exact same name (case-insensitive). Delete the ones you don&apos;t need.
          </p>
          <div className="flex flex-col gap-4">
            {duplicateGroups.map((group, i) => (
              <div key={i} className="rounded-md border border-border p-3">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-sm font-medium text-ink">{group[0].name}</p>
                  <button
                    onClick={() => keepNewestDeleteRest(group)}
                    className="text-xs text-accent hover:underline"
                  >
                    Keep newest, delete rest
                  </button>
                </div>
                <div className="flex flex-col gap-1">
                  {group.map((e) => (
                    <div key={e.id} className="flex items-center justify-between gap-3 text-sm">
                      <Link href={`/employees/${e.id}`} className="min-w-0 truncate text-ink hover:text-accent">
                        {[e.position, e.department].filter(Boolean).join(" · ") || "No details"} — added{" "}
                        {formatDate(e.dateAdded)}
                      </Link>
                      <button
                        onClick={() => deleteDuplicate(e.id, e.name)}
                        className="shrink-0 text-xs text-warn hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {showForm && (
        <Card className="mb-6">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Last Name
              <Input
                placeholder="e.g. Bayani"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                autoFocus
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              First Name
              <Input
                placeholder="e.g. Hazel"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Middle Name
              <Input
                placeholder="e.g. Enteria"
                value={middleName}
                onChange={(e) => setMiddleName(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-muted sm:col-span-3">
              Full Name
              <Input
                placeholder="Fills in from the three names above"
                value={effectiveName}
                onChange={(e) => {
                  setNameEdited(true);
                  setName(e.target.value);
                }}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Position
              <Input
                placeholder="Position"
                value={position}
                onChange={(e) => setPosition(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Department
              <Input
                placeholder="Department"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Client
              <Input
                placeholder="Client"
                value={client}
                onChange={(e) => setClient(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Hired/Onboarding Date
              <Input
                type="date"
                value={dateHired}
                onChange={(e) => setDateHired(e.target.value)}
              />
            </label>
          </div>
          <label className="mt-3 flex flex-col gap-1 text-xs text-ink-muted">
            Resignation Reason (optional, if applicable)
            <Input
              placeholder="e.g. Career growth, relocation"
              value={resignationReason}
              onChange={(e) => setResignationReason(e.target.value)}
            />
          </label>
          <label className="mt-4 flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={isReliever}
              onChange={(e) => setIsReliever(e.target.checked)}
              className="h-4 w-4 rounded border-border accent-accent"
            />
            Reliever — this employee is temporarily covering for someone
          </label>

          {isReliever && (
            <div className="mt-3 grid gap-3 rounded-lg border border-border bg-background p-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs text-ink-muted">
                End date of the reliever assignment
                <Input
                  type="date"
                  value={relieverEndDate}
                  onChange={(e) => setRelieverEndDate(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-ink-muted">
                Employee being replaced
                <EmployeeNameInput
                  placeholder="Full name of the employee being covered"
                  value={replacedEmployeeName}
                  onChange={setReplacedEmployeeName}
                  onSelect={(picked) => {
                    setReplacedEmployeeName(picked.name);
                    // The position being covered is that employee's own, so it is filled
                    // in — but only when blank, never over something already typed.
                    if (!replacedPosition.trim() && picked.position) setReplacedPosition(picked.position);
                  }}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-ink-muted">
                Position being replaced
                <Input
                  placeholder="e.g. Quantity Surveyor"
                  value={replacedPosition}
                  onChange={(e) => setReplacedPosition(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-ink-muted">
                Reason for the replacement
                <Input
                  placeholder="e.g. Maternity leave"
                  value={relieverReason}
                  onChange={(e) => setRelieverReason(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-ink-muted sm:col-span-2">
                Job duties of the position being replaced
                <Textarea
                  rows={3}
                  placeholder="Printed under Scope of Work on the temporary contract"
                  value={replacedJobDuties}
                  onChange={(e) => setReplacedJobDuties(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-ink-muted sm:col-span-2">
                Work location
                <select
                  value={workLocation === DEFAULT_WORK_LOCATION ? DEFAULT_WORK_LOCATION : "other"}
                  onChange={(e) =>
                    setWorkLocation(e.target.value === DEFAULT_WORK_LOCATION ? DEFAULT_WORK_LOCATION : "")
                  }
                  className="h-9 rounded-lg border border-border bg-surface px-3 text-sm text-ink"
                >
                  <option value={DEFAULT_WORK_LOCATION}>{DEFAULT_WORK_LOCATION}</option>
                  <option value="other">Other — type it below</option>
                </select>
                {workLocation !== DEFAULT_WORK_LOCATION && (
                  <Input
                    placeholder="Type the work location"
                    value={workLocation}
                    onChange={(e) => setWorkLocation(e.target.value)}
                  />
                )}
              </label>
            </div>
          )}

          <p className="mt-2 text-xs text-ink-muted">
            Full Name fills in from Last / First / Middle as &ldquo;First M. Last&rdquo; — type over
            it if this person is written differently. The three names are stored separately so the
            ER2 PhilHealth form can print the full middle name instead of an initial. Everything
            entered here can be seen and edited later by clicking the employee&apos;s name.
          </p>
          <div className="mt-3 flex gap-2">
            <Button onClick={handleAdd}>Save employee</Button>
            <Button variant="ghost" onClick={() => setShowForm(false)}>
              Cancel
            </Button>
          </div>
        </Card>
      )}

      <div className="flex flex-col gap-2">
        {employees.length === 0 && (
          <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-ink-muted">
            No employees added yet.
          </div>
        )}
        {/* Most recent hiring/onboarding date first; anyone without one goes last, newest
            added first among them. */}
        {[...employees]
          .sort((a, b) => {
            const ha = (a.dateHired || "").slice(0, 10);
            const hb = (b.dateHired || "").slice(0, 10);
            if (ha !== hb) {
              if (!ha) return 1;
              if (!hb) return -1;
              return ha < hb ? 1 : -1;
            }
            return a.dateAdded < b.dateAdded ? 1 : a.dateAdded > b.dateAdded ? -1 : 0;
          })
          .map((e) => {
          const status = statusOf(e);
          const missingCritical = getMissingCriticalItems(e);

          return (
            <Card key={e.id} className="flex items-center justify-between hover:border-accent transition-colors">
              <Link href={`/employees/${e.id}`} className="mr-3 shrink-0" aria-hidden tabIndex={-1}>
                <EmployeeAvatar path={e.photoPath} name={e.name} />
              </Link>
              <Link href={`/employees/${e.id}`} className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">
                  {e.name}
                  <EmployeeRelieverTag employee={e} />
                </p>
                <p className="text-xs text-ink-muted">
                  {[e.position, e.department].filter(Boolean).join(" · ") || "—"}
                </p>
                {missingCritical.length > 0 && (
                  <p className="mt-1 text-xs text-warn">
                    Missing: {missingCritical.join(", ")}
                  </p>
                )}
              </Link>
              <div className="flex items-center gap-3">
                <span className="text-xs text-ink-muted">
                  {e.dateHired
                    ? `Hired/Onboarding: ${formatDate(e.dateHired, "MMMM d, yyyy")}`
                    : "No hired/onboarding date"}
                </span>
                <Pill tone={isProfileComplete(e) ? "success" : "warn"}>
                  {isProfileComplete(e) ? "Profile complete" : "Profile incomplete"}
                </Pill>
                <Pill tone={isActive(e) ? "accent" : "neutral"}>
                  {isActive(e) ? "Active" : "Inactive"}
                </Pill>
                <Pill tone={status.tone}>{status.label}</Pill>
                {/* Name, position, department and client are all edited on the employee's
                    own page now, under Employee details, alongside everything else. */}
                <Link href={`/employees/${e.id}`} className={buttonClasses("ghost")}>
                  Edit details
                </Link>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------- Advanced Filtering & Views ------------------------- */

type CountGroup = "current" | "newHires" | "resigned";

/**
 * Two sheets: Current Employees (with the Upcoming New Hires section beneath its total) and
 * Resigned Employees (by month, with the resignation reason). The full name
 * prints as one column — a reader filing this by hand wants "Juan Dela Cruz", not three
 * cells to reassemble — and rows within a sheet are still ordered by surname, because that
 * is the order a personnel file is kept in even when the column itself is not split.
 */
async function exportEmployeeCounts(
  current: Employee[],
  newHires: Employee[],
  resigned: Employee[],
  coeIndex: Map<string, string>,
  /** Separation scheduled, last working day still ahead (not counted as resigned). */
  upcomingLastDay: Employee[] = []
) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  type Sheet = ReturnType<InstanceType<typeof ExcelJS.Workbook>["addWorksheet"]>;

  const bySurname = (a: Employee, b: Employee) =>
    employeeNameParts(a).surname.localeCompare(employeeNameParts(b).surname);
  // "Dela Cruz, Juan P." — the one column reads in filing order, in normal case rather
  // than the all-caps the folder label uses.
  const filingName = (e: Employee) => {
    const { surname, first, middleInitial } = employeeNameParts(e);
    if (!surname) return e.name || "";
    return [`${surname},`, first, middleInitial].filter(Boolean).join(" ");
  };

  const BASE_COLUMNS = [
    { header: "Employee ID", width: 14 },
    { header: "Full Name", width: 30 },
    { header: "Last Name", width: 18 },
    { header: "Middle Name", width: 18 },
    { header: "First Name", width: 20 },
    { header: "Position", width: 30 },
    { header: "Department", width: 20 },
    { header: "Immediate Supervisor", width: 24 },
  ];

  // The split name columns prefer what was entered in Employee details; older records
  // that only carry a full name fall back to reading it apart (middle initial at best).
  const nameColumns = (e: Employee) => {
    const parts = employeeNameParts(e);
    return [
      e.lastName?.trim() || parts.surname,
      e.middleName?.trim() || parts.middleInitial,
      e.firstName?.trim() || parts.first,
    ];
  };

  const YELLOW = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFFFFF00" } };
  /** A total line in yellow, wide enough to cover its text (No., ID and Full Name cells). */
  function totalLine(ws: Sheet, text: string) {
    const row = ws.addRow([text]);
    row.getCell(1).font = { bold: true };
    for (let c = 1; c <= 3; c++) row.getCell(c).fill = YELLOW;
    return row;
  }

  /** Widest text per column on the Current Employees sheet (header and data rows only). */
  const fit: number[] = [];
  const measure = (values: (string | number)[]) =>
    values.forEach((v, i) => (fit[i] = Math.max(fit[i] || 0, String(v ?? "").length)));
  /** No. and Employee ID: centred both ways. */
  const CENTRED = new Set([1, 2]);

  function addRows(ws: Sheet, rows: Employee[], dateLabel: string, extra?: string) {
    const columns = [{ header: "No.", width: 6 }, ...BASE_COLUMNS, { header: dateLabel, width: 18 }];
    if (extra) columns.push({ header: extra, width: 20 });
    ws.columns = columns.map((c) => ({ width: c.width }));

    const header = ws.addRow(columns.map((c) => c.header));
    measure(columns.map((c) => c.header));
    header.eachCell((c, col) => {
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0E5E56" } };
      c.alignment = { horizontal: CENTRED.has(col) ? "center" : "left", vertical: "middle" };
    });

    [...rows].sort(bySurname).forEach((e, i) => {
      const row: (string | number)[] = [
        i + 1,
        e.companyIdNumber || "",
        // ALL CAPS in the export only; the record keeps its own casing.
        filingName(e).toUpperCase(),
        ...nameColumns(e),
        e.position || "",
        e.department || "",
        e.immediateSupervisor || "",
        e.dateHired ? formatDate(e.dateHired, "MMMM d, yyyy") : "",
      ];
      if (extra) {
        const sep = separationDateOf(e, coeIndex);
        row.push(sep ? formatDate(sep, "MMMM d, yyyy") : "");
      }
      measure(row);
      const added = ws.addRow(row);
      added.eachCell({ includeEmpty: true }, (c, col) => {
        c.alignment = { horizontal: CENTRED.has(col) ? "center" : "left", vertical: "middle" };
      });
    });
  }

  // Current Employees: the active roster, its total, then New Hires as a second section
  // on the same sheet rather than a sheet of their own.
  const currentSheet = wb.addWorksheet("Current Employees");
  addRows(currentSheet, current, "Date Hired");
  currentSheet.addRow([]);
  totalLine(currentSheet, `Total Current Employees: ${current.length}`);
  currentSheet.addRow([]);
  // New Hires: hired, but their onboarding date is still ahead — labelled Upcoming.
  const newHireTitle = currentSheet.addRow([`New Hires (${newHires.length})`, "", "UPCOMING — hired, not yet onboarded"]);
  currentSheet.mergeCells(newHireTitle.number, 1, newHireTitle.number, 2);
  newHireTitle.getCell(1).font = { bold: true, color: { argb: "FF0A2E2A" } };
  newHireTitle.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE4F0EE" } };
  newHireTitle.getCell(3).font = { bold: true, color: { argb: "FF92400E" } };
  newHireTitle.getCell(3).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDE68A" } };
  addRows(currentSheet, newHires, "Date Hired");
  currentSheet.addRow([]);
  totalLine(currentSheet, `Total New Hires: ${newHires.length}`);
  // Every column as wide as its longest entry, so nothing is cut off or overlaps.
  fit.forEach((len, i) => {
    currentSheet.getColumn(i + 1).width = Math.min(60, Math.max(i === 0 ? 6 : 10, len + 3));
  });

  // (The Under 6-Month Probation sheet is no longer exported.)

  const resignedSheet = wb.addWorksheet("Resigned Employees");
  const resignedColumns = [
    { header: "No.", width: 6 },
    ...BASE_COLUMNS,
    { header: "Date Hired", width: 18 },
    { header: "Date of Resignation", width: 20 },
    { header: "Reason", width: 34 },
  ];
  resignedSheet.columns = resignedColumns.map((c) => ({ width: c.width }));
  const resignedHeader = resignedSheet.addRow(resignedColumns.map((c) => c.header));
  resignedHeader.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0E5E56" } };
  });

  const resignedByMonth = new Map<string, { e: Employee; day: string }[]>();
  resigned.forEach((e) => {
    const day = (separationDateOf(e, coeIndex) || "").slice(0, 10);
    const key = day ? day.slice(0, 7) : "none";
    resignedByMonth.set(key, [...(resignedByMonth.get(key) || []), { e, day }]);
  });
  const monthKeys = [...resignedByMonth.keys()].sort((a, b) =>
    a === "none" ? 1 : b === "none" ? -1 : a < b ? -1 : 1
  );
  monthKeys.forEach((key) => {
    const people = resignedByMonth
      .get(key)!
      .sort((a, b) => (a.day !== b.day ? (a.day < b.day ? -1 : 1) : bySurname(a.e, b.e)));
    const label =
      key === "none"
        ? "NO RESIGNATION DATE"
        : format(new Date(`${key}-01T00:00:00`), "MMMM yyyy").toUpperCase();
    // Yellow on the month and year only (the No. and ID cells under it), not the whole row.
    const heading = resignedSheet.addRow([label]);
    resignedSheet.mergeCells(heading.number, 1, heading.number, 2);
    heading.getCell(1).font = { bold: true };
    heading.getCell(1).fill = YELLOW;

    people.forEach(({ e, day }, i) => {
      resignedSheet.addRow([
        i + 1,
        e.companyIdNumber || "",
        filingName(e),
        ...nameColumns(e),
        e.position || "",
        e.department || "",
        e.immediateSupervisor || "",
        e.dateHired ? formatDate(e.dateHired, "MMMM d, yyyy") : "",
        day ? formatDate(`${day}T00:00:00.000Z`, "MMMM dd, yyyy") : "",
        // From COE for Resigned → Resignation Reason on the employee's page.
        separationReason(e, coeIndex),
      ]);
    });
    totalLine(resignedSheet, `TOTAL: ${people.length}`);
    resignedSheet.addRow([]);
  });
  totalLine(resignedSheet, `Total Resigned: ${resigned.length}`);

  // Upcoming Last Day: scheduled to leave, last working day not yet here — kept apart
  // from the resigned total above.
  resignedSheet.addRow([]);
  resignedSheet.addRow([]);
  const upTitle = resignedSheet.addRow([`UPCOMING LAST DAY (${upcomingLastDay.length})`]);
  resignedSheet.mergeCells(upTitle.number, 1, upTitle.number, 3);
  upTitle.getCell(1).font = { bold: true, color: { argb: "FF92400E" } };
  upTitle.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDE68A" } };
  resignedSheet.getColumn(12).width = Math.max(resignedSheet.getColumn(12).width || 0, 34);
  const upHeader = resignedSheet.addRow([
    "No.",
    ...BASE_COLUMNS.map((c) => c.header),
    "Date Hired",
    "Last Working Day",
    "Reason",
    "Team",
  ]);
  upHeader.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFB45309" } };
  });
  upcomingLastDay.forEach((e, i) => {
    resignedSheet.addRow([
      i + 1,
      e.companyIdNumber || "",
      filingName(e),
      ...nameColumns(e),
      e.position || "",
      e.department || "",
      e.immediateSupervisor || "",
      e.dateHired ? formatDate(e.dateHired, "MMMM d, yyyy") : "",
      e.lastDay ? formatDate(e.lastDay, "MMMM dd, yyyy") : "",
      // "Termination of Probationary – reason", or the resignation reason.
      separationReason(e, coeIndex),
      teamOf(e)?.team || "",
    ]);
  });
  resignedSheet.addRow([]);
  totalLine(resignedSheet, `Total Upcoming Last Day: ${upcomingLastDay.length}`);

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Employees - ${format(new Date(), "MMMM d, yyyy")}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return current.length + newHires.length + resigned.length;
}

function EmployeeCountSummary({ employees }: { employees: Employee[] }) {
  const [openGroup, setOpenGroup] = useState<CountGroup | null>(null);
  const [search, setSearch] = useState("");
  const [exporting, setExporting] = useState(false);
  const { items: coeRequests } = useSupabaseStore<COERequest>("hr_coe_requests", []);
  const { notify } = useNotifications();

  // Same split the Active/Resigned view uses, so the two screens cannot disagree.
  const { active: current, newHires, resigned, coeIndex } = groupEmployees(employees, coeRequests);

  // Often asked for: the count with and without Team Simonds Pampanga.
  const simonds = current.filter((e) => teamOf(e)?.team === SIMONDS_PAMPANGA).length;
  // Upcoming Last Day: separation scheduled (resignation or Termination of Probationary)
  // but the last working day hasn't come. Still counted as current until it does.
  const upcomingLastDay = [...current, ...newHires]
    .filter((e) => e.lastDay && !lastDayArrived(e.lastDay))
    .sort((a, b) => a.lastDay!.localeCompare(b.lastDay!));
  const groups: { key: CountGroup; label: string; list: Employee[] }[] = [
    { key: "current", label: "Current Employees", list: current },
    { key: "newHires", label: "New Hires (future onboarding date)", list: newHires },
    { key: "resigned", label: "Resigned Employees", list: resigned },
  ];

  function toggle(key: CountGroup) {
    setSearch("");
    setOpenGroup((prev) => (prev === key ? null : key));
  }

  const active = groups.find((g) => g.key === openGroup);
  const term = search.trim().toLowerCase();
  const visible = active
    ? [...active.list]
        .filter((e) =>
          !term
            ? true
            : [e.name, e.position, e.department, active.key === "resigned" ? separationReason(e, coeIndex) : ""].some(
                (v) => (v || "").toLowerCase().includes(term)
              )
        )
        .sort((a, b) => a.name.localeCompare(b.name))
    : [];

  return (
    <div className="mb-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {groups.map((g) => (
          <StatCard
            key={g.key}
            value={g.list.length}
            label={g.label}
            note={
              g.key === "current"
                ? `Team Simonds Pampanga: ${simonds} · Excluding Simonds Pampanga: ${current.length - simonds}`
                : g.key === "resigned"
                  ? `Total Resigned: ${resigned.length} · Upcoming Last Day: ${upcomingLastDay.length}`
                  : undefined
            }
            hint={openGroup === g.key ? "Hide list" : "View list"}
            active={openGroup === g.key}
            onClick={() => toggle(g.key)}
          />
        ))}
      </div>

      <Button
        onClick={async () => {
          setExporting(true);
          try {
            const count = await exportEmployeeCounts(current, newHires, resigned, coeIndex, upcomingLastDay);
            notify(`Exported ${count} employee(s) across 3 sheets`, "created");
          } finally {
            setExporting(false);
          }
        }}
        disabled={exporting}
        className="mt-3"
        title="One sheet each for Current Employees, New Hires, and Resigned Employees"
      >
        {exporting ? "Exporting…" : "Export to Excel"}
      </Button>

      {active && (
        <Card className="mt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">
              {active.label} — {visible.length}
              {term ? ` of ${active.list.length}` : ""}
            </h2>
            <div className="flex items-center gap-2">
              <div className="w-64">
                <Input
                  placeholder="Search name, position, department"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <Button variant="ghost" onClick={() => setOpenGroup(null)}>
                Close
              </Button>
            </div>
          </div>

          {active.key === "resigned" && (
            <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
              <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="font-semibold text-ink">Total Resigned: {resigned.length}</span>
                <span className="font-semibold text-amber-600 dark:text-amber-400">
                  Upcoming Last Day: {upcomingLastDay.length}
                </span>
                <span className="text-xs text-ink-muted">
                  Scheduled to leave; they move to Resigned on their last working day.
                </span>
              </div>
              {upcomingLastDay.length === 0 ? (
                <p className="text-xs text-ink-muted">No upcoming last working days.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border bg-surface">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead>
                      <tr className="bg-background text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        <th className="w-12 px-3 py-2 text-center">No.</th>
                        <th className="px-3 py-2">Employee Name</th>
                        <th className="px-3 py-2">Department</th>
                        <th className="px-3 py-2">Team</th>
                        <th className="px-3 py-2">Last Working Day</th>
                        <th className="px-3 py-2">Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {upcomingLastDay.map((e, i) => (
                        <tr key={e.id} className="border-t border-border">
                          <td className="px-3 py-2 text-center tabular-nums text-ink-muted">{i + 1}</td>
                          <td className="px-3 py-2">
                            <Link href={`/employees/${e.id}`} className="font-medium text-ink hover:text-accent">
                              {e.name.toUpperCase()}
                            </Link>
                            {e.probationTermination && (
                              <span className="ml-2 rounded-full bg-warn-soft px-2 py-0.5 text-[10px] font-semibold text-warn">
                                Termination of Probationary
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-ink-muted">{e.department || "—"}</td>
                          <td className="px-3 py-2 text-ink-muted">{teamOf(e)?.team || "—"}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-medium text-amber-600 dark:text-amber-400">
                            {formatDate(e.lastDay!, "MMMM d, yyyy")}
                          </td>
                          <td className="max-w-[320px] px-3 py-2 text-ink-muted">
                            {(e.probationTermination ? terminationReasonOf(e) : (e.reasonForLeaving || "").trim()) || (
                              <span className="text-ink-muted/60">No reason recorded</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {visible.length === 0 ? (
            <p className="text-sm text-ink-muted">No employees to show.</p>
          ) : (
            <div className="max-h-[28rem] overflow-y-auto">
              <div className="flex flex-col gap-1">
                {visible.map((e) => (
                  <Link
                    key={e.id}
                    href={`/employees/${e.id.split("~")[0]}`}
                    className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 transition-colors hover:border-accent"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-ink">{e.name}</span>
                      <span className="block truncate text-xs text-ink-muted">
                        {[e.position, e.department].filter(Boolean).join(" · ") || "—"}
                      </span>
                    </span>
                    {active.key === "resigned" ? (
                      // Last day, with the reason for leaving under it.
                      <span className="flex max-w-[45%] shrink-0 flex-col items-end text-right">
                        <span className="text-xs text-ink-muted">
                          {e.lastDay ? `Last day ${formatDate(e.lastDay)}` : "Resigned"}
                        </span>
                        <span
                          className={`truncate text-xs ${separationReason(e, coeIndex) ? "font-medium text-warn" : "text-ink-muted/60"}`}
                          title={separationReason(e, coeIndex) || undefined}
                        >
                          {separationReason(e, coeIndex) ? `Reason: ${separationReason(e, coeIndex)}` : "No reason recorded"}
                        </span>
                      </span>
                    ) : (
                    <span className="shrink-0 text-xs text-ink-muted">
                      {e.dateHired
                          ? `${active.key === "newHires" ? "Onboarding" : "Hired"} ${formatDate(e.dateHired)}`
                          : "—"}
                    </span>
                    )}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

type FilterCategory = "milestones" | "newHires";
type MilestoneType =
  | "birthday"
  | "relieverEnd"
  | "third"
  | "sixth"
  | "oneYear"
  | "twoYears"
  | "threeYears"
  // Views over the ones above: 1, 2 and 3 Years together, and the 6th-month raises.
  | "milestonesDate"
  | "wIncrease"
  | "pictures";

/** Months after the Hired/Onboarding Date each milestone falls on (0: not counted from it). */
const MILESTONE_MONTHS: Record<MilestoneType, number> = {
  birthday: 0,
  relieverEnd: 0,
  third: 3,
  sixth: 6,
  oneYear: 12,
  twoYears: 24,
  threeYears: 36,
  milestonesDate: 0,
  wIncrease: 6,
  pictures: 0,
};

const SIMONDS_PAMPANGA = "Team Simonds Pampanga";

/**
 * 6th Month's Concern, kept compact in the table: two lines and "Show more · Edit";
 * clicking opens the full note to read or edit (saved when the box loses focus).
 */
function ConcernCell({ value, onSave }: { value: string; onSave: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <div className="w-[340px]">
        <Textarea
          autoFocus
          rows={4}
          placeholder="Notes from the discussion with the employee"
          defaultValue={value}
          onBlur={(e) => onSave(e.target.value)}
          className="field-sizing-content max-h-64 min-h-24 resize-none overflow-y-auto text-sm"
        />
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="mt-1 text-[11px] font-semibold text-accent hover:underline"
        >
          Collapse ▲
        </button>
      </div>
    );
  }
  return value ? (
    <button
      type="button"
      onClick={() => setOpen(true)}
      title="Click to read or edit the full concern"
      className="block w-[280px] rounded-lg border border-border bg-surface px-3 py-2 text-left transition-colors hover:border-accent/60"
    >
      <span className="line-clamp-2 text-xs leading-relaxed text-ink">{value}</span>
      <span className="mt-1 block text-[11px] font-semibold text-accent">Show more · Edit ▼</span>
    </button>
  ) : (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="rounded-lg border border-dashed border-border px-3 py-1.5 text-xs text-ink-muted transition-colors hover:border-accent hover:text-accent"
    >
      + Add concern
    </button>
  );
}

/** Employment anniversaries: exported like the screenshot reference, "November 2026 – 1 Year". */
const ANNIVERSARIES: MilestoneType[] = ["oneYear", "twoYears", "threeYears"];
type TimeframePreset = "week" | "month" | "year" | "custom";

type FilterRow = {
  id: string;
  name: string;
  position: string;
  department: string;
  email: string;
  supervisor: string;
  date: string; // ISO
  /** Only on a Reliever Contract row: who and what the reliever is standing in for. */
  replacedName?: string;
  replacedReason?: string;
  replacedPosition?: string;
  /** Only on a New Hires row. */
  hobbies?: string;
  /** The employee's team (Grocery Package), shown in the milestone lists. */
  team?: string;
  /** Which milestone a row is for — tells 1, 2 and 3 Years apart under Milestones Date. */
  milestoneKind?: MilestoneType;
  /** Only on a W/Increase row: the 6th-month raise, amounts formatted without the ₱. */
  previousGross?: string;
  increasePercent?: string;
  newGross?: string;
  /** "Temporary Reliever" or "Absorbed", shown beside the name in every milestone list. */
  relieverTag?: string;
  /** When an absorbed reliever was taken on; never changes their milestone dates. */
  absorbedDate?: string;
  /** Only on a Reliever Contract row: their onboarding date and milestone dates. */
  hiredDate?: string;
  thirdDate?: string;
  sixthDate?: string;
  contractEndDate?: string;
  /** Only on a Resigned row: why they left, when the system can say. */
  reason?: string;
  /**
   * The date to show, when it differs from the one the row is filtered and sorted on — a
   * birthday row is placed by this year's occurrence but shows the birthday as recorded.
   */
  displayDate?: string;
};

/**
 * This year's occurrence of a birthday, as the same UTC-midnight form every stored date
 * uses. Built from the UTC day and month on purpose: rebuilding it as local midnight and
 * converting back lands on the previous day anywhere east of UTC, which is how a 28
 * September birthday was showing as the 27th.
 */
/** A milestone N months after the hire date, the same way the regular milestone lists count it. */
function milestoneDateISO(dateHired: string, months: number): string {
  const d = new Date(dateHired);
  d.setMonth(d.getMonth() + months);
  return d.toISOString();
}

/**
 * The birthday's occurrence inside [start, end] — any year the range covers — or null.
 * Matching is on month and day only, so April 1–30, 2027 finds an April 13 birthday.
 */
function birthdayInRange(birthday: string, start: string, end: string): string | null {
  const from = +start.slice(0, 4);
  const to = +end.slice(0, 4);
  for (let year = from; year <= to; year++) {
    const occurrence = birthdayThisYear(birthday, year);
    if (inRange(occurrence, start, end)) return occurrence;
  }
  return null;
}

function birthdayThisYear(birthday: string, year: number): string {
  const b = new Date(birthday);
  return new Date(Date.UTC(year, b.getUTCMonth(), b.getUTCDate())).toISOString();
}

function inRange(iso: string, start: string, end: string): boolean {
  const d = iso.slice(0, 10);
  return d >= start && d <= end;
}

function startOfWeekISO(base: Date): string {
  const day = base.getDay();
  const diff = (day === 0 ? -6 : 1) - day; // Monday start
  const monday = new Date(base);
  monday.setDate(base.getDate() + diff);
  return dayISO(monday);
}
function endOfWeekISO(base: Date): string {
  const start = startOfWeekISO(base);
  const d = new Date(start);
  d.setDate(d.getDate() + 4); // Monday + 4 = Friday
  return d.toISOString().slice(0, 10);
}
function startOfMonthISO(base: Date): string {
  return dayISO(new Date(base.getFullYear(), base.getMonth(), 1));
}
function endOfMonthISO(base: Date): string {
  return dayISO(new Date(base.getFullYear(), base.getMonth() + 1, 0));
}
function startOfYearISO(base: Date): string {
  return dayISO(new Date(base.getFullYear(), 0, 1));
}
function endOfYearISO(base: Date): string {
  return dayISO(new Date(base.getFullYear(), 11, 31));
}

function ddmmyyyy(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}
function spelledOut(iso: string): string {
  if (!iso) return "";
  return formatDate(iso, "MMMM d, yyyy");
}

const MILESTONE_LABELS: Record<MilestoneType, string> = {
  birthday: "Birthday",
  relieverEnd: "Reliever Contract",
  third: "3rd Month",
  sixth: "6th Month",
  oneYear: "1 Year",
  twoYears: "2 Years",
  threeYears: "3 Years",
  milestonesDate: "Milestones Date",
  wIncrease: "W/Increase",
  pictures: "Pictures",
};

/** Employees who received an increase at their 6th Month Appraisal / Regularization. */
function WIncreaseTable({ rows }: { rows: FilterRow[] }) {
  if (rows.length === 0) {
    return (
      <div className="mt-2 rounded-lg border border-dashed border-border p-6 text-center text-sm text-ink-muted">
        No 6th-month salary increases in this date range.
      </div>
    );
  }
  return (
    <div className="mt-2 overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[960px] text-left text-sm">
        <thead>
          <tr className="bg-background text-xs uppercase tracking-wide text-ink-muted">
            <th className="px-3 py-2">Employee Name</th>
            <th className="px-3 py-2">Position</th>
            <th className="px-3 py-2">Department</th>
            <th className="px-3 py-2">Team</th>
            <th className="px-3 py-2">Immediate Supervisor</th>
            <th className="px-3 py-2">6th Month Appraisal / Regularization Date</th>
            <th className="px-3 py-2">Previous Total Monthly Gross</th>
            <th className="px-3 py-2">Increase (%)</th>
            <th className="px-3 py-2">New Total Monthly Gross</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-border">
              <td className="px-3 py-2 text-ink">
                <Link href={`/employees/${r.id}`} className="hover:text-accent">
                  {r.name}
                </Link>
              </td>
              <td className="px-3 py-2 text-ink-muted">{r.position || "—"}</td>
              <td className="px-3 py-2 text-ink-muted">{r.department || "—"}</td>
              <td className="px-3 py-2 text-ink-muted">{r.team || "—"}</td>
              <td className="px-3 py-2 text-ink-muted">{r.supervisor || "—"}</td>
              <td className="whitespace-nowrap px-3 py-2 text-ink-muted">{formatDate(r.date, "MMMM d, yyyy")}</td>
              <td className="px-3 py-2 tabular-nums text-ink-muted">{r.previousGross ? `₱${r.previousGross}` : "—"}</td>
              <td className="px-3 py-2 tabular-nums text-ink-muted">{r.increasePercent ? `${r.increasePercent}%` : "—"}</td>
              <td className="px-3 py-2 font-medium tabular-nums text-ink">{r.newGross ? `₱${r.newGross}` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AdvancedFilterView({ employees }: { employees: Employee[] }) {
  const [expanded, setExpanded] = useState(false);
  const [category, setCategory] = useState<FilterCategory>("milestones");
  const [milestoneType, setMilestoneType] = useState<MilestoneType>("milestonesDate");
  // Pictures: picking a Team or Department replaces the date range.
  const [pictureTeam, setPictureTeam] = useState("");
  const [pictureDepartment, setPictureDepartment] = useState("");
  // Grocery Package sits beside the milestone tabs but is not a dated milestone.
  const [showGrocery, setShowGrocery] = useState(false);
  // The Reliever Contract row whose absorption date is being picked, and that date.
  const [absorbing, setAbsorbing] = useState<{ id: string; date: string } | null>(null);
  const today = new Date();
  const [preset, setPreset] = useState<TimeframePreset>("month");
  const [startDate, setStartDate] = useState(startOfMonthISO(today));
  const [endDate, setEndDate] = useState(endOfMonthISO(today));
  const [exporting, setExporting] = useState(false);
  const { notify } = useNotifications();
  const { items: milestoneNotes, add: addNote, update: updateNote } = useSupabaseStore<MilestoneNote>(
    "hr_milestone_notes",
    []
  );
  // Same store the Centralized COE Tracker writes, so a COE for Resigned added there
  // shows up in the Resigned Employees list here without any copying between the two.
  const { items: coeRequests } = useSupabaseStore<COERequest>("hr_coe_requests", []);
  const { update: updateEmployee } = useSupabaseStore<Employee>("hr_employees", []);

  function noteFor(employeeId: string, type: MilestoneType): string {
    const n = milestoneNotes.find((m) => m.employeeId === employeeId && m.milestoneType === type);
    return n?.note || "";
  }

  function setNoteFor(employeeId: string, type: MilestoneType, value: string) {
    const existing = milestoneNotes.find((m) => m.employeeId === employeeId && m.milestoneType === type);
    if (existing) {
      updateNote(existing.id, { note: value });
    } else {
      addNote({ id: `${employeeId}-${type}`, employeeId, milestoneType: type, note: value });
    }
  }

  function reasonFor(employeeId: string, type: MilestoneType): string {
    return milestoneNotes.find((m) => m.employeeId === employeeId && m.milestoneType === type)?.reason || "";
  }

  function concernFor(employeeId: string): string {
    return milestoneNotes.find((m) => m.employeeId === employeeId && m.milestoneType === "sixth")?.concern || "";
  }

  function setConcernFor(employeeId: string, value: string) {
    const concern = value.trim();
    if (concern === concernFor(employeeId)) return;
    const existing = milestoneNotes.find((m) => m.employeeId === employeeId && m.milestoneType === "sixth");
    if (existing) updateNote(existing.id, { concern });
    else addNote({ id: `${employeeId}-sixth`, employeeId, milestoneType: "sixth", note: "", concern });
    notify("6th Month's Concern saved", "updated");
  }

  function setReasonFor(employeeId: string, type: MilestoneType, value: string) {
    const existing = milestoneNotes.find((m) => m.employeeId === employeeId && m.milestoneType === type);
    // A probationary termination takes its Reason for Resignation from this note, so keep
    // the two in step, unless a different reason was typed on the employee's page.
    const emp = employees.find((e) => e.id === employeeId);
    if (type === "sixth" && emp?.probationTermination) {
      const current = (emp.terminationReason || "").trim();
      if (!current || current === PROBATION_TERMINATION_REASON || current === (existing?.reason || "").trim()) {
        updateEmployee(emp.id, { terminationReason: value.trim() || undefined });
      }
    }
    if (existing) updateNote(existing.id, { reason: value });
    else addNote({ id: `${employeeId}-${type}`, employeeId, milestoneType: type, note: "", reason: value });
  }

  // Shared classification — the same split the Employees count cards use.
  const coeIndex = resignedCoeIndex(coeRequests);

  /**
   * The blank Performance Evaluation form, uploaded once and reused for everyone.
   *
   * A quarter-megabyte, and this page — the one people land on — used to pull it down on
   * every visit whether or not the 6th Month tab, the only place it is used, was ever
   * opened. `autoLoad` only fires once that tab actually is.
   */
  const { items: perfTemplates, setItems: setPerfTemplates } = useSupabaseStore<{
    id: string;
    dataUrl: string;
    fileName: string;
    uploadedAt: string;
  }>("hr_perf_eval_docx_template", [], {
    autoLoad: category === "milestones" && milestoneType === "sixth",
  });
  const perfTemplate = perfTemplates[0];
  const [perfBusyId, setPerfBusyId] = useState<string | null>(null);
  const [thirdBusyId, setThirdBusyId] = useState<string | null>(null);

  async function uploadPerfTemplate(file: File) {
    // A Word form, because the filled evaluation goes out as Word for people to edit.
    if (!/.docx$/i.test(file.name)) {
      notify("The Performance Evaluation template needs to be a Word (.docx) file.", "warn");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      notify("That file is over 8MB — save a lighter copy and try again.", "warn");
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("read failed"));
      reader.readAsDataURL(file);
    });
    setPerfTemplates([
      { id: "template", dataUrl, fileName: file.name, uploadedAt: todayISO() },
    ]);
    notify(`Performance Evaluation template saved (${file.name})`, "created");
  }

  /**
   * The blank 3rd Month Probationary Evaluation, as a Word file. Loaded on the same terms
   * as the 6th-month one: only once the tab that uses it is open.
   */
  const { items: thirdTemplates, setItems: setThirdTemplates } = useSupabaseStore<{
    id: string;
    dataUrl: string;
    fileName: string;
    uploadedAt: string;
  }>("hr_third_month_eval_template", [], {
    autoLoad: category === "milestones" && milestoneType === "third",
  });
  const thirdTemplate = thirdTemplates[0];

  async function uploadThirdTemplate(file: File) {
    if (!/\.docx$/i.test(file.name)) {
      notify("The 3rd Month evaluation template needs to be a Word (.docx) file.", "warn");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      notify("That file is over 8MB — save a lighter copy and try again.", "warn");
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("read failed"));
      reader.readAsDataURL(file);
    });
    setThirdTemplates([{ id: "template", dataUrl, fileName: file.name, uploadedAt: todayISO() }]);
    notify(`3rd Month evaluation template saved (${file.name})`, "created");
  }

  /** Puts one employee's name on the 3rd-month form and downloads it as Word. */
  async function downloadThirdEval(row: FilterRow) {
    if (!thirdTemplate) {
      notify("Upload the blank 3rd Month Evaluation (.docx) first.", "warn");
      return;
    }
    const employee = employees.find((e) => e.id === row.id);
    if (!employee) return;
    setThirdBusyId(row.id);
    try {
      const result = await buildThirdMonthEvaluationDocx(thirdTemplate.dataUrl, employee);
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = thirdMonthEvaluationFileName(employee.name);
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify(
        result.named
          ? `3rd Month Evaluation ready for ${employee.name}`
          : "Downloaded, but the template has no “NAME:” line — the name will need writing in.",
        result.named ? "created" : "warn"
      );
    } catch (err) {
      notify(
        `Could not build the form: ${err instanceof Error ? err.message : "Unknown error"}`,
        "warn"
      );
    } finally {
      setThirdBusyId(null);
    }
  }

  /** Fills the template for one employee and downloads it under their name. */
  async function downloadPerfEval(row: FilterRow) {
    if (!perfTemplate) {
      notify("Upload the blank Performance Evaluation (Word) first.", "warn");
      return;
    }
    const employee = employees.find((e) => e.id === row.id);
    if (!employee) return;
    setPerfBusyId(row.id);
    try {
      const result = await buildPerformanceEvaluationDocx(perfTemplate.dataUrl, {
        fullName: employee.name,
        department: employee.department || "",
        position: employee.position || "",
        dateEmployed: employee.dateHired ? formatDate(employee.dateHired, "MMMM d, yyyy") : "",
        // The "To" of the period covered is the 6th-month milestone shown in this table.
        sixthMonth: formatDate(row.date, "MMMM d, yyyy"),
      });
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = performanceEvaluationDocxFileName(employee.name);
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      if (result.missing.length > 0) {
        notify(
          `Downloaded, but these fields were not found in the template: ${result.missing.join(", ")}. Check it is the blank form.`,
          "warn"
        );
      } else {
        notify(`Performance Evaluation ready for ${employee.name}`, "created");
      }
    } catch (err) {
      notify(`Could not build the form: ${err instanceof Error ? err.message : "Unknown error"}`, "warn");
    } finally {
      setPerfBusyId(null);
    }
  }

  const separationDate = (e: Employee) => separationDateOf(e, coeIndex);

  /**
   * Every Temporary Reliever still on their engagement, whatever the date range (there
   * are few of them and they should never drop out of sight), soonest contract end first
   * and anyone without an end date last. Their 3rd Month, 6th Month and 1 Year milestones
   * also appear in the regular lists, labelled. Shared by the screen and the export.
   */
  function relieverRows(): FilterRow[] {
    return employees
      .filter((e) => isTemporaryReliever(e) && separationDate(e) === null)
      .map((e) => {
        const end = e.relieverEndDate ? new Date(e.relieverEndDate).toISOString() : "";
        return {
          // Sorted on the contract end; no end date sorts last.
          ...toFilterRow(e, end || "9999-12-31T00:00:00.000Z"),
          relieverTag: "Temporary Reliever",
          hiredDate: e.dateHired || "",
          thirdDate: e.dateHired ? milestoneDateISO(e.dateHired, 3) : "",
          sixthDate: e.dateHired ? milestoneDateISO(e.dateHired, 6) : "",
          contractEndDate: end,
        };
      });
  }

  /**
   * Relievers already absorbed, latest first, with the absorption date kept beside the
   * onboarding date and milestones it leaves untouched — the history under the active list.
   */
  function absorbedRows(): FilterRow[] {
    return employees
      .filter((e) => isAbsorbed(e) && separationDate(e) === null)
      .map((e) => ({
        ...toFilterRow(e, e.relieverAbsorbedDate!),
        relieverTag: "Absorbed",
        absorbedDate: e.relieverAbsorbedDate,
        hiredDate: e.dateHired || "",
        thirdDate: e.dateHired ? milestoneDateISO(e.dateHired, 3) : "",
        sixthDate: e.dateHired ? milestoneDateISO(e.dateHired, 6) : "",
      }))
      .sort((a, b) => (a.date < b.date ? 1 : -1));
  }

  /**
   * Records the official absorption date. Only that date is written: the onboarding date,
   * and the 3rd Month / 6th Month / 1 Year milestones counted from it, stay exactly as
   * they were.
   */
  function confirmAbsorbed(row: FilterRow) {
    if (!absorbing?.date) return;
    updateEmployee(row.id, { relieverAbsorbedDate: `${absorbing.date}T00:00:00.000Z` });
    notify(
      `${row.name} absorbed on ${formatDate(`${absorbing.date}T00:00:00.000Z`, "MMMM d, yyyy")} — tag now reads Absorbed`,
      "created"
    );
    setAbsorbing(null);
  }

  function toFilterRow(e: Employee, date: string): FilterRow {
    return {
      id: e.id,
      name: e.name,
      position: e.position || "",
      department: e.department || "",
      email: e.realcognitaEmail || "",
      supervisor: e.immediateSupervisor || "",
      team: teamOf(e)?.team || "",
      date,
    };
  }

  /**
   * Current employees whose milestone, counted from their Hired/Onboarding Date, falls in
   * the selected range. Shared by the screen and the export.
   */
  function regularMilestoneRows(kind: MilestoneType): FilterRow[] {
    return employees
      .filter((e) => e.dateHired && separationDate(e) === null)
      .map((e) => ({
        ...toFilterRow(e, milestoneDateISO(e.dateHired!, MILESTONE_MONTHS[kind])),
        relieverTag: relieverTagOf(e) || undefined,
        absorbedDate: e.relieverAbsorbedDate,
        milestoneKind: kind,
      }))
      .filter((r) => inRange(r.date, startDate, endDate));
  }

  /** Current employees whose birthday this year falls in the range, soonest first. */
  function birthdayRows(): FilterRow[] {
    return employees
      .filter((e) => e.birthday && separationDate(e) === null && birthdayInRange(e.birthday, startDate, endDate))
      .map((e) => ({
        ...toFilterRow(e, birthdayInRange(e.birthday!, startDate, endDate)!),
        // Filtered and sorted on this year's occurrence, but shown as recorded.
        displayDate: e.birthday,
        milestoneKind: "birthday" as const,
      }))
      .sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  /** Milestones Date: the 1st, 2nd and 3rd anniversaries in the range, together. */
  function anniversaryRows(): FilterRow[] {
    return ANNIVERSARIES.flatMap((k) => regularMilestoneRows(k));
  }

  /**
   * W/Increase: current employees who received a raise at their 6th Month Appraisal /
   * Regularization, dated on that 6th-month milestone. An applied raise is read from the
   * salary history (the record's gross has already moved); one not applied yet is worked
   * out from the current gross and the percentage set in the 6th Month list.
   */
  function wIncreaseRows(): FilterRow[] {
    const list: FilterRow[] = [];
    employees.forEach((e) => {
      if (!e.dateHired || separationDate(e) !== null) return;
      const date = milestoneDateISO(e.dateHired, 6);
      if (!inRange(date, startDate, endDate)) return;
      const applied = (e.salaryHistory || []).find((h) => h.reason === REGULARIZATION_RAISE_REASON);
      const pending = !applied && e.sixthMonthSalaryReview === "withIncrease" ? regularizationIncrease(e) : null;
      if (!applied && !pending) return;
      const previous = applied ? parseAmount(applied.previousTotalMonthlyGrossCompensation) : pending!.currentGross;
      const recorded = applied ? parseAmount(applied.newTotalMonthlyGrossCompensation) : null;
      let percent = applied
        ? parseAmount(applied.increasePercent ?? e.regularizationIncreasePercent)
        : pending!.percent;
      if (percent === null && previous && recorded) percent = (recorded / previous - 1) * 100;
      const computed = previous !== null && percent !== null ? previous * (1 + percent / 100) : null;
      const newGross = recorded ?? computed;
      list.push({
        ...toFilterRow(e, date),
        previousGross: previous !== null ? formatAmount(previous) : "",
        increasePercent: percent !== null ? String(Math.round(percent * 100) / 100) : "",
        newGross: newGross !== null ? formatAmount(newGross) : "",
      });
    });
    return list;
  }

  const rows: FilterRow[] = (() => {
    if (category === "newHires") {
      // Active only: anyone who has since resigned drops off, whatever their hire date.
      return employees
        .filter((e) => e.dateHired && inRange(e.dateHired, startDate, endDate) && separationDate(e) === null)
        .map((e) => ({
          id: e.id,
          name: e.name,
          position: e.position || "",
          department: e.department || "",
          email: e.realcognitaEmail || "",
          supervisor: e.immediateSupervisor || "",
          date: e.dateHired!,
          hobbies: e.hobbies || "",
        }));
    }
    // milestones
    if (milestoneType === "birthday") return birthdayRows();
    if (milestoneType === "relieverEnd") return relieverRows();
    if (milestoneType === "milestonesDate") return anniversaryRows();
    if (milestoneType === "wIncrease") return wIncreaseRows();
    // Pictures: current employees hired/onboarded within the dates.
    if (milestoneType === "pictures") {
      return employees
        .filter((e) => e.dateHired && inRange(e.dateHired, startDate, endDate) && separationDate(e) === null)
        .map((e) => toFilterRow(e, e.dateHired!));
    }
    return regularMilestoneRows(milestoneType);
  })().sort((a, b) => (a.date < b.date ? -1 : 1));

  const isMilestoneView = category === "milestones";
  const picturesByGroup = isMilestoneView && milestoneType === "pictures" && !!(pictureTeam || pictureDepartment);
  const groceryView = isMilestoneView && showGrocery;
  const isRelieverView = isMilestoneView && milestoneType === "relieverEnd";
  const dateColumnLabel =
    category === "newHires"
      ? "Hired Date"
      : isRelieverView
        ? "Reliever Contract End Date"
        : milestoneType === "milestonesDate"
          ? "Milestone Date"
          : MILESTONE_LABELS[milestoneType];

  function exportFileName(): string {
    const monday = new Date(startDate);
    const friday = new Date(endDate);
    if (preset === "week") {
      const sameMonth = monday.getMonth() === friday.getMonth();
      const coverage = sameMonth
        ? `${format(monday, "MMMM d")}-${format(friday, "d, yyyy")}`
        : `${format(monday, "MMMM d")}-${format(friday, "MMMM d, yyyy")}`;
      return `Employee Milestones - ${coverage}`;
    }
    if (preset === "year") {
      return `Employee Milestones - ${monday.getFullYear()}`;
    }
    return `Employee Milestones - ${periodLabel()}`;
  }

  /** The selected period in words: "November 2026", "2026", or "September – October 2026". */
  function periodLabel(): string {
    const from = new Date(`${startDate}T00:00:00`);
    const to = new Date(`${endDate}T00:00:00`);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return format(new Date(), "MMMM yyyy");
    const sameYear = from.getFullYear() === to.getFullYear();
    if (sameYear && from.getMonth() === to.getMonth()) return format(from, "MMMM yyyy");
    if (sameYear && from.getMonth() === 0 && to.getMonth() === 11) return String(from.getFullYear());
    return sameYear
      ? `${format(from, "MMMM")} – ${format(to, "MMMM yyyy")}`
      : `${format(from, "MMMM yyyy")} – ${format(to, "MMMM yyyy")}`;
  }

  /** "2026", or "2026–2027" when the range crosses into another year. */
  function yearLabel(): string {
    const a = startDate.slice(0, 4);
    const b = endDate.slice(0, 4);
    return a === b ? a : `${a}–${b}`;
  }

  function dynamicFileName(prefix: string): string {
    const monday = new Date(startDate);
    const friday = new Date(endDate);
    if (preset === "week") {
      const sameMonth = monday.getMonth() === friday.getMonth();
      const coverage = sameMonth
        ? `${format(monday, "MMMM")}${format(monday, "dd")}-${format(friday, "dd, yyyy")}`
        : `${format(monday, "MMMM dd")}-${format(friday, "MMMM dd, yyyy")}`;
      return `${prefix}-${coverage}`;
    }
    if (preset === "year") return `${prefix}-${monday.getFullYear()}`;
    return `${prefix}-${format(monday, "MMMM, yyyy")}`;
  }

  /**
   * New hires in the selected date range, earliest hire first, on one sheet named for
   * the month the range starts in.
   */
  async function handleExportNewHires() {
    setExporting(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();

      // One sheet for the selected range, named for the months it covers: "October New
      // Hires" / "October 2026 New Hires", or "October-December New Hires" / "October-
      // December 2026 New Hires" (each year shown when the range crosses one).
      const rangeStart = new Date(`${startDate}T00:00:00`);
      const rangeEnd = new Date(`${endDate}T00:00:00`);
      const sameMonth =
        rangeStart.getFullYear() === rangeEnd.getFullYear() && rangeStart.getMonth() === rangeEnd.getMonth();
      const sameYear = rangeStart.getFullYear() === rangeEnd.getFullYear();
      const sheetLabel = sameMonth ? format(rangeStart, "MMMM") : `${format(rangeStart, "MMMM")}-${format(rangeEnd, "MMMM")}`;
      const titleLabel = sameMonth
        ? format(rangeStart, "MMMM yyyy")
        : sameYear
          ? `${format(rangeStart, "MMMM")}-${format(rangeEnd, "MMMM yyyy")}`
          : `${format(rangeStart, "MMMM yyyy")}-${format(rangeEnd, "MMMM yyyy")}`;
      const ws = wb.addWorksheet(`${sheetLabel} New Hires`.slice(0, 31));
      ws.columns = [{ width: 10 }, { width: 32 }, { width: 34 }, { width: 24 }, { width: 24 }, { width: 32 }];
      const COLS = 6;
      const solid = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
      const edge = { style: "thin" as const, color: { argb: "FF1F2937" } };

      const titleRow = ws.addRow([`${titleLabel} New Hires`]);
      ws.mergeCells(titleRow.number, 1, titleRow.number, COLS);
      titleRow.height = 22;
      titleRow.getCell(1).font = { bold: true, size: 13, color: { argb: "FF000000" } };
      titleRow.getCell(1).fill = solid("FFEAF4F1");
      titleRow.getCell(1).alignment = { horizontal: "center", vertical: "middle" };

      const headerRow = ws.addRow(["No.", "Employee Name", "Position", "Department", "Hired Date", "Hobbies"]);
      headerRow.height = 20;
      headerRow.eachCell((c, col) => {
        c.font = { bold: true, color: { argb: "FFFFFFFF" } };
        c.fill = solid("FF0E5E56");
        c.alignment = { horizontal: col === 1 ? "center" : "left", vertical: "middle" };
      });

      const newHires = employees
        .filter((e) => e.dateHired && inRange(e.dateHired, startDate, endDate) && separationDate(e) === null)
        .sort((a, b) => (a.dateHired! < b.dateHired! ? -1 : a.dateHired! > b.dateHired! ? 1 : 0));

      // Everyone hired on the same day forms one block: "No." (how many started that
      // day) merged down its left, the block shaded as one, alternating two blues and
      // boxed off from the next day's.
      const byDay = new Map<string, Employee[]>();
      newHires.forEach((e) => {
        const day = e.dateHired!.slice(0, 10);
        byDay.set(day, [...(byDay.get(day) || []), e]);
      });
      [...byDay.values()].forEach((group, g) => {
        const shade = solid(g % 2 === 0 ? "FFDCE6F1" : "FFC5D9F1");
        const first = ws.rowCount + 1;
        group.forEach((e, i) => {
          const row = ws.addRow([
            i === 0 ? group.length : "",
            e.name,
            e.position || "",
            e.department || "",
            formatDate(e.dateHired!, "MMMM d, yyyy"),
            e.hobbies || "",
          ]);
          for (let col = 1; col <= COLS; col++) {
            const cell = row.getCell(col);
            cell.fill = shade;
            cell.alignment = { vertical: "middle" };
            cell.border = {
              left: col === 1 || col === 2 ? edge : undefined,
              right: col === 1 || col === COLS ? edge : undefined,
              top: i === 0 ? edge : undefined,
              bottom: i === group.length - 1 ? edge : undefined,
            };
          }
        });
        const last = ws.rowCount;
        if (last > first) ws.mergeCells(first, 1, last, 1);
        const count = ws.getCell(first, 1);
        count.font = { bold: true, size: 12 };
        count.alignment = { horizontal: "center", vertical: "middle" };
      });

      ws.addRow([]);
      const totalRow = ws.addRow([`Total: ${newHires.length}`]);
      totalRow.getCell(1).font = { bold: true };
      totalRow.getCell(1).fill = solid("FFFFFF00");

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${dynamicFileName("New Hires")}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify("Exported New Hires report to Excel", "created");
    } finally {
      setExporting(false);
    }
  }

  /**
   * Exports the milestone currently being looked at, and only that one, split into a
   * sheet per calendar month falling inside the chosen date range.
   *
   * It used to write all five milestones into one workbook regardless of what was on
   * screen, which meant every export had to be pruned by hand before it could be sent on.
   */
  async function handleExport() {
    setExporting(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();

      /** Adds one milestone's sheets: one per month, or a single sheet when named. */
      function addMilestoneSheets(type: MilestoneType, single?: string): number {
      const isThird = type === "third";
      const isSixth = type === "sixth";
      const isReliever = type === "relieverEnd";
      const isBirthday = type === "birthday";
      const isAnniversary = ANNIVERSARIES.includes(type);
      // Birthday, 6th Month and the 1 / 2 / 3 Year sheets get the centred title and yellow total.
      const isFormatted = isSixth || isBirthday || isAnniversary;

      /**
       * What each sheet is called inside: "October 2026 Regular Employees" for the 6th
       * month — the month they regularize — and "September 3rd Month Assessment" style for
       * the rest.
       */
      const sheetTitle = (monthLabel: string) =>
        isReliever
          ? "Temporary Relievers"
          : isSixth
          ? `${monthLabel} Regular Employees`
          : isThird
            ? `${monthLabel} ${MILESTONE_LABELS[type]} Assessment`
            : isAnniversary
              ? `${monthLabel} – ${MILESTONE_LABELS[type]}`
              : `${monthLabel} ${MILESTONE_LABELS[type]}`;

      const columns = isThird
        ? ["Employee Name", "Position", "Department", "Immediate Supervisor", "3rd Month Date"]
        : isSixth
          ? [
              "No.",
              "Employee Name",
              "Position",
              "Department",
              "Salary Status",
              "Previous Gross Salary",
              "Percentage",
              "New Gross",
              "6th Month Date",
              "Notes",
              "Not Regularized Reason",
              "6th Month's Concern",
            ]
          : isBirthday
            ? ["No.", "Employee Name", "Birthday"]
            : isReliever
              ? [
                  "Employee Name",
                  "Position",
                  "Department",
                  "Immediate Supervisor",
                  "Hire/Onboarding Date",
                  "3rd Month Milestone Date",
                  "6th Month Milestone Date",
                  "Contract End Date",
                  "Notes",
                ]
              : ["No.", "Employee Name", MILESTONE_LABELS[type]];

      /** The salary review as the export states it, straight off the employee record. */
      function salaryCells(id: string): [string, string] {
        const e = employees.find((x) => x.id === id);
        const review = e?.sixthMonthSalaryReview;
        if (review === "withIncrease") {
          const percent = (e?.regularizationIncreasePercent || "").trim();
          return ["With Increase", percent ? `${percent}%` : ""];
        }
        // Blank rather than "N/A": an unchanged salary simply has no percentage.
        if (review === "asIs") return ["As Is Salary", ""];
        // Never "As Is Salary" by default — nothing has been decided for this employee yet.
        return [NOT_SET_LABEL, ""];
      }

      /** Gross before the 6th-month raise — only for "With Increase", blank otherwise. */
      function previousGrossFor(e?: Employee): string {
        if (!e || e.sixthMonthSalaryReview !== "withIncrease") return "";
        const applied = (e.salaryHistory || []).find((h) => h.reason === REGULARIZATION_RAISE_REASON);
        const value = parseAmount(
          applied ? applied.previousTotalMonthlyGrossCompensation : e.totalMonthlyGrossCompensation
        );
        return value !== null ? formatAmount(value) : "";
      }

      /** "Sibal, Eren Mae I. (Temporary Reliever)" in the regular milestone sheets. */
      const nameCell = (r: FilterRow) =>
        !r.relieverTag
          ? r.name
          : r.relieverTag === "Absorbed" && r.absorbedDate
            ? `${r.name} (Absorbed ${formatDate(r.absorbedDate, "MMMM d, yyyy")})`
            : `${r.name} (${r.relieverTag})`;

      function rowFor(r: FilterRow, index: number): (string | number)[] {
        if (isReliever) {
          return [
            r.name,
            r.position,
            r.department,
            r.supervisor,
            ...[r.hiredDate, r.thirdDate, r.sixthDate, r.contractEndDate].map((d) =>
              d ? formatDate(d, "MMMM d, yyyy") : ""
            ),
            noteFor(r.id, type),
          ];
        }
        if (isBirthday) {
          return [
            index + 1,
            r.name,
            r.position,
            r.department,
            r.email,
            formatDate(r.displayDate || r.date, "MMMM d, yyyy"),
            noteFor(r.id, type),
          ];
        }
        if (isThird) {
          return [nameCell(r), r.position, r.department, r.supervisor, formatDate(r.date, "MMMM d, yyyy")];
        }
        if (isSixth) {
          const [status, percent] = salaryCells(r.id);
          const employee = employees.find((x) => x.id === r.id);
          // The "New Total Monthly Gross" from the employee's milestone; blank when none.
          const newGross = employee ? regularizationNewGross(employee) : null;
          return [
            index + 1,
            nameCell(r),
            r.position,
            r.department,
            status,
            previousGrossFor(employee),
            percent,
            newGross ? `₱${newGross}` : "",
            formatDate(r.date, "MMMM d, yyyy"),
            noteFor(r.id, "sixth"),
            noteFor(r.id, "sixth") === NOT_REGULARIZED ? reasonFor(r.id, "sixth") : "",
            concernFor(r.id),
          ];
        }
        // 1 / 2 / 3 Years: No., name and the milestone date only.
        return [index + 1, nameCell(r), formatDate(r.displayDate || r.date, "MMMM d, yyyy")];
      }

      function buildSheet(monthLabel: string, sheetName: string, sheetRows: FilterRow[]) {
        const ws = wb.addWorksheet(sheetName);
        ws.columns = columns.map((c) => ({
          width:
            c === "No."
              ? 8
              : c === "Employee Name"
                ? 32
                : c === "6th Month's Concern"
                  ? 45
                  : c.length < 16
                    ? 22
                    : c.length + 6,

        }));

        const titleRow = ws.addRow([sheetTitle(monthLabel)]);
        ws.mergeCells(titleRow.number, 1, titleRow.number, columns.length);
        titleRow.getCell(1).font = { bold: true, size: 13, color: { argb: "FF0A2E2A" } };
        titleRow.getCell(1).fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFE4F0EE" },
        };
        if (isFormatted) titleRow.getCell(1).alignment = { horizontal: "center", vertical: "middle" };

        const headerRow = ws.addRow(columns);
        headerRow.eachCell((cell) => {
          cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0E5E56" } };
        });

        if (isBirthday) {
          const solid = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
          const edge = { style: "thin" as const, color: { argb: "FF1F2937" } };
          const byDay = new Map<string, FilterRow[]>();
          sheetRows.forEach((r) => byDay.set(r.date.slice(0, 10), [...(byDay.get(r.date.slice(0, 10)) || []), r]));
          [...byDay.values()].forEach((group, g) => {
            const first = ws.rowCount + 1;
            group.forEach((r, i) => {
              const row = ws.addRow([
                i === 0 ? group.length : "",
                r.name,
                formatDate(r.displayDate || r.date, "MMMM d"),
              ]);
              for (let c = 1; c <= 3; c++) {
                const cell = row.getCell(c);
                cell.fill = solid(g % 2 === 0 ? "FFDCE6F1" : "FFC5D9F1");
                cell.alignment = { vertical: "middle" };
                cell.border = {
                  left: c <= 2 ? edge : undefined,
                  right: c === 1 || c === 3 ? edge : undefined,
                  top: i === 0 ? edge : undefined,
                  bottom: i === group.length - 1 ? edge : undefined,
                };
              }
            });
            const last = ws.rowCount;
            if (last > first) ws.mergeCells(first, 1, last, 1);
            ws.getCell(first, 1).font = { bold: true };
            ws.getCell(first, 1).alignment = { horizontal: "center", vertical: "middle" };
          });
        } else sheetRows.forEach((r, i) => {
          const added = ws.addRow(rowFor(r, i));
          // Not Regularized reads in red, as it does on screen.
          if (isSixth && noteFor(r.id, "sixth") === NOT_REGULARIZED) {
            [columns.indexOf("Notes") + 1, columns.indexOf("Not Regularized Reason") + 1].forEach((c) => {
              added.getCell(c).font = { bold: true, color: { argb: "FFDC2626" } };
            });
          }
        });

        // 6th Month: every column sized to its content, long notes wrapped, cells aligned
        // and boxed, header kept in view — so the sheet reads cleanly without adjusting.
        if (isSixth) {
          const first = headerRow.number;
          const last = ws.rowCount;
          const WRAP = new Set(["Notes", "Not Regularized Reason", "6th Month's Concern"]);
          const CENTER = new Set(["No.", "Salary Status", "Percentage", "6th Month Date"]);
          const RIGHT = new Set(["Previous Gross Salary", "New Gross"]);
          const thin = { style: "thin" as const, color: { argb: "FFBFBFBF" } };
          columns.forEach((name, i) => {
            let longest = name.length;
            for (let r = first + 1; r <= last; r++) longest = Math.max(longest, String(ws.getCell(r, i + 1).value ?? "").length);
            ws.getColumn(i + 1).width = WRAP.has(name)
              ? Math.min(name === "6th Month's Concern" ? 70 : 42, Math.max(18, longest + 2))
              : Math.min(48, Math.max(name === "No." ? 6 : 12, longest + 3));
          });
          headerRow.height = 30;
          for (let r = first; r <= last; r++) {
            columns.forEach((name, i) => {
              const cell = ws.getCell(r, i + 1);
              cell.border = { top: thin, left: thin, bottom: thin, right: thin };
              cell.alignment =
                r === first
                  ? { horizontal: "center", vertical: "middle", wrapText: true }
                  : {
                      horizontal: CENTER.has(name) ? "center" : RIGHT.has(name) ? "right" : "left",
                      vertical: "middle",
                      wrapText: WRAP.has(name),
                    };
            });
          }
          ws.views = [{ state: "frozen", ySplit: first }];
        }
        ws.addRow([]);
        const totalRow = ws.addRow([`Total: ${sheetRows.length}`]);
        totalRow.getCell(1).font = { bold: true };
        // The total is what gets read off the sheet, so it is picked out in yellow.
        if (isFormatted) {
          totalRow.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFF00" } };
          if (isBirthday) {
            totalRow.getCell(2).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFF00" } };
          }
        }

      }

      function computeRowsFor(kind: MilestoneType): FilterRow[] {
        if (kind === "birthday") return birthdayRows();
        if (kind === "relieverEnd") return relieverRows();
        return regularMilestoneRows(kind).sort((a, b) => (a.date < b.date ? -1 : 1));
      }

      if (single) {
        buildSheet(periodLabel(), single, computeRowsFor(type));
        return 1;
      }

      // One sheet per month the range actually covers, in date order. A range wholly
      // inside one month therefore produces one sheet, not twelve empty ones.
      const rows = computeRowsFor(type);
      const months = new Map<string, FilterRow[]>();
      // Temporary Relievers go on one sheet: that list is not tied to the date range.
      if (isReliever) months.set("relievers", rows);
      else rows.forEach((r) => {
        const key = format(new Date(r.date), "yyyy-MM");
        const list = months.get(key);
        if (list) list.push(r);
        else months.set(key, [r]);
      });

      if (months.size === 0) {
        // Still give them a workbook rather than a silent no-op, so an empty month reads
        // as "nobody is due" instead of as a failed download.
        buildSheet(format(new Date(startDate), "MMMM yyyy"), format(new Date(startDate), "MMMM yyyy"), []);
      } else {
        [...months.keys()].sort().forEach((key) => {
          if (key === "relievers") {
            buildSheet("", "Temporary Relievers", rows);
            // Absorbed relievers on a sheet of their own, absorption date beside the
            // onboarding date and milestones it did not change.
            const absorbed = absorbedRows();
            if (absorbed.length > 0) {
              const ws = wb.addWorksheet("Absorbed Relievers");
              const cols = [
                "Employee Name",
                "Position",
                "Department",
                "Immediate Supervisor",
                "Hire/Onboarding Date",
                "3rd Month Milestone Date",
                "6th Month Milestone Date",
                "Absorption Date",
              ];
              ws.columns = cols.map((c) => ({ width: c.length < 16 ? 22 : c.length + 6 }));
              const title = ws.addRow(["Absorbed Relievers"]);
              ws.mergeCells(title.number, 1, title.number, cols.length);
              title.getCell(1).font = { bold: true, size: 13, color: { argb: "FF0A2E2A" } };
              title.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE4F0EE" } };
              title.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
              const head = ws.addRow(cols);
              head.eachCell((c) => {
                c.font = { bold: true, color: { argb: "FFFFFFFF" } };
                c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0E5E56" } };
              });
              absorbed.forEach((r) =>
                ws.addRow([
                  r.name,
                  r.position,
                  r.department,
                  r.supervisor,
                  ...[r.hiredDate, r.thirdDate, r.sixthDate, r.absorbedDate].map((d) =>
                    d ? formatDate(d, "MMMM d, yyyy") : ""
                  ),
                ])
              );
              ws.addRow([]);
              ws.addRow([`Total: ${absorbed.length}`]).getCell(1).font = { bold: true };
            }
            return;
          }
          const label = format(new Date(`${key}-01T00:00:00`), "MMMM yyyy");
          buildSheet(label, label, months.get(key) || []);
        });
      }
      return months.size || 1;
      }

      /** W/Increase on one sheet, in the Birthday report's design: centred title, No., yellow TOTAL. */
      function addWIncreaseSheet(): number {
        const list = wIncreaseRows().sort((a, b) => (a.date < b.date ? -1 : 1));
        const cols = [
          "No.",
          "Employee Name",
          "Position",
          "Department",
          "6th Month Appraisal / Regularization Date",
          "Previous Total Monthly Gross Compensation Income",
          "Percentage of Increase (%)",
          "New Total Monthly Gross Compensation Income",
        ];
        const solid = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
        const ws = wb.addWorksheet("W-Increase Employees");
        ws.columns = cols.map((c) => ({ width: c === "No." ? 8 : c.length < 16 ? 22 : Math.min(c.length + 2, 30) }));
        const title = ws.addRow([`${yearLabel()} W/Increase Employees`]);
        ws.mergeCells(title.number, 1, title.number, cols.length);
        title.getCell(1).font = { bold: true, size: 13, color: { argb: "FF0A2E2A" } };
        title.getCell(1).fill = solid("FFE4F0EE");
        title.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
        const head = ws.addRow(cols);
        head.eachCell((c) => {
          c.font = { bold: true, color: { argb: "FFFFFFFF" } };
          c.fill = solid("FF0E5E56");
          c.alignment = { wrapText: true, vertical: "middle" };
        });
        list.forEach((r, i) =>
          ws.addRow([
            i + 1,
            r.name,
            r.position,
            r.department,
            formatDate(r.date, "MMMM d, yyyy"),
            r.previousGross ? `₱${r.previousGross}` : "",
            r.increasePercent ? `${r.increasePercent}%` : "",
            r.newGross ? `₱${r.newGross}` : "",
          ])
        );
        ws.addRow([]);
        const total = ws.addRow([`TOTAL: ${list.length}`]);
        total.getCell(1).font = { bold: true };
        total.getCell(1).fill = solid("FFFFFF00");
        total.getCell(2).fill = solid("FFFFFF00");
        return 1;
      }

      const type = milestoneType;
      let sheetCount = 0;
      let fileName: string;
      if (type === "milestonesDate") {
        // One workbook for the selected period, one sheet per milestone.
        (["birthday", "oneYear", "twoYears", "threeYears"] as MilestoneType[]).forEach((k) => {
          sheetCount += addMilestoneSheets(k, MILESTONE_LABELS[k]);
        });
        fileName = exportFileName();
      } else if (type === "wIncrease") {
        sheetCount = addWIncreaseSheet();
        // A "/" cannot appear in a file name, so the file reads "W-Increase".
        fileName = `${yearLabel()} - W-Increase Employees`;
      } else {
        sheetCount = addMilestoneSheets(type);
        fileName = `${MILESTONE_LABELS[type]} - ${exportFileName()}`;
      }

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${fileName}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify(`Exported ${MILESTONE_LABELS[type]} to Excel (${sheetCount} sheet(s))`, "created");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="mb-10">
      <button
        onClick={() => setExpanded((s) => !s)}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <div>
          <h2 className="font-display text-2xl text-ink">Advanced Filtering & Custom Views</h2>
          <p className="mt-1 text-sm text-ink-muted">
            Filter by Milestones or New Hires within a date range.
          </p>
        </div>
        <span className={`text-ink-muted transition-transform ${expanded ? "rotate-90" : ""}`}>›</span>
      </button>

      {expanded && (
        <Card className="mt-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1 rounded-lg bg-background p-1 w-fit">
              {([
                { id: "milestones" as const, label: "Milestones" },
                { id: "newHires" as const, label: "New Hires" },
              ]).map((c) => (
                <button
                  key={c.id}
                  onClick={() => setCategory(c.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    category === c.id ? "bg-surface text-accent shadow-sm" : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {isMilestoneView && (
              <div className="flex gap-1 rounded-lg bg-background p-1 w-fit">
                {([
                  { id: "milestonesDate" as const, label: "Milestones Date" },
                  { id: "relieverEnd" as const, label: "Reliever Contract" },
                  { id: "third" as const, label: "3rd Month" },
                  { id: "sixth" as const, label: "6th Month" },
                ]).map((m) => (
                  <button
                    key={m.id}
                    onClick={() => {
                      setShowGrocery(false);
                      setMilestoneType(m.id);
                    }}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      !showGrocery && milestoneType === m.id
                        ? "bg-surface text-accent shadow-sm"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
                <button
                  onClick={() => setShowGrocery(true)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    showGrocery ? "bg-surface text-accent shadow-sm" : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Attendance
                </button>
                <button
                  onClick={() => {
                    setShowGrocery(false);
                    setMilestoneType("wIncrease");
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    !showGrocery && milestoneType === "wIncrease"
                      ? "bg-surface text-accent shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  W/Increase
                </button>
                <button
                  onClick={() => {
                    setShowGrocery(false);
                    setMilestoneType("pictures");
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    !showGrocery && milestoneType === "pictures"
                      ? "bg-surface text-accent shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Pictures
                </button>
              </div>
            )}
          </div>

          {groceryView ? (
            <GroceryPackage employees={employees} coeIndex={coeIndex} />
          ) : (
            <>
          {picturesByGroup && (
            <p className="mt-3 rounded-lg border border-accent/30 bg-accent-soft px-3 py-2 text-xs text-accent">
              Showing by Team / Department — Start and End date aren&apos;t needed. Clear the selection below to filter by
              dates again.
            </p>
          )}
          <div className={`mt-3 flex-wrap items-end gap-3 ${picturesByGroup ? "hidden" : "flex"}`}>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Start date
              <Input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setPreset("custom");
                  setStartDate(e.target.value);
                }}
              />
              <span className="text-[11px] text-ink-muted">
                {ddmmyyyy(startDate)} — {spelledOut(startDate)}
              </span>
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              End date
              <Input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setPreset("custom");
                  setEndDate(e.target.value);
                }}
              />
              <span className="text-[11px] text-ink-muted">
                {ddmmyyyy(endDate)} — {spelledOut(endDate)}
              </span>
            </label>
            {isMilestoneView && milestoneType !== "pictures" && (
              <Button
                onClick={handleExport}
                disabled={exporting}
                className="ml-auto"
                title={`Exports ${MILESTONE_LABELS[milestoneType]} only, one sheet per month in the range above`}
              >
                {exporting ? "Exporting…" : "Export to Excel"}
              </Button>
            )}
            {category === "newHires" && (
              <Button onClick={handleExportNewHires} disabled={exporting} className="ml-auto">
                {exporting ? "Exporting…" : "Export to Excel"}
              </Button>
            )}
          </div>

            <>
              {milestoneType === "sixth" && isMilestoneView && (
                <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background px-3 py-2">
                  <span className="text-xs text-ink-muted">
                    {perfTemplate
                      ? `Performance Evaluation template: ${perfTemplate.fileName}`
                      : "No Performance Evaluation template uploaded yet."}
                  </span>
                  <FileButton
                    accept=".docx"
                    onFile={uploadPerfTemplate}
                    title="Upload the blank Performance Evaluation (Word) — only the header details are filled in"
                  >
                    {perfTemplate ? "Replace template" : "Import template (Word)"}
                  </FileButton>
                </div>
              )}

              {milestoneType === "third" && isMilestoneView && (
                <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background px-3 py-2">
                  <span className="text-xs text-ink-muted">
                    {thirdTemplate
                      ? `3rd Month Evaluation template: ${thirdTemplate.fileName}`
                      : "No 3rd Month Evaluation template uploaded yet."}
                  </span>
                  <FileButton
                    accept=".docx"
                    onFile={uploadThirdTemplate}
                    title="Upload the blank 3rd Month Probationary Evaluation (Word) — only the NAME: line is filled in"
                  >
                    {thirdTemplate ? "Replace template" : "Import template (Word)"}
                  </FileButton>
                </div>
              )}

              {isMilestoneView && milestoneType === "milestonesDate" ? (
                <div className="mt-4 flex flex-col gap-6">
                  {(["birthday", "oneYear", "twoYears", "threeYears"] as MilestoneType[]).map((kind) => {
                    const list =
                      kind === "birthday"
                        ? birthdayRows()
                        : regularMilestoneRows(kind).sort((a, b) => (a.date < b.date ? -1 : 1));
                    return (
                      <section key={kind}>
                        <h3 className="text-sm font-semibold text-ink">
                          {MILESTONE_LABELS[kind]} – Total: {list.length} Employee{list.length === 1 ? "" : "s"}
                          {kind === "birthday" && list.some((r) => r.team === SIMONDS_PAMPANGA) && (
                            <span className="ml-2 text-xs font-normal text-sky-500">Blue = Team Simonds Pampanga</span>
                          )}
                        </h3>
                        {list.length === 0 ? (
                          <div className="mt-2 rounded-lg border border-dashed border-border p-4 text-center text-sm text-ink-muted">
                            None in this date range.
                          </div>
                        ) : (
                          <div className="mt-2 overflow-x-auto rounded-lg border border-border">
                            <table className="w-full min-w-[720px] text-left text-sm">
                              <thead>
                                <tr className="bg-background text-xs uppercase tracking-wide text-ink-muted">
                                  <th className="px-3 py-2">Employee Name</th>
                                  <th className="px-3 py-2">Position</th>
                                  <th className="px-3 py-2">Department</th>
                                  <th className="px-3 py-2">Team</th>
                                  <th className="px-3 py-2">Immediate Supervisor</th>
                                  <th className="px-3 py-2">
                                    {kind === "birthday" ? "Birthday Date" : "Milestone Date"}
                                  </th>
                                  <th className="px-3 py-2">Notes</th>
                                </tr>
                              </thead>
                              <tbody>
                                {list.map((r) => (
                                  <tr key={`${kind}-${r.id}`} className="border-t border-border">
                                    <td className="px-3 py-2 text-ink">
                                      <Link
                                        href={`/employees/${r.id}`}
                                        className={
                                          kind === "birthday" && r.team === SIMONDS_PAMPANGA
                                            ? "font-semibold text-sky-500 hover:text-accent"
                                            : "hover:text-accent"
                                        }
                                        title={kind === "birthday" && r.team === SIMONDS_PAMPANGA ? SIMONDS_PAMPANGA : undefined}
                                      >
                                        {r.name}
                                      </Link>
                                      <RelieverTag tag={r.relieverTag} absorbedDate={r.absorbedDate} />
                                    </td>
                                    <td className="px-3 py-2 text-ink-muted">{r.position || "—"}</td>
                                    <td className="px-3 py-2 text-ink-muted">{r.department || "—"}</td>
                                    <td className="px-3 py-2 text-ink-muted">{r.team || "—"}</td>
                                    <td className="px-3 py-2 text-ink-muted">{r.supervisor || "—"}</td>
                                    <td className="whitespace-nowrap px-3 py-2 text-ink-muted">
                                      {formatDate(r.displayDate || r.date, "MMMM d, yyyy")}
                                    </td>
                                    <td className="px-3 py-2">
                                      <Input
                                        placeholder="e.g. Done, Messaged"
                                        defaultValue={noteFor(r.id, kind)}
                                        onBlur={(e) => setNoteFor(r.id, kind, e.target.value)}
                                        className="min-w-[160px]"
                                      />
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              ) : isMilestoneView && milestoneType === "pictures" ? null : (
                <p className="mt-4 text-sm font-medium text-ink">Total Employees: {rows.length}</p>
              )}

              {isMilestoneView && milestoneType === "milestonesDate" ? null : isMilestoneView &&
                milestoneType === "pictures" ? (
                <PicturesView
                  employees={rows.map((r) => employees.find((e) => e.id === r.id)).filter((e): e is Employee => !!e)}
                  allCurrent={employees
                    .filter((e) => separationDate(e) === null)
                    .sort((a, b) => a.name.localeCompare(b.name))}
                  team={pictureTeam}
                  department={pictureDepartment}
                  onTeam={setPictureTeam}
                  onDepartment={setPictureDepartment}
                  periodLabel={periodLabel()}
                />
              ) : isMilestoneView && milestoneType === "wIncrease" ? (
                <WIncreaseTable rows={rows} />
              ) : rows.length === 0 ? (
                <div className="mt-2 rounded-lg border border-dashed border-border p-6 text-center text-sm text-ink-muted">
                  {isRelieverView
                    ? "No Temporary Relievers right now."
                    : "No matching records for this filter and date range."}
                </div>
              ) : (
                <div className="mt-2 overflow-x-auto rounded-lg border border-border">
                  <table className="w-full min-w-[820px] text-left text-sm [&_td]:py-3 [&_td]:align-middle [&_th]:py-3 [&_th]:align-middle [&_tbody_tr:hover]:bg-background/60">
                    <thead>
                      <tr className="bg-background text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        <th className="min-w-[170px] px-3 py-2.5">Employee Name</th>
                        <th className="min-w-[190px] px-3 py-2">Position</th>
                        <th className="min-w-[140px] px-3 py-2">Department</th>
                        {isMilestoneView && <th className="min-w-[190px] px-3 py-2">Team</th>}
                        <th className="min-w-[160px] px-3 py-2">Immediate Supervisor</th>
                        {isRelieverView ? (
                          <>
                            <th className="px-3 py-2">Hire/Onboarding Date</th>
                            <th className="px-3 py-2">3rd Month Milestone Date</th>
                            <th className="px-3 py-2">6th Month Milestone Date</th>
                            <th className="px-3 py-2">Contract End Date</th>
                          </>
                        ) : (
                          <>
                            <th className="px-3 py-2">Email</th>
                            {isMilestoneView && milestoneType === "milestonesDate" && (
                              <th className="px-3 py-2">Milestone</th>
                            )}
                            <th className="px-3 py-2">{dateColumnLabel}</th>
                            {category === "newHires" && <th className="px-3 py-2">Hobbies</th>}
                          </>
                        )}
                        {isMilestoneView && <th className="px-3 py-2">Notes</th>}
                        {isRelieverView && <th className="px-3 py-2">Absorbed</th>}
                        {milestoneType === "third" && isMilestoneView && (
                          <th className="px-3 py-2">Performance Evaluation</th>
                        )}
                        {milestoneType === "sixth" && isMilestoneView && (
                          <th className="px-3 py-2">6-Month Salary Review</th>
                        )}
                        {milestoneType === "sixth" && isMilestoneView && (
                          <th className="px-3 py-2">Performance Evaluation</th>
                        )}
                        {milestoneType === "sixth" && isMilestoneView && (
                          <th className="px-3 py-2">6th Month&apos;s Concern</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={`${r.id}-${r.milestoneKind ?? ""}`} className="border-t border-border">
                          <td className="px-3 py-2 text-ink">
                            <Link href={`/employees/${r.id}`} className="hover:text-accent">
                              {r.name}
                            </Link>
                            <RelieverTag tag={r.relieverTag} absorbedDate={r.absorbedDate} />
                          </td>
                          <td className="px-3 py-2 text-ink-muted">{r.position || "—"}</td>
                          <td className="px-3 py-2 text-ink-muted">{r.department || "—"}</td>
                          {isMilestoneView && <td className="px-3 py-2 text-ink-muted">{r.team || "—"}</td>}
                          <td className="px-3 py-2 text-ink-muted">{r.supervisor || "—"}</td>
                          {isRelieverView ? (
                            [
                              { key: "hired", value: r.hiredDate },
                              { key: "third", value: r.thirdDate },
                              { key: "sixth", value: r.sixthDate },
                              { key: "end", value: r.contractEndDate },
                            ].map((c) => (
                              <td key={c.key} className="whitespace-nowrap px-3 py-2 text-ink-muted">
                                {c.value ? formatDate(c.value, "MMMM d, yyyy") : "—"}
                              </td>
                            ))
                          ) : (
                            <>
                              <td className="px-3 py-2 text-ink-muted">{r.email || "—"}</td>
                              {isMilestoneView && milestoneType === "milestonesDate" && (
                                <td className="whitespace-nowrap px-3 py-2 font-medium text-ink">
                                  {r.milestoneKind ? MILESTONE_LABELS[r.milestoneKind] : "—"}
                                </td>
                              )}
                              <td className="whitespace-nowrap px-3 py-2 text-ink-muted">
                                {formatDate(r.displayDate || r.date, "MMMM d, yyyy")}
                              </td>
                              {category === "newHires" && (
                                <td className="px-3 py-2 text-ink-muted">{r.hobbies || "—"}</td>
                              )}
                            </>
                          )}
                          {isMilestoneView && (
                            <td className="px-3 py-2">
                              {milestoneType === "sixth" ? (
                                // The 6th-month note tracks the evaluation workflow, so it's a
                                // fixed set of statuses rather than free text.
                                <div className="flex w-[220px] flex-col gap-1.5">
                                  <StatusSelect
                                    value={noteFor(r.id, "sixth")}
                                    onChange={(v) => setNoteFor(r.id, "sixth", v)}
                                    options={sixthMonthNoteOptions(noteFor(r.id, "sixth"))}
                                    labels={sixthMonthNoteLabels(noteFor(r.id, "sixth"))}
                                    tone={milestoneNoteTone}
                                    className="w-full"
                                  />
                                  {noteFor(r.id, "sixth") === NOT_REGULARIZED && (
                                    // Grows with the text, so a long reason is never cut off.
                                    <Textarea
                                      key={`reason-${r.id}-${reasonFor(r.id, "sixth")}`}
                                      rows={1}
                                      placeholder="Reason not regularized"
                                      defaultValue={reasonFor(r.id, "sixth")}
                                      onBlur={(e) => setReasonFor(r.id, "sixth", e.target.value)}
                                      className="field-sizing-content min-h-9 w-full resize-none border-red-500/60 text-sm"
                                    />
                                  )}
                                </div>
                              ) : milestoneType === "third" ? (
                                // The same idea one milestone earlier, with the shorter list
                                // the 3rd-month check-in actually has.
                                <StatusSelect
                                  value={noteFor(r.id, "third")}
                                  onChange={(v) => setNoteFor(r.id, "third", v)}
                                  options={thirdMonthNoteOptions(noteFor(r.id, "third"))}
                                  labels={thirdMonthNoteLabels(noteFor(r.id, "third"))}
                                  tone={milestoneNoteTone}
                                  className="w-[200px]"
                                />
                              ) : (
                                <Input
                                  placeholder="e.g. Done, Messaged"
                                  defaultValue={noteFor(r.id, r.milestoneKind ?? milestoneType)}
                                  onBlur={(e) => setNoteFor(r.id, r.milestoneKind ?? milestoneType, e.target.value)}
                                  className="min-w-[160px]"
                                />
                              )}
                            </td>
                          )}
                          {isRelieverView && (
                            <td className="px-3 py-2">
                              {absorbing?.id === r.id ? (
                                <div className="flex items-center gap-1.5">
                                  <Input
                                    type="date"
                                    value={absorbing.date}
                                    onChange={(e) => setAbsorbing({ id: r.id, date: e.target.value })}
                                    className="w-40"
                                    aria-label="Absorption date"
                                  />
                                  <Button size="sm" disabled={!absorbing.date} onClick={() => confirmAbsorbed(r)}>
                                    Save
                                  </Button>
                                  <Button size="sm" variant="ghost" onClick={() => setAbsorbing(null)}>
                                    Cancel
                                  </Button>
                                </div>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => setAbsorbing({ id: r.id, date: format(new Date(), "yyyy-MM-dd") })}
                                  title="Pick the official absorption date — the onboarding date and milestones stay as they are"
                                >
                                  Mark Absorbed
                                </Button>
                              )}
                            </td>
                          )}
                          {milestoneType === "third" && isMilestoneView && (
                            <td className="px-3 py-2">
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={!thirdTemplate || thirdBusyId === r.id}
                                onClick={() => downloadThirdEval(r)}
                                title={
                                  thirdTemplate
                                    ? "Downloads the 3rd Month Evaluation with this employee's name filled in"
                                    : "Import the blank Word template above first"
                                }
                              >
                                {thirdBusyId === r.id ? "Building…" : "Download"}
                              </Button>
                            </td>
                          )}
                          {milestoneType === "sixth" && isMilestoneView && (
                            <td className="px-3 py-2">
                              <div className="flex flex-col gap-1.5">
                                {/* Unset by default: an employee nobody has reviewed yet must
                                    not read as "As Is Salary", which is a decision. */}
                                <select
                                  value={
                                    employees.find((e) => e.id === r.id)?.sixthMonthSalaryReview || ""
                                  }
                                  onChange={(e) => {
                                    const review = e.target.value as "" | "asIs" | "withIncrease";
                                    updateEmployee(r.id, {
                                      sixthMonthSalaryReview: review || undefined,
                                      // Clearing the contract percentage for anything but a raise
                                      // keeps it from silently computing one nobody meant — the
                                      // letters and the Compensation panel both read it.
                                      ...(review === "withIncrease"
                                        ? {}
                                        : { regularizationIncreasePercent: "" }),
                                    });
                                  }}
                                  className="h-9 min-w-[130px] rounded-lg border border-border bg-background px-2 text-sm text-ink"
                                >
                                  <option value="">{NOT_SET_LABEL}</option>
                                  <option value="asIs">As Is Salary</option>
                                  <option value="withIncrease">With Increase</option>
                                </select>
                                {employees.find((e) => e.id === r.id)?.sixthMonthSalaryReview ===
                                  "withIncrease" && (
                                  <span className="relative">
                                    <Input
                                      type="text"
                                      inputMode="decimal"
                                      placeholder="e.g. 17"
                                      className="w-24 pr-6 text-sm"
                                      defaultValue={
                                        employees.find((e) => e.id === r.id)
                                          ?.regularizationIncreasePercent || ""
                                      }
                                      onBlur={(e) =>
                                        updateEmployee(r.id, {
                                          regularizationIncreasePercent: e.target.value,
                                        })
                                      }
                                    />
                                    <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-ink-muted">
                                      %
                                    </span>
                                  </span>
                                )}
                              </div>
                            </td>
                          )}
                          {milestoneType === "sixth" && isMilestoneView && (
                            <td className="px-3 py-2">
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={!perfTemplate || perfBusyId === r.id}
                                onClick={() => downloadPerfEval(r)}
                              >
                                {perfBusyId === r.id ? "Building…" : "Download"}
                              </Button>
                            </td>
                          )}
                          {milestoneType === "sixth" && isMilestoneView && (
                            <td className="px-3 py-2">
                              <ConcernCell
                                key={`concern-${r.id}-${concernFor(r.id)}`}
                                value={concernFor(r.id)}
                                onSave={(v) => setConcernFor(r.id, v)}
                              />
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {isRelieverView && absorbedRows().length > 0 && (
                <div className="mt-6">
                  <h3 className="text-sm font-semibold text-ink">
                    Absorbed Relievers ({absorbedRows().length})
                  </h3>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    No longer on the active list above. Their onboarding date and milestones are
                    unchanged; the absorption date is kept separately.
                  </p>
                  <div className="mt-2 overflow-x-auto rounded-lg border border-border">
                    <table className="w-full min-w-[820px] text-left text-sm">
                      <thead>
                        <tr className="bg-background text-xs uppercase tracking-wide text-ink-muted">
                          <th className="px-3 py-2">Employee Name</th>
                          <th className="px-3 py-2">Position</th>
                          <th className="px-3 py-2">Department</th>
                          <th className="px-3 py-2">Team</th>
                          <th className="px-3 py-2">Immediate Supervisor</th>
                          <th className="px-3 py-2">Hire/Onboarding Date</th>
                          <th className="px-3 py-2">3rd Month Milestone Date</th>
                          <th className="px-3 py-2">6th Month Milestone Date</th>
                          <th className="px-3 py-2">Absorption Date</th>
                        </tr>
                      </thead>
                      <tbody>
                        {absorbedRows().map((r) => (
                          <tr key={r.id} className="border-t border-border">
                            <td className="px-3 py-2 text-ink">
                              <Link href={`/employees/${r.id}`} className="hover:text-accent">
                                {r.name}
                              </Link>
                              <RelieverTag tag="Absorbed" />
                            </td>
                            <td className="px-3 py-2 text-ink-muted">{r.position || "—"}</td>
                            <td className="px-3 py-2 text-ink-muted">{r.department || "—"}</td>
                            <td className="px-3 py-2 text-ink-muted">{r.team || "—"}</td>
                            <td className="px-3 py-2 text-ink-muted">{r.supervisor || "—"}</td>
                            {[r.hiredDate, r.thirdDate, r.sixthDate, r.absorbedDate].map((d, i) => (
                              <td
                                key={i}
                                className={`whitespace-nowrap px-3 py-2 ${i === 3 ? "font-medium text-ink" : "text-ink-muted"}`}
                              >
                                {d ? formatDate(d, "MMMM d, yyyy") : "—"}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
            </>
          )}
        </Card>
      )}
    </div>
  );
}

/* ------------------------- Centralized COE Tracker ------------------------- */

function CentralizedCOETracker({ employees }: { employees: Employee[] }) {
  const { items: requests, hydrated, remove, update: updateRequest } = useSupabaseStore<COERequest>(
    "hr_coe_requests",
    []
  );
  const { update: updateEmployee } = useSupabaseStore<Employee>("hr_employees", []);
  const { items: er2Rows } = useSupabaseStore<ER2ReportRow>("hr_report_er2", []);
  const [expanded, setExpanded] = useState(false);
  const today = new Date();
  const [preset, setPreset] = useState<TimeframePreset>("month");
  const [startDate, setStartDate] = useState(startOfMonthISO(today));
  const [endDate, setEndDate] = useState(endOfMonthISO(today));
  const [exporting, setExporting] = useState(false);
  const { notify } = useNotifications();

  const [editingCoeId, setEditingCoeId] = useState<string | null>(null);
  const [coeDraft, setCoeDraft] = useState({
    employeeName: "",
    position: "",
    department: "",
    email: "",
    purpose: "",
  });

  /** The COE's own email if set, else whatever the employee record has on file. */
  function coeEmail(r: COERequest): string {
    if (r.email) return r.email;
    const emp = employees.find(
      (e) => e.name.trim().toLowerCase() === r.employeeName.trim().toLowerCase()
    );
    return emp?.realcognitaEmail || "";
  }

  /** "Resigned", or "Termination of Probationary – reason" for someone terminated in probation. */
  function separationLabel(r: COERequest): string {
    const emp = employees.find((e) => e.name.trim().toLowerCase() === r.employeeName.trim().toLowerCase());
    return emp?.probationTermination ? separationReason(emp, resignedCoeIndex(requests)) : "Resigned";
  }

  function startCoeEdit(r: COERequest) {
    setEditingCoeId(r.id);
    setCoeDraft({
      employeeName: r.employeeName,
      position: r.position,
      department: r.department,
      email: coeEmail(r),
      purpose: r.purpose || "",
    });
  }

  function saveCoeEdit(id: string) {
    if (!coeDraft.employeeName.trim()) return;
    updateRequest(id, {
      employeeName: coeDraft.employeeName.trim(),
      position: coeDraft.position,
      department: coeDraft.department,
      email: coeDraft.email,
      purpose: coeDraft.purpose,
    });
    setEditingCoeId(null);
    notify(`COE record updated for "${coeDraft.employeeName.trim()}"`, "updated");
  }

  function applyPreset(p: TimeframePreset) {
    setPreset(p);
    if (p === "week") {
      setStartDate(startOfWeekISO(today));
      setEndDate(endOfWeekISO(today));
    } else if (p === "month") {
      setStartDate(startOfMonthISO(today));
      setEndDate(endOfMonthISO(today));
    } else if (p === "year") {
      setStartDate(startOfYearISO(today));
      setEndDate(endOfYearISO(today));
    }
  }

  if (!hydrated) return null;

  const filtered = [...requests]
    .filter((r) => inRange(r.dateRequested, startDate, endDate))
    .sort((a, b) => (a.dateRequested < b.dateRequested ? 1 : -1));

  // Termination of Probationary: the notice date or the termination date falls in the range.
  const terminated = employees
    .filter(
      (e) =>
        e.probationTermination &&
        (inRange(e.probationTermination.noticeDate, startDate, endDate) ||
          inRange(e.probationTermination.effectiveDate, startDate, endDate))
    )
    .sort((a, b) => (a.probationTermination!.noticeDate < b.probationTermination!.noticeDate ? 1 : -1));

  function exportFileName(): string {
    const monday = new Date(startDate);
    const friday = new Date(endDate);
    let coverage: string;
    if (preset === "week") {
      const sameMonth = monday.getMonth() === friday.getMonth();
      coverage = sameMonth
        ? `${format(monday, "MMMM d")}-${format(friday, "d, yyyy")}`
        : `${format(monday, "MMMM d")}-${format(friday, "MMMM d, yyyy")}`;
    } else if (preset === "year") {
      coverage = `${monday.getFullYear()}`;
    } else {
      coverage = format(monday, "MMMM yyyy");
    }
    return `Report to Adam - ${coverage}`;
  }

  function coverageLabel(): string {
    const monday = new Date(startDate);
    const friday = new Date(endDate);
    if (preset === "week") {
      const sameMonth = monday.getMonth() === friday.getMonth();
      return sameMonth
        ? `${format(monday, "MMMM d")}–${format(friday, "d, yyyy")}`
        : `${format(monday, "MMMM d")}–${format(friday, "MMMM d, yyyy")}`;
    }
    if (preset === "year") return `${monday.getFullYear()}`;
    return format(monday, "MMMM yyyy");
  }

  async function handleExport() {
    setExporting(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();

      const withPurpose = filtered.filter((r) => r.category !== "endOfEmployment");
      const resigned = filtered.filter((r) => r.category === "endOfEmployment");

      const ws = wb.addWorksheet("COE Summary");
      ws.columns = [
        { width: 26 },
        { width: 24 },
        { width: 20 },
        { width: 28 },
        { width: 16 },
        { width: 24 },
        { width: 16 },
      ];
      const coverageRow = ws.addRow([`Coverage: ${coverageLabel()}`]);
      coverageRow.getCell(1).font = { bold: true, size: 12 };
      ws.addRow([`Total COE with Purpose: ${withPurpose.length}`]);
      ws.addRow([`Total COE for Resigned: ${resigned.length}`]);
      ws.addRow([`Total Termination of Probationary: ${terminated.length}`]);
      ws.addRow([]);

      function appendTable(title: string, rows: COERequest[]) {
        const titleRow = ws.addRow([title]);
        titleRow.getCell(1).font = { bold: true, color: { argb: "FF0A2E2A" } };
        titleRow.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE4F0EE" } };
        const headerRow = ws.addRow(["Employee Name", "Position", "Department", "Email Address", "Date Requested", "Purpose", "Date Issued"]);
        headerRow.eachCell((cell) => {
          cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0E5E56" } };
        });
        rows.forEach((r) => {
          ws.addRow([
            r.employeeName,
            r.position,
            r.department,
            coeEmail(r),
            formatDate(r.dateRequested, "MMMM d, yyyy"),
            r.category === "endOfEmployment" ? separationLabel(r) : r.purpose || "—",
            r.dateGiven ? formatDate(r.dateGiven, "MMMM d, yyyy") : "—",
          ]);
        });
        ws.addRow([]);
      }

      appendTable("COE with Purpose", withPurpose);
      appendTable("COE for Resigned", resigned);

      {
        const titleRow = ws.addRow(["Termination of Probationary"]);
        titleRow.getCell(1).font = { bold: true, color: { argb: "FF0A2E2A" } };
        titleRow.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE4F0EE" } };
        const headerRow = ws.addRow(["Employee Name", "Position", "Department", "Email Address", "Hired/Onboarding Date", "Notice Date", "Termination Date"]);
        headerRow.eachCell((cell) => {
          cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0E5E56" } };
        });
        terminated.forEach((e) =>
          ws.addRow([
            e.name,
            e.position || "",
            e.department || "",
            e.realcognitaEmail || "",
            e.dateHired ? formatDate(e.dateHired, "MMMM d, yyyy") : "—",
            formatDate(e.probationTermination!.noticeDate, "MMMM d, yyyy"),
            formatDate(e.probationTermination!.effectiveDate, "MMMM d, yyyy"),
          ])
        );
        ws.addRow([]);
      }

      function appendReportTablesToWorkbook(wbInner: InstanceType<typeof ExcelJS.Workbook>) {
        if (er2Rows.length > 0) {
          const s = wbInner.addWorksheet("ER2 Form for PhilHealth");
          s.columns = [{ width: 26 }, { width: 24 }, { width: 20 }, { width: 18 }];
          const t = s.addRow(["ER2 Form for PhilHealth Report"]);
          t.getCell(1).font = { bold: true, size: 12 };
          const h = s.addRow(["Employee Name", "Position", "Department", "Date Created"]);
          h.eachCell((c) => {
            c.font = { bold: true, color: { argb: "FFFFFFFF" } };
            c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0E5E56" } };
          });
          er2Rows.forEach((r) =>
            s.addRow([r.employeeName, r.position, r.department, formatDate(r.dateCreated, "MMMM d, yyyy")])
          );
        }
        // Events Attended and custom tables were removed from Reports, so they no longer export.
      }

      appendReportTablesToWorkbook(wb);

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${exportFileName()}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify("Exported COE tracker to Excel", "created");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="mb-10">
      <button
        onClick={() => setExpanded((s) => !s)}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <div>
          <h2 className="font-display text-2xl text-ink">Centralized COE Tracker</h2>
          <p className="mt-1 text-sm text-ink-muted">
            All generated Certificates of Employment, synced automatically from each employee&apos;s profile.
          </p>
        </div>
        <span className={`text-ink-muted transition-transform ${expanded ? "rotate-90" : ""}`}>›</span>
      </button>

      {expanded && (
        <Card className="mt-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Start date
              <Input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setPreset("custom");
                  setStartDate(e.target.value);
                }}
              />
              <span className="text-[11px] text-ink-muted">
                {ddmmyyyy(startDate)} — {spelledOut(startDate)}
              </span>
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              End date
              <Input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setPreset("custom");
                  setEndDate(e.target.value);
                }}
              />
              <span className="text-[11px] text-ink-muted">
                {ddmmyyyy(endDate)} — {spelledOut(endDate)}
              </span>
            </label>
            <Button variant="ghost" onClick={() => applyPreset("week")}>
              This Week
            </Button>
            <Button variant="ghost" onClick={() => applyPreset("month")}>
              This Month
            </Button>
            <Button variant="ghost" onClick={() => applyPreset("year")}>
              This Year
            </Button>
            <Button onClick={handleExport} disabled={exporting} className="ml-auto">
              {exporting ? "Exporting…" : "Export to Excel"}
            </Button>
          </div>

          <p className="mt-4 text-sm font-medium text-ink">Total COE Records: {filtered.length}</p>

          {(["withPurpose", "endOfEmployment"] as const).map((cat) => {
            const rowsForCat = filtered.filter((r) =>
              cat === "endOfEmployment" ? r.category === "endOfEmployment" : r.category !== "endOfEmployment"
            );
            return (
              <div key={cat} className="mt-4">
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  {cat === "endOfEmployment" ? "COE for Resigned" : "COE with Purpose"}
                </p>
                <p className="mb-2 text-sm font-medium text-ink">Total Employees: {rowsForCat.length}</p>
                {rowsForCat.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-ink-muted">
                    No records in this date range.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full min-w-[1000px] text-left text-sm">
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
                        {rowsForCat.map((r) => {
                          const emp = employees.find(
                            (e) => e.name.trim().toLowerCase() === r.employeeName.trim().toLowerCase()
                          );
                          const isEditing = editingCoeId === r.id;
                          return (
                            <tr key={r.id} className="border-t border-border">
                              <td className="px-3 py-2 text-ink">
                                {isEditing ? (
                                  <EmployeeNameInput
                                    value={coeDraft.employeeName}
                                    onChange={(employeeName) => setCoeDraft((d) => ({ ...d, employeeName }))}
                                    onSelect={(entry) =>
                                      setCoeDraft((d) => ({
                                        ...d,
                                        employeeName: entry.name,
                                        position: entry.position,
                                        department: entry.department,
                                        // Pull the newly picked employee's email in too.
                                        email:
                                          employees.find((e) => e.id === entry.id)?.realcognitaEmail || d.email,
                                      }))
                                    }
                                    className="min-w-[180px]"
                                  />
                                ) : emp ? (
                                  <Link href={`/employees/${emp.id}`} className="hover:text-accent">
                                    {r.employeeName}
                                  </Link>
                                ) : (
                                  r.employeeName
                                )}
                              </td>
                              <td className="px-3 py-2 text-ink-muted">
                                {isEditing ? (
                                  <Input
                                    value={coeDraft.position}
                                    onChange={(e) => setCoeDraft((d) => ({ ...d, position: e.target.value }))}
                                    className="min-w-[150px]"
                                  />
                                ) : (
                                  r.position || "—"
                                )}
                              </td>
                              <td className="px-3 py-2 text-ink-muted">
                                {isEditing ? (
                                  <Input
                                    value={coeDraft.department}
                                    onChange={(e) => setCoeDraft((d) => ({ ...d, department: e.target.value }))}
                                    className="min-w-[150px]"
                                  />
                                ) : (
                                  r.department || "—"
                                )}
                              </td>
                              <td className="px-3 py-2 text-ink-muted">
                                {isEditing ? (
                                  <Input
                                    value={coeDraft.email}
                                    onChange={(e) => setCoeDraft((d) => ({ ...d, email: e.target.value }))}
                                    className="min-w-[180px]"
                                  />
                                ) : (
                                  coeEmail(r) || "—"
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <div className="flex flex-col gap-0.5">
                                  <Input
                                    type="date"
                                    value={r.dateRequested.slice(0, 10)}
                                    onChange={(e) =>
                                      updateRequest(r.id, { dateRequested: new Date(e.target.value).toISOString() })
                                    }
                                    className="min-w-[150px]"
                                  />
                                  <span className="text-[11px] text-ink-muted">
                                    {formatDate(r.dateRequested, "MMMM d, yyyy")}
                                  </span>
                                </div>
                              </td>
                              <td className="px-3 py-2 text-ink-muted">
                                {r.category === "endOfEmployment" ? (
                                  separationLabel(r)
                                ) : isEditing ? (
                                  <Input
                                    value={coeDraft.purpose}
                                    onChange={(e) => setCoeDraft((d) => ({ ...d, purpose: e.target.value }))}
                                    className="min-w-[150px]"
                                  />
                                ) : (
                                  r.purpose || "—"
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <div className="flex flex-col gap-0.5">
                                  <Input
                                    type="date"
                                    value={r.dateGiven ? r.dateGiven.slice(0, 10) : ""}
                                    onChange={(e) =>
                                      updateRequest(r.id, {
                                        dateGiven: e.target.value ? new Date(e.target.value).toISOString() : undefined,
                                      })
                                    }
                                    className="min-w-[150px]"
                                  />
                                  {r.dateGiven && (
                                    <span className="text-[11px] text-ink-muted">
                                      {formatDate(r.dateGiven, "MMMM d, yyyy")}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 py-2">
                                {isEditing ? (
                                  <div className="flex gap-3">
                                    <button
                                      onClick={() => saveCoeEdit(r.id)}
                                      className="text-xs text-accent hover:underline"
                                    >
                                      Save
                                    </button>
                                    <button
                                      onClick={() => setEditingCoeId(null)}
                                      className="text-xs text-ink-muted hover:text-ink"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex gap-3">
                                    <button
                                      onClick={() => startCoeEdit(r)}
                                      className="text-xs text-accent hover:underline"
                                    >
                                      Edit
                                    </button>
                                    <button
                                      onClick={() => {
                                        remove(r.id);
                                        notify(`COE record deleted for "${r.employeeName}"`, "deleted");
                                        if (r.category === "endOfEmployment") {
                                          const stillHasResignedCOE = requests.some(
                                            (other) =>
                                              other.id !== r.id &&
                                              other.category === "endOfEmployment" &&
                                              other.employeeName.trim().toLowerCase() ===
                                                r.employeeName.trim().toLowerCase()
                                          );
                                          if (!stillHasResignedCOE && emp) {
                                            updateEmployee(emp.id, { lastDay: undefined, resignedStatus: "active" });
                                            notify(`${r.employeeName} — milestone tracking restored`, "updated");
                                          }
                                        }
                                      }}
                                      className="text-xs text-ink-muted hover:text-warn"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}

          <div className="mt-4">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">
              Termination of Probationary
            </p>
            <p className="mb-2 text-sm font-medium text-ink">Total Employees: {terminated.length}</p>
            {terminated.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-ink-muted">
                No records in this date range.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full min-w-[900px] text-left text-sm">
                  <thead>
                    <tr className="bg-background text-xs uppercase tracking-wide text-ink-muted">
                      <th className="px-3 py-2">Employee Name</th>
                      <th className="px-3 py-2">Position</th>
                      <th className="px-3 py-2">Department</th>
                      <th className="px-3 py-2">Email Address</th>
                      <th className="px-3 py-2">Hired/Onboarding Date</th>
                      <th className="px-3 py-2">Notice Date</th>
                      <th className="px-3 py-2">Termination Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {terminated.map((e) => (
                      <tr key={e.id} className="border-t border-border">
                        <td className="px-3 py-2 text-ink">
                          <Link href={`/employees/${e.id}`} className="hover:text-accent">
                            {e.name}
                          </Link>
                        </td>
                        <td className="px-3 py-2 text-ink-muted">{e.position || "—"}</td>
                        <td className="px-3 py-2 text-ink-muted">{e.department || "—"}</td>
                        <td className="px-3 py-2 text-ink-muted">{e.realcognitaEmail || "—"}</td>
                        <td className="px-3 py-2 text-ink-muted">
                          {e.dateHired ? formatDate(e.dateHired, "MMMM d, yyyy") : "—"}
                        </td>
                        <td className="px-3 py-2 text-ink-muted">
                          {formatDate(e.probationTermination!.noticeDate, "MMMM d, yyyy")}
                        </td>
                        <td className="px-3 py-2 text-ink-muted">
                          {formatDate(e.probationTermination!.effectiveDate, "MMMM d, yyyy")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
