"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { v4 as uuid } from "uuid";
import { useSupabaseStore } from "@/lib/useSupabaseStore";
import { buildRelieverContractPdf, relieverContractFileName } from "@/lib/relieverContractPdf";
import { buildEmployeeNamePdf, employeeNameFileName } from "@/lib/employeeNamePdf";
import { formatPhilHealthInput } from "@/lib/er2Fields";
import {
  TEAM_CLIENTS_KEY,
  type TeamClient,
  teamClientMap,
  teamOf,
} from "@/lib/groceryPackage";
import { TeamPicker } from "../GroceryPackage";
import { ProfilePhoto } from "@/components/ProfilePhoto";
import { LateralTransferSection } from "./LateralTransferSection";
import { UPPER_HEADS_KEY, type TeamUpperHeads, upperHeadsMap, upperHeadsOf } from "@/lib/orgHeads";
import {
  classifyEmployee,
  hasLeft,
  PROBATION_TERMINATION_REASON,
  probationTerminationReason,
  sixthMonthNotRegularizedReason,
  terminationReasonOf,
  resignedCoeIndex,
  separationDate as separationDateOf,
} from "@/lib/employeeStatus";
import { dayISO } from "@/lib/dateRanges";
import { useNotifications } from "@/lib/notificationContext";
import { addDaysISO, addMonthsISO, daysSince, formatDate, isOverdue, nextMondayISO, todayISO } from "@/lib/dates";
import {
  exportContractOfEmploymentDocx,
  exportEmployeeInfoSlipDocx,
  exportEndorsementLetterDocx,
  exportRelieverContractDocx,
  exportRequirementsListDocx,
  exportCOEWithPurposeDocx,
  exportCOEResignedDocx,
  exportProbationTerminationDocx,
  exportRegularizationWithIncreaseDocx,
  exportRegularizationNoIncreaseDocx,
  listEmployeeCOEFiles,
  downloadEmployeeCOEFile,
  deleteEmployeeCOEFile,
} from "@/lib/docExport";
import { BoxTitle, Button, Card, Checkbox, FieldGroup, FileButton, Input, Pill, SectionHeading, StatusSelect, Textarea } from "@/components/ui";
import {
  EMPLOYMENT_MILESTONE_MONTHS,
  EMPLOYMENT_MILESTONE_LABELS,
  EMPLOYMENT_MILESTONE_REMINDER_OFFSETS,
  emptyMedicalExamChecklist,
  emptyPreEmploymentChecklist,
  defaultOnboardingChecklist,
  MEDICAL_EXAM_CHECKLIST_LABELS,
  PRE_EMPLOYMENT_CHECKLIST_LABELS,
  REQUIREMENT_LABELS,
  REQUIREMENT_STATUS_LABELS,
  RESIGNED_STATUS_LABELS,
  getLackingRequirements,
  getMissingCriticalItems,
  type Employee,
  type EmploymentMilestoneKey,
  type MedicalExamChecklistKey,
  type OnboardingChecklistCategory,
  type PreEmploymentChecklistKey,
  type RequirementKey,
  type RequirementStatus,
  type ResignedStatus,
  type Task,
  type COERequest,
  type COECategory,
  FIXED_MONTHLY_ALLOWANCES,
  formatAmount,
  regularizationIncrease,
  REGULARIZATION_RAISE_REASON,
  withNotesTaskListAdditions,
  DEFAULT_WORK_LOCATION,
  type SalaryChange,
  type MilestoneNote,
  regularizationFigures,
  FIXED_ALLOWANCE_LINES,
} from "@/types";

const LAST_PAY_DAYS_AFTER_LAST_DAY = 35;

/** The one reason string that identifies the 6th-month raise in an employee's history. */
const REGULARIZATION_REASON = REGULARIZATION_RAISE_REASON;

function requirementTone(
  s: RequirementStatus
): "neutral" | "success" | "warn" | "accent" {
  if (s === "complete") return "success";
  if (s === "lacking") return "warn";
  if (s === "withdrawApplication") return "accent";
  return "neutral";
}

/** Active / Resigned / Upcoming New Hire, from the same rules the Employees counts use. */
function EmploymentStatusBadge({ employee, coeRequests }: { employee: Employee; coeRequests: COERequest[] }) {
  const coeIndex = resignedCoeIndex(coeRequests);
  const status = classifyEmployee(employee, coeIndex);
  const lastDay = separationDateOf(employee, coeIndex);
  const { label, detail, colors, dot } =
    status === "resigned"
      ? {
          label: "Resigned",
          detail: lastDay ? `Last day ${formatDate(lastDay, "MMMM d, yyyy")}` : "",
          colors: "border-warn/30 bg-warn-soft text-warn",
          dot: "bg-warn",
        }
      : status === "newHire"
        ? {
            label: "Upcoming New Hire",
            detail: employee.dateHired ? `Starts ${formatDate(employee.dateHired, "MMMM d, yyyy")}` : "",
            colors: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
            dot: "bg-amber-500",
          }
        : {
            label: "Active",
            // A Last Day still ahead keeps them active until it arrives.
            detail: employee.lastDay ? `Last day ${formatDate(employee.lastDay, "MMMM d, yyyy")}` : "",
            colors: "border-success/30 bg-success-soft text-success",
            dot: "bg-success",
          };
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${colors}`}
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      {label}
      {detail && <span className="font-normal opacity-80">· {detail}</span>}
    </span>
  );
}

/** Onboarding Next Steps tiles: the label wraps inside the box instead of spilling out. */
const NEXT_STEP_BUTTON =
  "w-full min-w-0 h-auto! min-h-12 whitespace-normal! rounded-xl! border-border bg-background px-4! py-3 text-center leading-snug text-ink shadow-sm hover:border-accent/60 hover:bg-accent-soft hover:text-accent";

export default function EmployeeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { items: employees, hydrated, update, remove } = useSupabaseStore<Employee>(
    "hr_employees",
    []
  );
  const { items: tasks, add: addTask } = useSupabaseStore<Task>("hr_tasks", []);
  const { items: coeRequests, add: addCoeRequest, update: updateCoeRequest, remove: removeCoeRequest } =
    useSupabaseStore<COERequest>("hr_coe_requests", []);
  // 6th Month notes from Milestones: the Not Regularized reason feeds the termination reason.
  const { items: milestoneNotes } = useSupabaseStore<MilestoneNote>("hr_milestone_notes", []);
  // Upper Head Management per team (Org Chart), shown read-only on the profile.
  const { items: savedUpperHeads } = useSupabaseStore<TeamUpperHeads>(UPPER_HEADS_KEY, []);
  const employee = employees.find((e) => e.id === id);
  // The client comes from the team (Grocery Package → Set Team → Client), so everyone on a
  // team shows the same one; only someone whose department has no team keeps their own.
  const { items: teamClients } = useSupabaseStore<TeamClient>(TEAM_CLIENTS_KEY, []);
  const employeeTeam = employee ? teamOf(employee) : null;
  const teamClient = employeeTeam ? teamClientMap(teamClients).get(employeeTeam.team) || "" : "";
  const [birthdayInput, setBirthdayInput] = useState(
    employee?.birthday ? employee.birthday.slice(0, 10) : ""
  );
  const [hireDateInput, setHireDateInput] = useState(
    employee?.dateHired ? employee.dateHired.slice(0, 10) : ""
  );
  const [lastDayInput, setLastDayInput] = useState(
    employee?.lastDay ? employee.lastDay.slice(0, 10) : ""
  );
  const [lastPayDateInput, setLastPayDateInput] = useState(
    employee?.lastPayDate ? employee.lastPayDate.slice(0, 10) : ""
  );
  const [sentDateInput, setSentDateInput] = useState(
    employee?.dateRequirementsSent
      ? employee.dateRequirementsSent.slice(0, 10)
      : employee?.dateAdded
      ? employee.dateAdded.slice(0, 10)
      : ""
  );
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);

  // The record's task list is brought onto the current standard checklist once (custom
  // items and a finished list's ticks kept), plus "13. Once an Employee Resigns".
  const taskListBefore = employee?.onboardingChecklist;
  useEffect(() => {
    if (!employee || !taskListBefore?.length) return;
    const merged = withNotesTaskListAdditions(taskListBefore);
    if (merged !== taskListBefore && JSON.stringify(merged) !== JSON.stringify(taskListBefore)) {
      update(employee.id, { onboardingChecklist: merged });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the record or its list changes
  }, [employee?.id, taskListBefore]);
  // Rehire details being entered, before they are applied to the record.
  const [rehireDraft, setRehireDraft] = useState<{
    rehireDate: string;
    newPosition: string;
    newDateHired: string;
  } | null>(null);
  const [checklistEditing, setChecklistEditing] = useState(false);
  const [newItemLabels, setNewItemLabels] = useState<Record<string, string>>({});
  const [coeFiles, setCoeFiles] = useState<{ name: string; updated_at?: string | null }[]>([]);
  const [purposeForm, setPurposeForm] = useState({
    purpose: "",
    dateRequested: todayISO().slice(0, 10),
    dateIssued: "",
  });
  const [resignedForm, setResignedForm] = useState({
    dateRequested: todayISO().slice(0, 10),
    separationDate: "",
    dateIssued: dayISO(new Date()),
  });
  /** Date Issued on the Regularization letters (Employment Milestones). */
  const [regularizationIssued, setRegularizationIssued] = useState(() => dayISO(new Date()));
  const [terminationForm, setTerminationForm] = useState({ noticeDate: "", effectiveDate: "" });
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [dragOverItemId, setDragOverItemId] = useState<string | null>(null);
  const [newCategoryTitle, setNewCategoryTitle] = useState("");
  /**
   * The blank Reliever Contract, uploaded once as PDF and reused for everyone.
   *
   * It runs half a megabyte, and this page mounts it once per employee ever opened —
   * almost none of whom are relievers. `autoLoad` is tied to that: the fetch happens the
   * moment this employee turns out to be one, not on every visit to every employee.
   */
  const { items: relieverTemplates, setItems: setRelieverTemplates } = useSupabaseStore<{
    id: string;
    dataUrl: string;
    fileName: string;
    uploadedAt: string;
  }>("hr_reliever_template", [], { autoLoad: !!employee?.isReliever });
  const relieverTemplate = relieverTemplates[0];
  const [buildingContract, setBuildingContract] = useState(false);
  const { notify } = useNotifications();
  const router = useRouter();

  // The useState initial values above run once, before the record has loaded, so the
  // date inputs are re-seeded when a different employee's record arrives. Adjusting
  // state during render (rather than in an effect) means the inputs are already correct
  // on the first paint instead of flashing empty and being corrected afterwards.
  const [seededFor, setSeededFor] = useState<string | null>(null);
  if (hydrated && employee && seededFor !== employee.id) {
    setSeededFor(employee.id);
    setBirthdayInput(employee.birthday ? employee.birthday.slice(0, 10) : "");
    setHireDateInput(employee.dateHired ? employee.dateHired.slice(0, 10) : "");
    setLastDayInput(employee.lastDay ? employee.lastDay.slice(0, 10) : "");
    setLastPayDateInput(employee.lastPayDate ? employee.lastPayDate.slice(0, 10) : "");
    setSentDateInput(
      employee.dateRequirementsSent
        ? employee.dateRequirementsSent.slice(0, 10)
        : employee.dateAdded
          ? employee.dateAdded.slice(0, 10)
          : ""
    );
  }

  // Auto-manage "Regular employee": auto-check once the 6th month milestone is
  // reached (unless resigned), and auto-uncheck as soon as the employee resigns.
  useEffect(() => {
    if (!hydrated || !employee) return;
    if (employee.resignedStatus === "resigned") {
      if (employee.isRegular) update(employee.id, { isRegular: false });
      return;
    }
    if (!employee.dateHired || employee.isRegular) return;
    const sixthMonthISO = addMonthsISO(employee.dateHired, EMPLOYMENT_MILESTONE_MONTHS.sixthMonth);
    if (new Date(sixthMonthISO).getTime() <= Date.now()) {
      update(employee.id, { isRegular: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, employee?.id, employee?.dateHired, employee?.resignedStatus, employee?.isRegular]);

  const refreshCoeFiles = async () => {
    if (!employee) return;
    const files = await listEmployeeCOEFiles(employee.id);
    setCoeFiles(files);
  };

  useEffect(() => {
    if (!hydrated || !employee) return;
    // Fetching this employee's stored COE files — synchronising with an external system,
    // which is what an effect is for. The lint rule can't tell that apart from deriving
    // state from props, so it's suppressed here rather than the code contorted.
    // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/set-state-in-effect
    refreshCoeFiles();
  }, [hydrated, employee?.id]);

  async function generateCOEWithPurpose() {
    if (!employee || !purposeForm.purpose.trim()) return;
    addCoeRequest({
      id: uuid(),
      category: "withPurpose",
      employeeName: employee!.name,
      position: employee!.position || "",
      department: employee!.department || "",
      email: employee!.realcognitaEmail || "",
      purpose: purposeForm.purpose.trim(),
      dateRequested: new Date(purposeForm.dateRequested).toISOString(),
      dateGiven: purposeForm.dateIssued ? new Date(purposeForm.dateIssued).toISOString() : undefined,
    });
    await exportCOEWithPurposeDocx(employee!.name, purposeForm.purpose.trim(), employee!, purposeForm.dateIssued || dayISO(new Date()));
    notify(`COE with Purpose generated for "${employee!.name}"`, "created");
    setPurposeForm({ purpose: "", dateRequested: todayISO().slice(0, 10), dateIssued: "" });
    refreshCoeFiles();
  }

  async function generateCOEResigned() {
    if (!employee) return;
    const sepISO = resignedForm.separationDate
      ? new Date(resignedForm.separationDate).toISOString()
      : employee!.lastDay;
    if (sepISO && sepISO !== employee!.lastDay) {
      update(employee!.id, { lastDay: sepISO, resignedStatus: "resigned" });
    }
    addCoeRequest({
      id: uuid(),
      category: "endOfEmployment",
      employeeName: employee!.name,
      position: employee!.position || "",
      department: employee!.department || "",
      email: employee!.realcognitaEmail || "",
      purpose: "",
      dateRequested: new Date(resignedForm.dateRequested).toISOString(),
      dateGiven: `${resignedForm.dateIssued || dayISO(new Date())}T00:00:00.000Z`,
    });
    await exportCOEResignedDocx(
      employee!.name,
      { ...employee!, lastDay: sepISO || employee!.lastDay },
      resignedForm.dateIssued || dayISO(new Date())
    );
    notify(`COE for Resigned generated for "${employee!.name}"`, "created");
    setResignedForm({ dateRequested: todayISO().slice(0, 10), separationDate: "", dateIssued: dayISO(new Date()) });
    refreshCoeFiles();
  }

  const terminationNoticeDay =
    terminationForm.noticeDate || employee?.probationTermination?.noticeDate.slice(0, 10) || dayISO(new Date());
  const terminationEffectiveDay =
    terminationForm.effectiveDate || employee?.probationTermination?.effectiveDate.slice(0, 10) || "";

  async function generateProbationTermination() {
    if (!employee) return;
    if (!terminationEffectiveDay) {
      notify("Select the Termination Date first.", "warn");
      return;
    }
    const noticeDate = `${terminationNoticeDay}T00:00:00.000Z`;
    const effectiveDate = `${terminationEffectiveDay}T00:00:00.000Z`;
    update(employee.id, {
      probationTermination: { noticeDate, effectiveDate, generatedAt: new Date().toISOString() },
      lastDay: effectiveDate,
      resignedStatus: "resigned",
      // The Reason of Termination is kept on its own — this is not a resignation.
      terminationReason: probationTerminationReason(employee, milestoneNotes) || undefined,
    });
    await exportProbationTerminationDocx(employee, noticeDate, effectiveDate);
    notify(`Notice of Termination of Probationary generated for "${employee.name}"`, "created");
    setTerminationForm({ noticeDate: "", effectiveDate: "" });
    refreshCoeFiles();
  }

  /** Undo: drop the record, and the Last Day / reason it filled in if they are unchanged. */
  function clearProbationTermination() {
    const t = employee?.probationTermination;
    if (!employee || !t) return;
    update(employee.id, {
      probationTermination: undefined,
      ...(employee.lastDay === t.effectiveDate ? { lastDay: undefined, resignedStatus: "active" as const } : {}),
      ...(employee.reasonForLeaving === PROBATION_TERMINATION_REASON ? { reasonForLeaving: undefined } : {}),
    });
    notify(`Termination of Probationary removed for "${employee.name}"`, "updated");
  }

  if (!hydrated) return null;
  /**
   * Rehire: the previous employment is copied into employee.rehire untouched, then the
   * record takes the new position and Hired/Onboarding Date and becomes current again.
   * Its earlier employment keeps showing under Resigned Employees from that copy.
   */
  function applyRehire() {
    if (!employee || !rehireDraft) return;
    const { rehireDate, newPosition, newDateHired } = rehireDraft;
    if (!rehireDate || !newDateHired || !newPosition.trim()) {
      notify("Enter the Rehire Date, New Position and New Hired / Onboarding Date.", "warn");
      return;
    }
    const iso = (day: string) => `${day}T00:00:00.000Z`;
    const previousLastDay =
      employee.lastDay || separationDateOf(employee, resignedCoeIndex(coeRequests)) || undefined;
    update(employee.id, {
      rehire: {
        rehireDate: iso(rehireDate),
        newPosition: newPosition.trim(),
        newDateHired: iso(newDateHired),
        previousPosition: employee.position,
        previousDateHired: employee.dateHired,
        previousLastDay,
        previousResignedStatus: employee.resignedStatus,
        previousReasonForLeaving: employee.reasonForLeaving,
        appliedAt: new Date().toISOString(),
      },
      position: newPosition.trim(),
      dateHired: iso(newDateHired),
      lastDay: undefined,
      resignedStatus: "active",
      reasonForLeaving: undefined,
    });
    setRehireDraft(null);
    notify(`${employee.name} rehired as ${newPosition.trim()} — previous employment kept`, "created");
  }

  /** Unticking Rehire Employee: puts the previous employment back exactly as it was. */
  function restoreBeforeRehire() {
    const r = employee?.rehire;
    if (!employee || !r) return;
    const when = (iso?: string) => (iso ? formatDate(iso, "MMMM d, yyyy") : "—");
    if (
      !window.confirm(
        `Restore ${employee.name}'s previous employment?\n\nPosition: ${r.previousPosition || "—"}\nHired/Onboarding: ${when(r.previousDateHired)}\nLast Day: ${when(r.previousLastDay)}`
      )
    ) {
      return;
    }
    update(employee.id, {
      position: r.previousPosition,
      dateHired: r.previousDateHired,
      lastDay: r.previousLastDay,
      resignedStatus: r.previousResignedStatus,
      reasonForLeaving: r.previousReasonForLeaving,
      rehire: undefined,
    });
    notify(`${employee.name} — previous employment restored`, "updated");
  }

  if (!employee) {
    return (
      <div>
        <p className="text-sm text-ink-muted">Employee not found.</p>
        <Link href="/employees" className="text-sm text-accent underline">
          Back to employees
        </Link>
      </div>
    );
  }

  function setRequirementStatus(key: RequirementKey, status: RequirementStatus) {
    const patch: Partial<Employee> = {
      requirements: { ...employee!.requirements, [key]: status },
    };
    if (status === "complete") {
      if (key === "listOfRequirements") {
        const allChecked = Object.keys(PRE_EMPLOYMENT_CHECKLIST_LABELS).reduce(
          (acc, k) => ({ ...acc, [k]: true }),
          {} as Record<PreEmploymentChecklistKey, boolean>
        );
        patch.preEmploymentChecklist = allChecked;
      }
      if (key === "preEmploymentMedical") {
        const allChecked = Object.keys(MEDICAL_EXAM_CHECKLIST_LABELS).reduce(
          (acc, k) => ({ ...acc, [k]: true }),
          {} as Record<MedicalExamChecklistKey, boolean>
        );
        patch.medicalExamChecklist = allChecked;
      }
    }
    update(employee!.id, patch);
    notify(`${employee!.name} — ${REQUIREMENT_LABELS[key]} marked ${status}`, "updated");
  }

  function setRequirementNote(key: RequirementKey, note: string) {
    update(employee!.id, {
      requirementNotes: { ...employee!.requirementNotes, [key]: note },
    });
  }

  function setCombinedRequirementStatus(status: RequirementStatus) {
    const patch: Partial<Employee> = {
      requirements: {
        listOfRequirements: status,
        preEmploymentMedical: status,
      },
    };
    if (status === "complete") {
      patch.preEmploymentChecklist = Object.keys(PRE_EMPLOYMENT_CHECKLIST_LABELS).reduce(
        (acc, k) => ({ ...acc, [k]: true }),
        {} as Record<PreEmploymentChecklistKey, boolean>
      );
      patch.medicalExamChecklist = Object.keys(MEDICAL_EXAM_CHECKLIST_LABELS).reduce(
        (acc, k) => ({ ...acc, [k]: true }),
        {} as Record<MedicalExamChecklistKey, boolean>
      );
      patch.requirementsCompletedAt = todayISO();
    } else {
      patch.requirementsCompletedAt = undefined;
    }
    update(employee!.id, patch);
    notify(
      `${employee!.name} — Pre-Employment Requirements marked ${
        status === "complete" ? "Complete" : "Incomplete"
      }`,
      "updated"
    );
  }

  function setCombinedRequirementNote(note: string) {
    update(employee!.id, {
      requirementNotes: {
        ...employee!.requirementNotes,
        listOfRequirements: note,
        preEmploymentMedical: note,
      },
    });
  }

  function handleBirthdayChange(value: string) {
    setBirthdayInput(value);
    if (!value) return;
    update(employee!.id, {
      birthday: new Date(value).toISOString(),
    });
  }

  function handleHireDateChange(value: string) {
    setHireDateInput(value);
    if (!value) return;
    update(employee!.id, {
      dateHired: new Date(value).toISOString(),
    });
  }

  function applySuggestedOnboardingDate(iso: string) {
    setHireDateInput(iso.slice(0, 10));
    update(employee!.id, { dateHired: iso });
    notify(`${employee!.name} — onboarding date moved to ${formatDate(iso)}`, "updated");
  }

  function saveLastPayDate() {
    if (!lastPayDateInput) return;
    update(employee!.id, {
      lastPayDate: new Date(lastPayDateInput).toISOString(),
    });
    notify(`${employee!.name} — last pay date saved`, "updated");
  }

  function handleLastDayChange(value: string) {
    setLastDayInput(value);
    if (!value) return;
    const lastDayISO = new Date(value).toISOString();
    const autoLastPay = addDaysISO(lastDayISO, LAST_PAY_DAYS_AFTER_LAST_DAY);
    setLastPayDateInput(autoLastPay.slice(0, 10));
    update(employee!.id, {
      lastDay: lastDayISO,
      lastPayDate: autoLastPay,
    });
    notify(
      `${employee!.name} — last day saved, last pay date auto-set to ${formatDate(autoLastPay)}`,
      "updated"
    );
  }



  function addCategory() {
    if (!newCategoryTitle.trim()) return;
    const current = employee!.onboardingChecklist || [];
    const category: OnboardingChecklistCategory = {
      id: uuid(),
      title: newCategoryTitle.trim(),
      items: [],
    };
    update(employee!.id, { onboardingChecklist: [...current, category] });
    setNewCategoryTitle("");
  }

  function setCategoryTitle(catId: string, title: string) {
    const current = employee!.onboardingChecklist || [];
    update(employee!.id, {
      onboardingChecklist: current.map((c) => (c.id === catId ? { ...c, title } : c)),
    });
  }

  function removeCategory(catId: string) {
    const current = employee!.onboardingChecklist || [];
    update(employee!.id, {
      onboardingChecklist: current.filter((c) => c.id !== catId),
    });
  }

  function addItem(catId: string) {
    const label = (newItemLabels[catId] || "").trim();
    if (!label) return;
    const current = employee!.onboardingChecklist || [];
    update(employee!.id, {
      onboardingChecklist: current.map((c) =>
        c.id === catId
          ? { ...c, items: [...c.items, { id: uuid(), label, checked: false }] }
          : c
      ),
    });
    setNewItemLabels((prev) => ({ ...prev, [catId]: "" }));
  }

  function setItemLabel(catId: string, itemId: string, label: string) {
    const current = employee!.onboardingChecklist || [];
    update(employee!.id, {
      onboardingChecklist: current.map((c) =>
        c.id === catId
          ? { ...c, items: c.items.map((it) => (it.id === itemId ? { ...it, label } : it)) }
          : c
      ),
    });
  }

  function toggleItem(catId: string, itemId: string, checked: boolean) {
    const current = employee!.onboardingChecklist || [];
    update(employee!.id, {
      onboardingChecklist: current.map((c) =>
        c.id === catId
          ? { ...c, items: c.items.map((it) => (it.id === itemId ? { ...it, checked } : it)) }
          : c
      ),
    });
  }

  function removeItem(catId: string, itemId: string) {
    const current = employee!.onboardingChecklist || [];
    update(employee!.id, {
      onboardingChecklist: current.map((c) =>
        c.id === catId ? { ...c, items: c.items.filter((it) => it.id !== itemId) } : c
      ),
    });
  }

  function moveItem(catId: string, itemId: string, direction: -1 | 1) {
    const current = employee!.onboardingChecklist || [];
    update(employee!.id, {
      onboardingChecklist: current.map((c) => {
        if (c.id !== catId) return c;
        const idx = c.items.findIndex((it) => it.id === itemId);
        const target = idx + direction;
        if (idx === -1 || target < 0 || target >= c.items.length) return c;
        const items = [...c.items];
        [items[idx], items[target]] = [items[target], items[idx]];
        return { ...c, items };
      }),
    });
  }

  function reorderItem(catId: string, draggedId: string, targetId: string) {
    if (draggedId === targetId) return;
    const current = employee!.onboardingChecklist || [];
    update(employee!.id, {
      onboardingChecklist: current.map((c) => {
        if (c.id !== catId) return c;
        const items = [...c.items];
        const fromIdx = items.findIndex((it) => it.id === draggedId);
        const toIdx = items.findIndex((it) => it.id === targetId);
        if (fromIdx === -1 || toIdx === -1) return c;
        const [moved] = items.splice(fromIdx, 1);
        items.splice(toIdx, 0, moved);
        return { ...c, items };
      }),
    });
  }

  /** The raise this record already carries, if one has been applied. */
  function appliedRaise(e: Employee) {
    return (e.salaryHistory || []).find((h) => h.reason === REGULARIZATION_REASON) || null;
  }

  /**
   * Writes the calculated figures onto the record and keeps a note of what they replaced.
   *
   * The previous amounts live in the history entry rather than in a separate field, which
   * is what lets the raise be taken back later and is also the record HR needs when
   * someone asks what an employee used to earn.
   */
  function applyRegularizationRaise() {
    const raise = regularizationIncrease(employee!);
    if (!raise) {
      notify("Set the Total Monthly Gross Compensation and the contract increase % first", "warn");
      return;
    }
    if (appliedRaise(employee!)) return;

    const entry: SalaryChange = {
      id: uuid(),
      appliedAt: todayISO(),
      reason: REGULARIZATION_REASON,
      increasePercent: employee!.regularizationIncreasePercent,
      previousBasicSalary: employee!.basicSalary,
      previousTotalMonthlyGrossCompensation: employee!.totalMonthlyGrossCompensation,
      newBasicSalary: formatAmount(raise.newBasic),
      newTotalMonthlyGrossCompensation: formatAmount(raise.newGross),
    };
    update(employee!.id, {
      basicSalary: entry.newBasicSalary,
      totalMonthlyGrossCompensation: entry.newTotalMonthlyGrossCompensation,
      salaryHistory: [...(employee!.salaryHistory || []), entry],
    });
    notify(
      `${employee!.name} — regularization increase applied (₱${entry.newTotalMonthlyGrossCompensation} gross)`,
      "updated"
    );
  }

  /**
   * Puts back what the raise replaced.
   *
   * The entry is dropped from the history too: it is being undone, not recorded as having
   * happened and then reversed, and leaving it would have the next apply refuse to run.
   */
  function revertRegularizationRaise() {
    const entry = appliedRaise(employee!);
    if (!entry) return;
    update(employee!.id, {
      basicSalary: entry.previousBasicSalary || "",
      totalMonthlyGrossCompensation: entry.previousTotalMonthlyGrossCompensation || "",
      salaryHistory: (employee!.salaryHistory || []).filter((h) => h.id !== entry.id),
    });
    notify(`${employee!.name} — regularization increase reverted`, "updated");
  }

  function handleSaveAll() {
    setIsEditing(false);
    notify(`${employee!.name} — changes saved`, "updated");
  }

  function handleSentDateChange(value: string) {
    setSentDateInput(value);
    if (!value) return;
    const sentISO = new Date(value).toISOString();
    update(employee!.id, {
      dateRequirementsSent: sentISO,
      requirementsDeadline: addDaysISO(sentISO, 14),
    });
    notify(`${employee!.name} — requirements sent date saved`, "updated");
  }

  function setChecklistItem(key: PreEmploymentChecklistKey, checked: boolean) {
    const current = employee!.preEmploymentChecklist || emptyPreEmploymentChecklist();
    update(employee!.id, {
      preEmploymentChecklist: { ...current, [key]: checked },
    });
  }

  function setMedicalChecklistItem(key: MedicalExamChecklistKey, checked: boolean) {
    const current = employee!.medicalExamChecklist || emptyMedicalExamChecklist();
    update(employee!.id, {
      medicalExamChecklist: { ...current, [key]: checked },
    });
  }

  const milestones: { key: EmploymentMilestoneKey | "twoYears" | "threeYears"; label: string; date: string }[] =
    employee.dateHired && !hasLeft(employee)
      ? [
          ...(Object.keys(EMPLOYMENT_MILESTONE_LABELS) as EmploymentMilestoneKey[]).map((key) => ({
            key,
            label: EMPLOYMENT_MILESTONE_LABELS[key],
            date: addMonthsISO(employee.dateHired!, EMPLOYMENT_MILESTONE_MONTHS[key]),
          })),
          // Shown here for reference; they don't add Dashboard reminders.
          { key: "twoYears" as const, label: "2-Year Anniversary", date: addMonthsISO(employee.dateHired, 24) },
          { key: "threeYears" as const, label: "3-Year Anniversary", date: addMonthsISO(employee.dateHired, 36) },
        ]
      : [];

  const completeCount = Object.values(employee.requirements).filter(
    (s) => s === "complete"
  ).length;
  const totalCount = Object.keys(employee.requirements).length;

  const onboardingCategories = employee.onboardingChecklist || [];
  const onboardingAllItems = onboardingCategories.flatMap((c) => c.items);
  const onboardingChecked = onboardingAllItems.filter((it) => it.checked).length;
  const onboardingTotal = onboardingAllItems.length;

  const lackingRequirements = getLackingRequirements(employee);
  const missingCritical = getMissingCriticalItems(employee);
  const suggestedOnboardingDate = nextMondayISO(employee.dateHired);
  const requirementCompletionDeadline = employee.dateHired
    ? addDaysISO(employee.dateHired, 14)
    : null;

  return (
    <div className="w-full min-w-0">
      <Link
        href="/employees"
        className="group mb-5 inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 py-1.5 text-sm font-medium text-ink-muted shadow-sm transition-all duration-200 hover:-translate-x-0.5 hover:border-accent/40 hover:bg-accent-soft hover:text-accent hover:shadow-md"
      >
        <span className="transition-transform duration-200 group-hover:-translate-x-0.5">←</span>
        Employees
      </Link>

      <SectionHeading
        title={employee.name}
        titleClassName="font-premium text-3xl font-bold tracking-tight"
        badge={<EmploymentStatusBadge employee={employee} coeRequests={coeRequests} />}
        subtitle={
          [
            employee.position,
            employee.department,
            employee.isReliever && employee.relieverAbsorbedDate
              ? `Absorbed ${formatDate(employee.relieverAbsorbedDate, "MMMM d, yyyy")}`
              : employee.isReliever
                ? "Temporary Reliever"
                : "",
          ]
            .filter(Boolean)
            .join(" · ") || undefined
        }
        action={
          <div className="flex items-center gap-2">
            {isEditing ? (
              <Button variant="primary" onClick={handleSaveAll}>
                Save
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => setIsEditing(true)}>
                Edit
              </Button>
            )}
            <Button
              variant="danger"
              onClick={() => {
                if (!window.confirm(`Delete ${employee.name}? This cannot be undone.`)) return;
                notify(`Employee removed: "${employee.name}"`, "deleted");
                remove(employee.id);
                // Client-side navigation keeps the app shell mounted instead of a full reload.
                router.push("/employees");
              }}
            >
              Delete employee
            </Button>
          </div>
        }
      />

      <Card className="mb-6">
        {/* Photo beside the heading and name fields, so it doesn't leave an empty band above them. */}
        <div className="flex flex-col-reverse gap-4 sm:flex-row sm:items-start">
          <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg text-ink">Employee details</h2>
        {/* The full middle name lives here, not in the display name — the ER2 form prints
            "BAYANI, HAZEL ENTERIA" from these three, and can only print an initial for a
            record that has none of them. */}
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <FieldGroup label="Last Name">
            <Input
              value={employee.lastName || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { lastName: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="First Name">
            <Input
              value={employee.firstName || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { firstName: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Middle Name (full)">
            <Input
              value={employee.middleName || ""}
              placeholder="e.g. Enteria"
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { middleName: e.target.value })}
            />
          </FieldGroup>
        </div>
          </div>
          <div className="flex justify-center sm:block sm:shrink-0">
            <ProfilePhoto
              path={employee.photoPath}
              name={employee.name}
              employeeId={employee.id}
              editable={isEditing}
              onChange={(photoPath) => update(employee.id, { photoPath })}
              onError={(message) => notify(message, "warn")}
            />
          </div>
        </div>
        {/* Everything captured by Add Employee, editable here — position and department
            used to be changeable only from the status row in the list. */}
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <FieldGroup label="Full Name">
            <Input
              value={employee.name}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { name: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Position">
            <Input
              value={employee.position || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { position: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Department">
            <Input
              value={employee.department || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { department: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Client">
            {/* Editable for everyone. Left empty, the team's client applies (shown as the
                placeholder); anything typed here is this employee's own and wins. */}
            <Input
              value={employee.client || ""}
              disabled={!isEditing}
              placeholder={teamClient ? `${teamClient} (from team)` : "Client"}
              title={
                employeeTeam
                  ? `Leave empty to use ${employeeTeam.team}'s client${teamClient ? ` (${teamClient})` : ""}`
                  : undefined
              }
              onChange={(e) => update(employee.id, { client: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Team">
            <TeamPicker
              employee={employee}
              disabled={!isEditing}
              className="py-2"
              onPick={(value) => update(employee.id, { team: value || undefined })}
            />
          </FieldGroup>
          <FieldGroup label="Applicant Type">
            <select
              value={employee.applicantType || ""}
              disabled={!isEditing}
              onChange={(e) =>
                update(employee.id, {
                  applicantType: (e.target.value || undefined) as Employee["applicantType"],
                })
              }
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="">Select…</option>
              <option value="new">New Applicant</option>
              <option value="replacement">Replacement</option>
            </select>
          </FieldGroup>
          <FieldGroup label="Reliever">
            <div className="flex min-h-9 flex-wrap items-center gap-x-5 gap-y-1">
              <Checkbox
                checked={!!employee.isReliever}
                disabled={!isEditing}
                onChange={(checked) => update(employee.id, { isReliever: checked })}
                label="This employee is a reliever"
              />
              {/* Absorbed records only its own date: dateHired, and the 3rd Month / 6th
                  Month / 1 Year milestones counted from it, are never touched. */}
              {employee.isReliever && (
                <Checkbox
                  checked={!!employee.relieverAbsorbedDate}
                  disabled={!isEditing}
                  onChange={(checked) =>
                    update(employee.id, {
                      relieverAbsorbedDate: checked
                        ? `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`
                        : undefined,
                    })
                  }
                  label="Absorbed"
                />
              )}
            </div>
          </FieldGroup>
          {employee.isReliever && employee.relieverAbsorbedDate && (
            <FieldGroup label="Absorption Date">
              <Input
                type="date"
                value={employee.relieverAbsorbedDate.slice(0, 10)}
                disabled={!isEditing}
                onChange={(e) =>
                  e.target.value &&
                  update(employee.id, { relieverAbsorbedDate: `${e.target.value}T00:00:00.000Z` })
                }
                title="Official absorption date — the onboarding date and milestones do not change"
              />
            </FieldGroup>
          )}
          <FieldGroup label="Rehire Employee">
            <div className="flex h-9 items-center">
              <Checkbox
                checked={!!employee.rehire || !!rehireDraft}
                disabled={!isEditing}
                onChange={(checked) => {
                  if (checked && !employee.rehire) {
                    const today = new Date().toISOString().slice(0, 10);
                    setRehireDraft({ rehireDate: today, newPosition: employee.position || "", newDateHired: today });
                  } else if (!checked) {
                    if (employee.rehire) restoreBeforeRehire();
                    else setRehireDraft(null);
                  }
                }}
                label="Rehire this employee"
              />
            </div>
          </FieldGroup>
        </div>
        {rehireDraft && !employee.rehire && (
          <div className="mt-4 rounded-lg border border-accent/40 bg-background p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Rehire</p>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FieldGroup label="Rehire Date">
                <Input
                  type="date"
                  value={rehireDraft.rehireDate}
                  onChange={(e) => setRehireDraft({ ...rehireDraft, rehireDate: e.target.value })}
                />
              </FieldGroup>
              <FieldGroup label="New Position">
                <Input
                  value={rehireDraft.newPosition}
                  onChange={(e) => setRehireDraft({ ...rehireDraft, newPosition: e.target.value })}
                />
              </FieldGroup>
              <FieldGroup label="New Hired / Onboarding Date">
                <Input
                  type="date"
                  value={rehireDraft.newDateHired}
                  onChange={(e) => setRehireDraft({ ...rehireDraft, newDateHired: e.target.value })}
                />
              </FieldGroup>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={applyRehire}>
                Save Rehire
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setRehireDraft(null)}>
                Cancel
              </Button>
              <span className="text-xs text-ink-muted">
                Their current position, Hired/Onboarding Date and Last Day are kept as previous
                employment.
              </span>
            </div>
          </div>
        )}
        {employee.rehire && (
          <div className="mt-4 rounded-lg border border-border bg-background p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
              Employment history — rehired
            </p>
            <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {[
                ["Previous Position", employee.rehire.previousPosition || "—"],
                ["Rehire Date", formatDate(employee.rehire.rehireDate, "MMMM d, yyyy")],
                [
                  "Previous Hired / Onboarding Date",
                  employee.rehire.previousDateHired
                    ? formatDate(employee.rehire.previousDateHired, "MMMM d, yyyy")
                    : "—",
                ],
                ["New Position", employee.rehire.newPosition],
                [
                  "Previous Last Day of Employment",
                  employee.rehire.previousLastDay
                    ? formatDate(employee.rehire.previousLastDay, "MMMM d, yyyy")
                    : "—",
                ],
                ["New Hired / Onboarding Date", formatDate(employee.rehire.newDateHired, "MMMM d, yyyy")],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 border-b border-border/60 py-1">
                  <span className="text-ink-muted">{label}</span>
                  <span className="text-right font-medium text-ink">{value}</span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-ink-muted">
              The previous employment also stays under Resigned Employees. Untick Rehire Employee
              (in Edit mode) to restore it.
            </p>
          </div>
        )}
        {employee.isReliever && (
          <div className="mt-4 rounded-lg border border-border bg-background p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
              Reliever assignment
            </p>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FieldGroup label="End Date of the Reliever Assignment">
                <Input
                  type="date"
                  value={employee.relieverEndDate ? employee.relieverEndDate.slice(0, 10) : ""}
                  disabled={!isEditing}
                  onChange={(e) =>
                    update(employee.id, {
                      relieverEndDate: e.target.value
                        ? new Date(e.target.value).toISOString()
                        : undefined,
                    })
                  }
                />
              </FieldGroup>
              <FieldGroup label="Employee Being Replaced">
                <Input
                  value={employee.replacedEmployeeName || ""}
                  disabled={!isEditing}
                  onChange={(e) => update(employee.id, { replacedEmployeeName: e.target.value })}
                />
              </FieldGroup>
              <FieldGroup label="Position Being Replaced">
                <Input
                  value={employee.replacedPosition || ""}
                  disabled={!isEditing}
                  onChange={(e) => update(employee.id, { replacedPosition: e.target.value })}
                />
              </FieldGroup>
              <FieldGroup label="Reason for the Replacement">
                <Input
                  value={employee.relieverReason || ""}
                  disabled={!isEditing}
                  onChange={(e) => update(employee.id, { relieverReason: e.target.value })}
                />
              </FieldGroup>
              <FieldGroup label="Work Location">
                <Input
                  value={employee.workLocation ?? DEFAULT_WORK_LOCATION}
                  disabled={!isEditing}
                  onChange={(e) => update(employee.id, { workLocation: e.target.value })}
                />
              </FieldGroup>
              <FieldGroup label="Job Duties of the Position Being Replaced">
                <Textarea
                  rows={4}
                  value={employee.replacedJobDuties || ""}
                  disabled={!isEditing}
                  onChange={(e) => update(employee.id, { replacedJobDuties: e.target.value })}
                />
              </FieldGroup>
            </div>
          </div>
        )}
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <FieldGroup label="Birthday">
            <div className="flex w-full flex-col gap-1">
              <Input
                type="date"
                value={birthdayInput}
                disabled={!isEditing}
                onChange={(e) => handleBirthdayChange(e.target.value)}
              />
              {employee.birthday && (
                <p className="text-xs text-ink-muted">
                  {formatDate(employee.birthday, "MMMM d, yyyy")}
                </p>
              )}
            </div>
          </FieldGroup>
          <FieldGroup label="Status">
            <select
              value={employee.civilStatus || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { civilStatus: e.target.value || undefined })}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="">Select…</option>
              <option value="Single">Single</option>
              <option value="Married">Married</option>
              <option value="Widowed">Widowed</option>
              <option value="Separated">Separated</option>
            </select>
          </FieldGroup>
          <FieldGroup label="Hired/Onboarding Date">
            <div className="flex w-full flex-col gap-1">
              <Input
                type="date"
                value={hireDateInput}
                disabled={!isEditing}
                onChange={(e) => handleHireDateChange(e.target.value)}
              />
              {employee.dateHired && (
                <p className="text-xs text-ink-muted">
                  {formatDate(employee.dateHired, "MMMM d, yyyy")}
                </p>
              )}
            </div>
          </FieldGroup>
        </div>
        {missingCritical.length > 0 && (
          <div className="mt-4 rounded-md border border-warn/30 bg-warn-soft p-3">
            <p className="text-sm font-medium text-warn">
              Critical requirements incomplete: {missingCritical.join(", ")}
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              Suggested onboarding date: {formatDate(suggestedOnboardingDate)} (next Monday)
            </p>
            <Button
              variant="ghost"
              className="mt-2"
              disabled={!isEditing}
              onClick={() => applySuggestedOnboardingDate(suggestedOnboardingDate)}
            >
              Use suggested date
            </Button>
          </div>
        )}
      </Card>

      <Card className="mb-6">
        <h2 className="font-display text-lg text-ink">Compensation</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldGroup label="Basic Salary">
            <div className="relative w-full">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-muted">
                ₱
              </span>
              <Input
                type="text"
                inputMode="decimal"
                className="pl-7"
                value={employee.basicSalary || ""}
                disabled={!isEditing}
                onChange={(e) => update(employee.id, { basicSalary: e.target.value })}
              />
            </div>
          </FieldGroup>
          <FieldGroup label="Total Monthly Gross Compensation Income">
            <div className="relative w-full">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-muted">
                ₱
              </span>
              <Input
                type="text"
                inputMode="decimal"
                className="pl-7"
                value={employee.totalMonthlyGrossCompensation || ""}
                disabled={!isEditing}
                onChange={(e) => update(employee.id, { totalMonthlyGrossCompensation: e.target.value })}
              />
            </div>
          </FieldGroup>
        </div>
      </Card>

      <Card className="mb-6">
        <h2 className="font-display text-lg text-ink">Identification & Profile</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <FieldGroup label="PhilHealth No.">
            <Input
              value={employee.philhealthNo || ""}
              inputMode="numeric"
              placeholder="17-132456780-0"
              disabled={!isEditing}
              onChange={(e) =>
                update(employee.id, { philhealthNo: formatPhilHealthInput(e.target.value) })
              }
            />
          </FieldGroup>
          <FieldGroup label="ID Number (Company ID)">
            <Input
              value={employee.companyIdNumber || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { companyIdNumber: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Biometrics No.">
            <Input
              value={employee.biometricsNo || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { biometricsNo: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Realcognita Issued Email">
            <Input
              type="email"
              value={employee.realcognitaEmail || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { realcognitaEmail: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Personal Email">
            <Input
              type="email"
              placeholder="e.g. juan.delacruz@gmail.com"
              value={employee.personalEmail || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { personalEmail: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Home Address">
            <Input
              value={employee.homeAddress || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { homeAddress: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="City">
            <Input
              placeholder="e.g. Taguig City"
              value={employee.homeCity || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { homeCity: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Gender">
            <select
              value={employee.gender || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { gender: e.target.value })}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="">Select…</option>
              <option value="Female">Female</option>
              <option value="Male">Male</option>
            </select>
          </FieldGroup>
          <FieldGroup label="Hobbies">
            <Input
              placeholder="e.g. Basketball, reading, photography"
              value={employee.hobbies || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { hobbies: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Working Hours">
            <select
              value={employee.workingHours || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { workingHours: e.target.value })}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="">Select shift…</option>
              <option value="6:30 am – 3:30 pm">6:30 am – 3:30 pm</option>
              <option value="6:30am – 3:00pm">6:30am – 3:00pm</option>
              <option value="7:00am – 4:00pm">7:00am – 4:00pm</option>
              <option value="7:30am – 4:30pm">7:30am – 4:30pm</option>
            </select>
          </FieldGroup>
          <FieldGroup label="Immediate Supervisor">
            <Input
              placeholder="e.g. Paula J. Paguntalan"
              value={employee.immediateSupervisor || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { immediateSupervisor: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Upper Head Management">
            <div className="flex w-full flex-col gap-1">
              <Input
                value={upperHeadsOf(employee, upperHeadsMap(savedUpperHeads)).join(", ") || "Lucia Bury (Top Management)"}
                disabled
                title="Set per team on the Org Chart page"
              />
              <span className="text-[11px] text-ink-muted">From the team · edit on the Org Chart page</span>
            </div>
          </FieldGroup>
          <FieldGroup label="Cost Center">
            <Input
              value={employee.costCenter || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { costCenter: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Mobile No.">
            <Input
              inputMode="tel"
              placeholder="e.g. 0917 123 4567"
              value={employee.mobileNo || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { mobileNo: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="SSS No.">
            <Input
              value={employee.sssNo || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { sssNo: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Pag-IBIG No.">
            <Input
              value={employee.pagibigNo || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { pagibigNo: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="TIN No.">
            <Input
              value={employee.tinNo || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { tinNo: e.target.value })}
            />
          </FieldGroup>
        </div>
      </Card>

      <Card className="mb-6">
        <h2 className="font-display text-lg text-ink">Contact in Case of Emergency</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldGroup label="Name">
            <Input
              value={employee.emergencyContactName || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { emergencyContactName: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Relationship">
            <Input
              placeholder="e.g. Mother"
              value={employee.emergencyContactRelationship || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { emergencyContactRelationship: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Address">
            <Input
              value={employee.emergencyContactAddress || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { emergencyContactAddress: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Telephone No.">
            <Input
              inputMode="tel"
              value={employee.emergencyContactPhone || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { emergencyContactPhone: e.target.value })}
            />
          </FieldGroup>
        </div>
      </Card>

      <Card className="mb-6">
        <h2 className="font-display text-lg text-ink">Educational Background</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <FieldGroup label="Education Level">
            <select
              value={employee.educationLevel || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { educationLevel: e.target.value || undefined })}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="">Select…</option>
              <option value="High School Graduate">High School Graduate</option>
              <option value="Senior High School Graduate">Senior High School Graduate</option>
              <option value="College Graduate">College Graduate</option>
            </select>
          </FieldGroup>
          <FieldGroup label="School Name">
            <Input
              value={employee.schoolName || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { schoolName: e.target.value })}
            />
          </FieldGroup>
          <FieldGroup label="Start Year">
            <Input
              type="number"
              inputMode="numeric"
              min={1950}
              max={new Date().getFullYear() + 6}
              placeholder="e.g. 2016"
              value={employee.schoolStartYear || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { schoolStartYear: e.target.value.slice(0, 4) })}
            />
          </FieldGroup>
          <FieldGroup label="End Year">
            <Input
              type="number"
              inputMode="numeric"
              min={1950}
              max={new Date().getFullYear() + 6}
              placeholder="e.g. 2020"
              value={employee.schoolEndYear || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { schoolEndYear: e.target.value.slice(0, 4) })}
            />
          </FieldGroup>
          <FieldGroup label="Degree Earned">
            <Input
              placeholder="e.g. Bachelor of Science in Psychology"
              value={employee.degreeEarned || ""}
              disabled={!isEditing}
              onChange={(e) => update(employee.id, { degreeEarned: e.target.value })}
            />
          </FieldGroup>
        </div>
      </Card>

      <div className="mb-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
        <Card>
          <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
            <h2 className="font-display text-lg text-ink">Pre-Employment Requirements</h2>
            <Pill tone={completeCount === totalCount ? "success" : "accent"}>
              {completeCount === totalCount ? "Complete" : "Incomplete"}
            </Pill>
          </div>

          <div className="mt-4 rounded-md bg-background p-3">
            {employee.dateRequirementsSent && (
              <div className="mt-3 flex flex-col gap-1">
                <p className="text-xs text-ink-muted">
                  Deadline (auto, +14 days):{" "}
                  <span
                    className={`font-medium ${
                      completeCount !== totalCount && isOverdue(employee.requirementsDeadline)
                        ? "text-warn"
                        : "text-ink"
                    }`}
                  >
                    {formatDate(employee.requirementsDeadline, "MMMM d, yyyy")}
                  </span>
                </p>
                <p className="text-xs text-ink-muted">
                  Turnaround:{" "}
                  {completeCount === totalCount && employee.requirementsCompletedAt ? (
                    <span className="font-medium text-success">
                      Completed in {daysSince(employee.dateRequirementsSent)} day
                      {daysSince(employee.dateRequirementsSent) === 1 ? "" : "s"} (
                      {formatDate(employee.requirementsCompletedAt, "MMM d, yyyy")})
                    </span>
                  ) : (
                    <span className="font-medium text-warn">
                      {daysSince(employee.dateRequirementsSent)} day
                      {daysSince(employee.dateRequirementsSent) === 1 ? "" : "s"} elapsed, still
                      incomplete
                    </span>
                  )}
                </p>
                {completeCount !== totalCount && (
                  <p className="text-xs text-warn">
                    Lacking:{" "}
                    {employee.requirementNotes?.listOfRequirements ||
                      employee.requirementNotes?.preEmploymentMedical ||
                      "Not specified yet"}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-col gap-3">
            <div className="rounded-md border border-border p-3">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setChecklistOpen((o) => !o)}
                  className="flex items-center gap-1.5 text-sm font-medium text-ink hover:text-accent"
                >
                  <span
                    className={`inline-block text-ink-muted transition-transform ${
                      checklistOpen ? "rotate-90" : ""
                    }`}
                  >
                    ›
                  </span>
                  Pre-Employment Requirements — checklist
                </button>
                <StatusSelect
                  value={completeCount === totalCount ? "complete" : "lacking"}
                  onChange={(v) => setCombinedRequirementStatus(v)}
                  options={["complete", "lacking"] as const as RequirementStatus[]}
                  labels={{ complete: "Complete Requirements", lacking: "Incomplete Requirements" } as Record<RequirementStatus, string>}
                  tone={(v) => (v === "complete" ? "success" : "warn")}
                  disabled={!isEditing}
                />
              </div>

              {completeCount !== totalCount && (
                <Textarea
                  className="mt-3"
                  placeholder="Which documents are lacking or missing?"
                  rows={2}
                  disabled={!isEditing}
                  value={
                    employee.requirementNotes?.listOfRequirements ||
                    employee.requirementNotes?.preEmploymentMedical ||
                    ""
                  }
                  onChange={(e) => setCombinedRequirementNote(e.target.value)}
                />
              )}

              {checklistOpen && (
                <div className="mt-3 flex flex-col gap-1 border-t border-border pt-3 pl-4">
                  {(Object.keys(PRE_EMPLOYMENT_CHECKLIST_LABELS) as PreEmploymentChecklistKey[]).map(
                    (ck) => {
                      const checked = employee.preEmploymentChecklist?.[ck] || false;
                      return (
                        <Checkbox
                          key={ck}
                          checked={checked}
                          disabled={!isEditing}
                          onChange={(c) => setChecklistItem(ck, c)}
                          label={PRE_EMPLOYMENT_CHECKLIST_LABELS[ck]}
                        />
                      );
                    }
                  )}
                  <p className="mt-3 text-xs font-semibold text-ink-muted">
                    Pre-Employment Medical Exam (Original Copies)
                  </p>
                  {(Object.keys(MEDICAL_EXAM_CHECKLIST_LABELS) as MedicalExamChecklistKey[]).map(
                    (mk) => {
                      const checked = employee.medicalExamChecklist?.[mk] || false;
                      return (
                        <Checkbox
                          key={mk}
                          checked={checked}
                          disabled={!isEditing}
                          onChange={(c) => setMedicalChecklistItem(mk, c)}
                          label={MEDICAL_EXAM_CHECKLIST_LABELS[mk]}
                        />
                      );
                    }
                  )}
                </div>
              )}
            </div>
          </div>
        </Card>

        <Card>
          <h2 className="font-premium text-lg font-bold text-ink">Employment Milestones</h2>
          <p className="mt-1 text-xs text-ink-muted">
            {employee.lastDay && hasLeft(employee)
              ? "Milestone tracking is hidden — a COE for Resigned has been generated for this employee."
              : employee.lastDay
                ? `Last day is ${formatDate(employee.lastDay, "MMMM d, yyyy")} — still a current employee until then; moves to Resigned on that day.`
                : "Milestone alerts trigger automatically on the Dashboard — no action needed here."}
          </p>

          {milestones.length > 0 && (
            <ul className="mt-4 flex flex-col gap-3">
              {milestones.map((m) => {
                const reached = m.date.slice(0, 10) <= dayISO(new Date());
                return (
                  <li
                    key={m.key}
                    className={`rounded-xl border bg-background p-4 shadow-sm transition-colors ${
                      reached ? "border-border" : "border-accent/30"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ring-4 ${
                            reached ? "bg-success ring-success/15" : "bg-accent ring-accent/15"
                          }`}
                        />
                        <span className="font-premium text-[15px] font-semibold text-ink">{m.label}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="whitespace-nowrap rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-ink">
                          {formatDate(m.date, "MMMM d, yyyy")}
                        </span>
                        <span
                          className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                            reached ? "bg-success-soft text-success" : "bg-accent-soft text-accent"
                          }`}
                        >
                          {reached ? "Completed" : "Upcoming"}
                        </span>
                      </div>
                    </div>
                    {m.key === "sixthMonth" && (
                      // The percentage sits with the button that spends it: the letter
                      // cannot be written without it, and this is where it is written.
                      <div className="mt-4 grid grid-cols-1 items-end gap-3 border-t border-border pt-4 sm:grid-cols-[auto_auto_1fr_1fr]">
                        <label className="flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                          Date Issued
                          <Input
                            type="date"
                            className="w-full text-sm sm:w-40"
                            value={regularizationIssued}
                            onChange={(e) => setRegularizationIssued(e.target.value)}
                            title="The date printed on the Regularization letter"
                          />
                        </label>
                        <label className="flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                          Increase
                          <span className="relative">
                            <Input
                              type="text"
                              inputMode="decimal"
                              className="w-full pr-7 text-sm sm:w-24"
                              placeholder="17"
                              value={employee.regularizationIncreasePercent || ""}
                              disabled={!isEditing}
                              title={
                                isEditing
                                  ? "The regularization increase promised by the contract"
                                  : "Use Edit above to set the contractual increase"
                              }
                              onChange={(e) =>
                                update(employee.id, { regularizationIncreasePercent: e.target.value })
                              }
                            />
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-muted">
                              %
                            </span>
                          </span>
                        </label>
                        <Button
                          variant="ghost"
                          className={NEXT_STEP_BUTTON}
                          onClick={() => exportRegularizationWithIncreaseDocx(employee, regularizationIssued)}
                        >
                          Regularization W/Increase
                        </Button>
                        <Button
                          variant="ghost"
                          className={NEXT_STEP_BUTTON}
                          onClick={() => exportRegularizationNoIncreaseDocx(employee, regularizationIssued)}
                        >
                          Regularization No Increase
                        </Button>
                        {regularizationFigures(employee) && (
                          <p className="text-xs text-ink-muted sm:col-span-4">
                            Regularization salary increase:{" "}
                            <span className="font-semibold text-success">
                              +₱{regularizationFigures(employee)!.increaseAmount}
                            </span>{" "}
                            · New Basic Salary{" "}
                            <span className="font-semibold text-ink">₱{regularizationFigures(employee)!.newBasic}</span> · New
                            Monthly Gross{" "}
                            <span className="font-semibold text-ink">₱{regularizationFigures(employee)!.newGross}</span>{" "}
                            — exactly what the W/Increase letter prints.
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {milestones.some((m) => m.key === "sixthMonth") && (
            <RegularizationSalary
              employee={employee}
              isEditing={isEditing}
              onApply={applyRegularizationRaise}
              onRevert={revertRegularizationRaise}
            />
          )}
          {milestones.length === 0 && !hasLeft(employee) && (
            <p className="mt-4 text-xs text-ink-muted">
              Set the onboarding date above to auto-calculate milestones.
            </p>
          )}

          <LateralTransferSection
            employee={employee}
            departments={[...new Set(employees.map((e) => (e.department || "").trim()).filter(Boolean))].sort()}
            isEditing={isEditing}
            update={update}
            notify={notify}
          />

          <div className="mt-4 border-t border-border pt-4">
            <h3 className="text-sm font-semibold text-ink">Generated COE Files</h3>
            {coeFiles.length === 0 ? (
              <p className="mt-1 text-xs text-ink-muted">
                No COE documents generated yet — use the Offboarding section below.
              </p>
            ) : (
              <ul className="mt-2 flex flex-col gap-1">
                {coeFiles.map((f) => (
                  <li
                    key={f.name}
                    className="flex items-center justify-between gap-2 rounded-md bg-background px-3 py-2 text-sm"
                  >
                    <button
                      onClick={() => downloadEmployeeCOEFile(employee.id, f.name)}
                      className="min-w-0 truncate text-left text-ink hover:text-accent"
                      title={f.name}
                    >
                      {f.name.replace(/^\d+-/, "")}
                    </button>
                    <button
                      onClick={async () => {
                        await deleteEmployeeCOEFile(employee.id, f.name);
                        notify(`COE file deleted: "${f.name.replace(/^\d+-/, "")}"`, "deleted");
                        refreshCoeFiles();
                      }}
                      className="shrink-0 text-xs text-ink-muted hover:text-warn"
                    >
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-6 border-t border-border pt-4">
            <h3 className="font-display text-sm text-ink">Offboarding — Certificate of Employment (COE) Tracking</h3>

            <div className="mt-3 rounded-md border border-border p-3">
              <BoxTitle title="COE with Purpose" subtitle="For employees still actively employed." />
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Input
                  placeholder="Purpose (e.g. Bank loan)"
                  value={purposeForm.purpose}
                  disabled={!isEditing}
                  onChange={(e) => setPurposeForm((f) => ({ ...f, purpose: e.target.value }))}
                  className="sm:col-span-3"
                />
                <label className="flex flex-col gap-1 text-xs text-ink-muted">
                  Date requested
                  <Input
                    type="date"
                    value={purposeForm.dateRequested}
                    disabled={!isEditing}
                    onChange={(e) => setPurposeForm((f) => ({ ...f, dateRequested: e.target.value }))}
                  />
                  {purposeForm.dateRequested && (
                    <span className="text-[11px] text-ink-muted">
                      {formatDate(new Date(purposeForm.dateRequested).toISOString(), "MMMM d, yyyy")}
                    </span>
                  )}
                </label>
                <label className="flex flex-col gap-1 text-xs text-ink-muted">
                  Date issued
                  <Input
                    type="date"
                    value={purposeForm.dateIssued}
                    disabled={!isEditing}
                    onChange={(e) => setPurposeForm((f) => ({ ...f, dateIssued: e.target.value }))}
                  />
                  {purposeForm.dateIssued && (
                    <span className="text-[11px] text-ink-muted">
                      {formatDate(new Date(purposeForm.dateIssued).toISOString(), "MMMM d, yyyy")}
                    </span>
                  )}
                </label>
              </div>
              <Button
                className="mt-2"
                disabled={!isEditing || !purposeForm.purpose.trim()}
                onClick={generateCOEWithPurpose}
              >
                Generate & Log COE
              </Button>
            </div>

            <div className="mt-3 rounded-md border border-border p-3">
              <BoxTitle
                title="COE for Resigned"
                tone="warn"
                subtitle="Generating this sets the employee's Last Day and hides milestone tracking."
              />
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs text-ink-muted">
                  Date requested
                  <Input
                    type="date"
                    value={resignedForm.dateRequested}
                    disabled={!isEditing}
                    onChange={(e) => setResignedForm((f) => ({ ...f, dateRequested: e.target.value }))}
                  />
                  {resignedForm.dateRequested && (
                    <span className="text-[11px] text-ink-muted">
                      {formatDate(new Date(resignedForm.dateRequested).toISOString(), "MMMM d, yyyy")}
                    </span>
                  )}
                </label>
                <label className="flex flex-col gap-1 text-xs text-ink-muted">
                  Separation / Last Day
                  <Input
                    type="date"
                    value={resignedForm.separationDate || (employee.lastDay ? employee.lastDay.slice(0, 10) : "")}
                    disabled={!isEditing}
                    onChange={(e) => setResignedForm((f) => ({ ...f, separationDate: e.target.value }))}
                  />
                  {(resignedForm.separationDate || employee.lastDay) && (
                    <span className="text-[11px] text-ink-muted">
                      {formatDate(
                        resignedForm.separationDate
                          ? new Date(resignedForm.separationDate).toISOString()
                          : employee.lastDay!,
                        "MMMM d, yyyy"
                      )}
                    </span>
                  )}
                </label>
                <label className="flex flex-col gap-1 text-xs text-ink-muted">
                  Date issued
                  <Input
                    type="date"
                    value={resignedForm.dateIssued}
                    disabled={!isEditing}
                    onChange={(e) => setResignedForm((f) => ({ ...f, dateIssued: e.target.value }))}
                  />
                  {resignedForm.dateIssued && (
                    <span className="text-[11px] text-ink-muted">
                      Issued on {formatDate(`${resignedForm.dateIssued}T00:00:00.000Z`, "MMMM d, yyyy")} at Taguig City
                    </span>
                  )}
                </label>
                {employee.probationTermination ? (
                  // Terminated during probation: the COE shows "Reason", taken from the
                  // Termination of Probationary form, not a resignation reason.
                  <div className="flex flex-col gap-1 text-xs text-ink-muted sm:col-span-2">
                    Reason
                    <div className="rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-sm text-ink">
                      <span className="font-semibold text-warn">Termination of Probationary</span>
                      {terminationReasonOf(employee) ? ` – ${terminationReasonOf(employee)}` : ""}
                    </div>
                    <span className="text-[11px]">From the Termination of Probationary form below.</span>
                  </div>
                ) : (
                  <label className="flex flex-col gap-1 text-xs text-ink-muted sm:col-span-2">
                    Resignation Reason
                    <Textarea
                      rows={2}
                      placeholder="e.g. Career growth, relocation, health reasons"
                      value={employee.reasonForLeaving || ""}
                      disabled={!isEditing}
                      onChange={(e) => update(employee.id, { reasonForLeaving: e.target.value })}
                    />
                  </label>
                )}
                <div className="sm:col-span-2">
                  <Checkbox
                    checked={!!employee.resignationLetterCollected}
                    disabled={!isEditing}
                    onChange={(checked) => update(employee.id, { resignationLetterCollected: checked || undefined })}
                    label="Collect Resignation Letter"
                  />
                </div>
              </div>
              <Button className="mt-2" variant="danger" disabled={!isEditing} onClick={generateCOEResigned}>
                Generate & Log COE
              </Button>
            </div>

            <div className="mt-3 rounded-md border border-border p-3">
              <BoxTitle
                title="Termination of Probationary"
                tone="warn"
                subtitle="Generates the Notice of Termination of Probationary Employment (Word). The termination date becomes the employee's Last Day."
              />
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs text-ink-muted">
                  Notice Date
                  <Input
                    type="date"
                    value={terminationNoticeDay}
                    disabled={!isEditing}
                    onChange={(e) => setTerminationForm((f) => ({ ...f, noticeDate: e.target.value }))}
                  />
                  {terminationNoticeDay && (
                    <span className="text-[11px] text-ink-muted">
                      {formatDate(`${terminationNoticeDay}T00:00:00.000Z`, "MMMM d, yyyy")}
                    </span>
                  )}
                </label>
                <label className="flex flex-col gap-1 text-xs text-ink-muted">
                  Termination Date (end effective)
                  <Input
                    type="date"
                    value={terminationEffectiveDay}
                    disabled={!isEditing}
                    onChange={(e) => setTerminationForm((f) => ({ ...f, effectiveDate: e.target.value }))}
                  />
                  {terminationEffectiveDay && (
                    <span className="text-[11px] text-ink-muted">
                      {formatDate(`${terminationEffectiveDay}T00:00:00.000Z`, "MMMM d, yyyy")}
                    </span>
                  )}
                </label>
                <label className="flex flex-col gap-1 text-xs text-ink-muted sm:col-span-2">
                  Reason of Termination
                  <Textarea
                    rows={2}
                    placeholder={
                      sixthMonthNotRegularizedReason(employee, milestoneNotes)
                        ? `From 6th Month notes: ${sixthMonthNotRegularizedReason(employee, milestoneNotes)}`
                        : "e.g. Did not meet the standards for regularization"
                    }
                    value={employee.terminationReason ?? terminationReasonOf(employee)}
                    disabled={!isEditing}
                    onChange={(e) => update(employee.id, { terminationReason: e.target.value })}
                  />
                  <span className="text-[11px] text-ink-muted">
                    Left empty, the reason comes from Milestones → 6th Month → Notes.
                  </span>
                </label>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <Button variant="danger" disabled={!isEditing} onClick={generateProbationTermination}>
                  Generate Notice (Word)
                </Button>
                {employee.probationTermination && (
                  <>
                    <span className="text-xs text-ink-muted">
                      Generated {formatDate(employee.probationTermination.generatedAt, "MMMM d, yyyy")}
                    </span>
                    <button
                      disabled={!isEditing}
                      onClick={clearProbationTermination}
                      className="text-xs text-ink-muted hover:text-warn disabled:opacity-50"
                    >
                      Remove
                    </button>
                  </>
                )}
              </div>
            </div>

            <EmployeeCOERequestsList
              requests={coeRequests.filter(
                (r) => r.employeeName.trim().toLowerCase() === employee.name.trim().toLowerCase()
              )}
              onDateGiven={(req, value) =>
                updateCoeRequest(req.id, { dateGiven: value ? new Date(value).toISOString() : undefined })
              }
              onDateRequested={(req, value) =>
                updateCoeRequest(req.id, { dateRequested: new Date(value).toISOString() })
              }
              onRemove={(id) => {
                const removed = coeRequests.find((r) => r.id === id);
                removeCoeRequest(id);
                if (removed?.category === "endOfEmployment") {
                  const stillHasResignedCOE = coeRequests.some(
                    (r) =>
                      r.id !== id &&
                      r.category === "endOfEmployment" &&
                      r.employeeName.trim().toLowerCase() === employee.name.trim().toLowerCase()
                  );
                  if (!stillHasResignedCOE) {
                    update(employee.id, { lastDay: undefined, resignedStatus: "active" });
                    notify(
                      `${employee.name} — milestone tracking restored (Last Day cleared)`,
                      "updated"
                    );
                  }
                }
              }}
            />
          </div>
        </Card>
        </div>

        <Card>
          <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
            <h2 className="font-display text-lg text-ink">Onboarding Next Steps</h2>
            <div className="flex items-center gap-2">
              <Pill tone={onboardingChecked === onboardingTotal ? "success" : "accent"}>
                {onboardingChecked}/{onboardingTotal} done
              </Pill>
              <Button variant="ghost" onClick={() => setChecklistEditing((o) => !o)}>
                {checklistEditing ? "Done editing" : "Edit checklist"}
              </Button>
              {onboardingCategories.length === 0 && (
                <Button
                  variant="ghost"
                  onClick={() => update(employee.id, { onboardingChecklist: defaultOnboardingChecklist() })}
                >
                  Load default checklist
                </Button>
              )}
            </div>
          </div>

          {/* Four equal columns rather than three, so the set fills one tidy row instead of
              leaving an orphan on a second line. Buttons wrap their label and grow in height
              rather than stretching their column, which is what made the widths uneven. */}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Button
              variant="ghost"
              className={NEXT_STEP_BUTTON}
              onClick={() => exportRequirementsListDocx(employee)}
            >
              Employee 201 Checklist (Word)
            </Button>
            <Button
              variant="ghost"
              className={NEXT_STEP_BUTTON}
              title="The name label for the white long folder — SURNAME, FIRST M. in Arial Bold 28"
              onClick={async () => {
                const bytes = await buildEmployeeNamePdf(employee);
                const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = employeeNameFileName(employee.name);
                document.body.appendChild(a);
                a.click();
                a.remove();
                URL.revokeObjectURL(url);
                notify(`Employee Name label ready for ${employee.name}`, "created");
              }}
            >
              Employee Name
            </Button>
            <Button
              variant="ghost"
              className={NEXT_STEP_BUTTON}
              onClick={() => exportEndorsementLetterDocx(employee)}
            >
              BDO Endorsement Letter (Word)
            </Button>
            <Button
              variant="ghost"
              className={NEXT_STEP_BUTTON}
              disabled={!employee.isReliever || buildingContract}
              title={
                employee.isReliever
                  ? "Fills the Temporary Employment Contract from this reliever engagement"
                  : "Only for employees marked as a reliever"
              }
              onClick={async () => {
                setBuildingContract(true);
                try {
                  // A PDF template is filled here and downloaded as PDF; with no PDF on
                  // file it falls back to the Word template, which produces a .docx.
                  if (relieverTemplate) {
                    const result = await buildRelieverContractPdf(relieverTemplate.dataUrl, employee);
                    const blob = new Blob([new Uint8Array(result.bytes)], { type: "application/pdf" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = relieverContractFileName(employee.name);
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    URL.revokeObjectURL(url);
                    notify(
                      result.missing.length
                        ? `Downloaded, but these placeholders were not found in the template: ${result.missing.join(", ")}`
                        : `Temporary Contract ready for ${employee.name}`,
                      result.missing.length ? "warn" : "created"
                    );
                  } else {
                    const result = await exportRelieverContractDocx(employee);
                    if (result.found !== result.expected) {
                      notify(
                        `Downloaded, but the template has ${result.found} highlighted fields and this contract expects ${result.expected}.`,
                        "warn"
                      );
                    } else {
                      notify(`Temporary Contract ready for ${employee.name}`, "created");
                    }
                  }
                } catch (err) {
                  notify(
                    `Could not build the contract: ${err instanceof Error ? err.message : "Unknown error"}`,
                    "warn"
                  );
                } finally {
                  setBuildingContract(false);
                }
              }}
            >
              {buildingContract ? "Building…" : "Temporary Contract"}
            </Button>
            <Button
              variant="ghost"
              className={NEXT_STEP_BUTTON}
              onClick={() => exportContractOfEmploymentDocx(employee)}
            >
              Contract of Employment (Word)
            </Button>
            <Button
              variant="ghost"
              className={NEXT_STEP_BUTTON}
              title="Printable slip with Full Name, Position, Department, Client, Immediate Supervisor, Applicant Type and Hired/Onboarding Date, to cut out"
              onClick={() =>
                exportEmployeeInfoSlipDocx(employee, { client: (employee.client || "").trim() || teamClient })
              }
            >
              Employee Info Slip (Word)
            </Button>
          </div>

          {employee.isReliever && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-border bg-background px-3 py-2">
              {/* The label takes the room that is left and the button keeps its size, so
                  the two sit on one line and the button lines up with the row's edge. */}
              <span className="min-w-0 flex-1 text-xs leading-snug text-ink-muted">
                {relieverTemplate
                  ? `Reliever Contract template: ${relieverTemplate.fileName}`
                  : "No Reliever Contract template uploaded yet — upload the blank PDF form."}
              </span>
              <FileButton
                accept=".pdf"
                onFile={async (file) => {
                  if (file.size > 8 * 1024 * 1024) {
                    notify("That file is over 8MB — save a lighter PDF and try again.", "warn");
                    return;
                  }
                  const dataUrl = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(String(reader.result));
                    reader.onerror = () => reject(new Error("read failed"));
                    reader.readAsDataURL(file);
                  });
                  setRelieverTemplates([
                    { id: "template", dataUrl, fileName: file.name, uploadedAt: todayISO() },
                  ]);
                  notify(`Reliever Contract template saved (${file.name})`, "created");
                }}
              >
                {relieverTemplate ? "Replace template" : "Upload template"}
              </FileButton>
            </div>
          )}

          <div className="mt-4 flex flex-col gap-5">
            {onboardingCategories.length === 0 && (
              <p className="rounded-md border border-dashed border-border p-4 text-center text-sm text-ink-muted">
                Nothing added yet. Click &quot;Edit checklist&quot; to add your own sections and items.
              </p>
            )}

            {onboardingCategories.map((cat) => (
              <div key={cat.id} className="rounded-md border border-border p-3">
                <div className="mb-2 flex items-center justify-between gap-2 border-b border-border pb-2">
                  {checklistEditing ? (
                    <Input
                      className="flex-1"
                      value={cat.title}
                      disabled={!isEditing}
                      onChange={(e) => setCategoryTitle(cat.id, e.target.value)}
                    />
                  ) : (
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-accent">
                      {cat.title}
                    </h3>
                  )}
                  {checklistEditing && (
                    <button
                      type="button"
                      onClick={() => removeCategory(cat.id)}
                      className="shrink-0 text-xs text-warn hover:underline"
                    >
                      Remove section
                    </button>
                  )}
                </div>

                <div className="flex flex-col gap-0.5">
                  {cat.items.length === 0 && !checklistEditing && (
                    <p className="text-xs text-ink-muted">No items yet.</p>
                  )}
                  {cat.items.map((item) => (
                    <div
                      key={item.id}
                      draggable={checklistEditing && isEditing}
                      onDragStart={() => setDraggedItemId(item.id)}
                      onDragOver={(e) => {
                        if (!checklistEditing) return;
                        e.preventDefault();
                        setDragOverItemId(item.id);
                      }}
                      onDragLeave={() => setDragOverItemId((cur) => (cur === item.id ? null : cur))}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (draggedItemId) reorderItem(cat.id, draggedItemId, item.id);
                        setDraggedItemId(null);
                        setDragOverItemId(null);
                      }}
                      onDragEnd={() => {
                        setDraggedItemId(null);
                        setDragOverItemId(null);
                      }}
                      className={`flex items-center justify-between gap-2 rounded-md transition-colors ${
                        checklistEditing ? "cursor-move" : ""
                      } ${
                        dragOverItemId === item.id && draggedItemId && draggedItemId !== item.id
                          ? "bg-accent-soft"
                          : ""
                      } ${draggedItemId === item.id ? "opacity-40" : ""}`}
                    >
                      {checklistEditing ? (
                        <>
                          <span className="shrink-0 select-none text-ink-muted" aria-hidden="true">
                            ⠿
                          </span>
                          <Checkbox
                            checked={item.checked}
                            disabled={!isEditing}
                            onChange={(c) => toggleItem(cat.id, item.id, c)}
                            label=""
                          />
                          <Input
                            className="flex-1"
                            value={item.label}
                            disabled={!isEditing}
                            onChange={(e) => setItemLabel(cat.id, item.id, e.target.value)}
                          />
                          <button
                            type="button"
                            onClick={() => removeItem(cat.id, item.id)}
                            className="shrink-0 text-xs text-warn hover:underline"
                          >
                            Remove
                          </button>
                        </>
                      ) : (
                        <Checkbox
                          checked={item.checked}
                          disabled={!isEditing}
                          onChange={(c) => toggleItem(cat.id, item.id, c)}
                          label={item.label}
                        />
                      )}
                    </div>
                  ))}
                </div>

                {checklistEditing && (
                  <div className="mt-3 flex items-center gap-2">
                    <Input
                      placeholder="Add item"
                      value={newItemLabels[cat.id] || ""}
                      onChange={(e) =>
                        setNewItemLabels((prev) => ({ ...prev, [cat.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") addItem(cat.id);
                      }}
                    />
                    <Button variant="ghost" onClick={() => addItem(cat.id)}>
                      Add
                    </Button>
                  </div>
                )}
              </div>
            ))}

            {checklistEditing && (
              <div className="flex items-center gap-2 rounded-md border border-dashed border-border p-3">
                <Input
                  placeholder="New section title, e.g. Docs & Filing"
                  value={newCategoryTitle}
                  onChange={(e) => setNewCategoryTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") addCategory();
                  }}
                />
                <Button variant="ghost" onClick={addCategory}>
                  + Add section
                </Button>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

function EmployeeCOERequestsList({
  requests,
  onDateGiven,
  onDateRequested,
  onRemove,
}: {
  requests: COERequest[];
  onDateGiven: (req: COERequest, value: string) => void;
  onDateRequested: (req: COERequest, value: string) => void;
  onRemove: (id: string) => void;
}) {
  if (requests.length === 0) {
    return (
      <p className="mt-3 text-xs text-ink-muted">No COE requests logged for this employee yet.</p>
    );
  }
  const sorted = [...requests].sort((a, b) => (a.dateRequested < b.dateRequested ? 1 : -1));
  return (
    <>
    <p className="mt-3 text-sm font-medium text-ink">Total COE Requests: {requests.length}</p>
    <div className="mt-2 overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[600px] text-left text-sm">
        <thead>
          <tr className="bg-background text-xs uppercase tracking-wide text-ink-muted">
            <th className="px-3 py-2">Type</th>
            <th className="px-3 py-2">Purpose</th>
            <th className="px-3 py-2">Date Requested</th>
            <th className="px-3 py-2">Date COE Given</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((req) => (
            <tr key={req.id} className="border-t border-border">
              <td className="px-3 py-2 text-ink">
                {req.category === "endOfEmployment" ? "COE for Resigned" : "COE with Purpose"}
              </td>
              <td className="px-3 py-2 text-ink-muted">{req.purpose || "—"}</td>
              <td className="px-3 py-2">
                <div className="flex flex-col gap-0.5">
                  <Input
                    type="date"
                    value={req.dateRequested.slice(0, 10)}
                    onChange={(e) => onDateRequested(req, e.target.value)}
                    className="min-w-[150px]"
                  />
                  <span className="text-[11px] text-ink-muted">
                    {formatDate(req.dateRequested, "MMMM d, yyyy")}
                  </span>
                </div>
              </td>
              <td className="px-3 py-2">
                <div className="flex flex-col gap-0.5">
                  <Input
                    type="date"
                    value={req.dateGiven ? req.dateGiven.slice(0, 10) : ""}
                    onChange={(e) => onDateGiven(req, e.target.value)}
                    className="min-w-[150px]"
                  />
                  {req.dateGiven && (
                    <span className="text-[11px] text-ink-muted">
                      {formatDate(req.dateGiven, "MMMM d, yyyy")}
                    </span>
                  )}
                </div>
              </td>
              <td className="px-3 py-2">
                <button onClick={() => onRemove(req.id)} className="text-xs text-ink-muted hover:text-warn">
                  Delete
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

/**
 * The salary the 6th-month regularization produces, and what it replaced.
 *
 * The figures are computed from the contract's increase percentage rather than typed, so
 * the letter and the record cannot disagree — but applying them to the record stays a
 * deliberate act, because a raise has a date and someone has to decide it has arrived.
 * Ticking the box writes them and files what they replaced; clearing it puts the old ones
 * back. Either way both amounts are still editable by hand up in Compensation, for the
 * case the calculation is not what was actually agreed.
 */
function RegularizationSalary({
  employee,
  isEditing,
  onApply,
  onRevert,
}: {
  employee: Employee;
  isEditing: boolean;
  onApply: () => void;
  onRevert: () => void;
}) {
  const history = employee.salaryHistory || [];
  const applied = history.find((h) => h.reason === REGULARIZATION_REASON) || null;
  // Once applied, the record already holds the new figures, so recomputing from them would
  // compound the raise. The entry is the source of truth from then on.
  const raise = applied ? null : regularizationIncrease(employee);
  // The very figures the W/Increase letter prints.
  const figures = regularizationFigures(employee);
  const peso = (value?: string) => `₱${value || "0.00"}`;

  return (
    <div className="mt-4 border-t border-border pt-4">
      <h3 className="text-sm font-semibold text-ink">Regularization salary increase</h3>

      {!raise && !applied && (
        <p className="mt-2 text-xs text-ink-muted">
          Set the <span className="text-ink">Increase %</span> on the 6th Month row above, with the{" "}
          <span className="text-ink">Total Monthly Gross Compensation</span> filled in under
          Compensation, and the new salary is worked out here.
        </p>
      )}

      {figures && (
        <div className="mt-3 overflow-x-auto rounded-xl border border-border">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-background px-3 py-2 text-sm">
            <span className="text-ink-muted">Regularization increase</span>
            <span className="font-semibold text-ink">
              {figures.percent ? `${figures.percent}%` : "—"}
              {figures.increaseAmount && (
                <span className="ml-2 font-normal text-success">(+₱{figures.increaseAmount} on the basic salary)</span>
              )}
            </span>
          </div>
          <table className="w-full min-w-[520px] border-collapse text-sm">
            <thead>
              <tr className="bg-emerald-100 text-[11px] font-bold uppercase tracking-wider text-ink dark:bg-emerald-900/40">
                <th className="border border-border px-3 py-2 text-center">Description</th>
                <th className="w-1/4 border border-border px-3 py-2 text-center">Previous Salary</th>
                <th className="w-1/4 border border-border px-3 py-2 text-center">New Salary</th>
              </tr>
            </thead>
            <tbody>
              <tr className="bg-emerald-50 dark:bg-emerald-900/20">
                <td className="border border-border px-3 py-2 text-ink">Basic Salary</td>
                <td className="border border-border px-3 py-2 text-right tabular-nums text-ink">{peso(figures.previousBasic)}</td>
                <td className="border border-border px-3 py-2 text-right font-semibold tabular-nums text-ink">
                  {peso(figures.newBasic)}
                </td>
              </tr>
              {FIXED_ALLOWANCE_LINES.map((line) => (
                <tr key={line.label}>
                  <td className="border border-border px-3 py-2 text-ink-muted">{line.label}</td>
                  <td className="border border-border px-3 py-2 text-right tabular-nums text-ink-muted">₱{line.amount}</td>
                  <td className="border border-border px-3 py-2 text-right tabular-nums text-ink-muted">₱{line.amount}</td>
                </tr>
              ))}
              <tr className="bg-emerald-50 font-bold dark:bg-emerald-900/20">
                <td className="border border-border px-3 py-2 text-ink">Total Monthly Gross Salary</td>
                <td className="border border-border px-3 py-2 text-right tabular-nums text-ink">{peso(figures.previousGross)}</td>
                <td className="border border-border px-3 py-2 text-right tabular-nums text-accent">{peso(figures.newGross)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {(raise || applied) && (
        <div className="mt-3">
          <Checkbox
            checked={!!applied}
            disabled={!isEditing}
            onChange={(next) => (next ? onApply() : onRevert())}
            label="Apply this to the employee's salary on record"
          />
          <p className="mt-1 pl-6 text-[11px] text-ink-muted">
            {applied
              ? `Applied ${formatDate(applied.appliedAt, "MMMM d, yyyy")}. Clearing this restores ${peso(
                  applied.previousBasicSalary
                )} / ${peso(applied.previousTotalMonthlyGrossCompensation)}.`
              : `The letter prints these figures either way — this replaces the amounts under Compensation as well. Basic is the new gross less the ₱${formatAmount(
                  FIXED_MONTHLY_ALLOWANCES
                )} of fixed allowances.`}
          </p>
        </div>
      )}

      {history.length > 0 && (
        <div className="mt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
            Salary history
          </h4>
          <ul className="mt-2 flex flex-col gap-2">
            {[...history].reverse().map((h) => (
              <li key={h.id} className="rounded-md bg-background px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-ink">{h.reason}</span>
                  <span className="text-ink-muted">{formatDate(h.appliedAt, "MMMM d, yyyy")}</span>
                </div>
                <p className="mt-1 text-ink-muted">
                  Basic {peso(h.previousBasicSalary)} → <span className="text-ink">{peso(h.newBasicSalary)}</span>
                  {" · "}
                  Gross {peso(h.previousTotalMonthlyGrossCompensation)} →{" "}
                  <span className="text-ink">{peso(h.newTotalMonthlyGrossCompensation)}</span>
                  {h.increasePercent ? ` · ${h.increasePercent}%` : ""}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
