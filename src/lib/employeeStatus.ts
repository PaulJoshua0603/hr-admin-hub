import type { COERequest, Employee, MilestoneNote } from "@/types";
import { NOT_REGULARIZED } from "@/lib/milestoneNotes";

/**
 * One definition of "who counts as what", shared by the Employees count cards, the
 * Active/Resigned view under Advanced Filtering, and the Excel exports. These used to
 * be worked out separately in each place, which is how the same staff could total 278
 * on one screen and something else on another.
 */
export type EmployeeStatus = "active" | "newHire" | "resigned";

function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Rows on file that are not people: the `admin` system account and placeholder records
 * left behind by test imports, such as "Bbb Vvv Rrr". They arrive through the same
 * spreadsheet as everyone else, and counting them is why Current Employees has read one
 * or two above the figure on the HR export.
 *
 * The rules are deliberately narrow, because wrongly excluding a real employee is far
 * worse than counting a stray row:
 *
 *  - the admin account is matched on its reserved Employee ID of 0, or on a name that is
 *    *exactly* "admin"/"admin admin" — never on the word appearing inside a real name;
 *  - a placeholder is a name whose every part is one letter repeated. Imports store names
 *    as "First M. Last", so the middle initial is skipped when judging — the test row
 *    reaches the store as "Rrr V. Bbb", and requiring *every* part to be repeated letters
 *    would let that single "V." keep it in the headcount.
 *
 * Short real surnames — Ng, Uy, Go, Sy, To, Lo — are made of different letters and are
 * unaffected, and a real name needs only one ordinary part to be kept.
 */
export function isNonEmployeeRecord(e: Employee): boolean {
  const name = (e.name || "").trim();
  if (!name) return true; // a row with nobody's name on it is not a headcount

  const lower = name.toLowerCase();
  if (lower === "admin" || lower === "admin admin") return true;
  if ((e.companyIdNumber || "").trim() === "0") return true;

  // Initials carry no evidence either way, so they are set aside rather than counted
  // as ordinary parts.
  const words = name
    .split(/\s+/)
    .map((part) => part.replace(/[^\p{L}]/gu, "").toLowerCase())
    .filter((letters) => letters.length > 1);

  return words.length > 0 && words.every((letters) => /^(.)\1+$/u.test(letters));
}

/** The roster as a headcount: everyone on file who is an actual employee. */
export function countableEmployees(employees: Employee[]): Employee[] {
  return employees.filter((e) => !isNonEmployeeRecord(e));
}

/**
 * Employees named on a COE for Resigned, keyed by name with the earliest request date.
 * Anyone who also has a COE with Purpose is left out — a purpose COE is issued to
 * someone still employed, so it keeps them off the resigned list.
 */
/** Today in this computer's time zone, as "2026-11-25". */
function todayKey(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Whether a Separation / Last Day has come. The employee moves to Resigned on that day
 * itself: last day November 27 → current through November 26, resigned from November 27.
 */
export function lastDayArrived(lastDay: string, now: Date = new Date()): boolean {
  return lastDay.slice(0, 10) <= todayKey(now);
}

/**
 * Left the company as of today, for screens that only have the employee record: a Last
 * Day that has arrived, or marked resigned with no date at all. A future Last Day keeps
 * them current.
 */
export function hasLeft(e: Pick<Employee, "lastDay" | "resignedStatus">, now: Date = new Date()): boolean {
  if (e.lastDay) return lastDayArrived(e.lastDay, now);
  return e.resignedStatus === "resigned";
}

export function resignedCoeIndex(coeRequests: COERequest[]): Map<string, string> {
  const withPurpose = new Set(
    coeRequests.filter((r) => r.category !== "endOfEmployment").map((r) => nameKey(r.employeeName))
  );
  const index = new Map<string, string>();
  coeRequests
    .filter((r) => r.category === "endOfEmployment")
    .forEach((r) => {
      const key = nameKey(r.employeeName);
      if (withPurpose.has(key)) return;
      const existing = index.get(key);
      if (!existing || r.dateRequested < existing) index.set(key, r.dateRequested);
    });
  return index;
}

/** Filled into Resignation Reason when a Notice of Termination of Probationary is generated. */
export const PROBATION_TERMINATION_REASON = "Termination of Probationary Employment";

/** The 6th Month "Not Regularized" reason recorded under Milestones, or "". */
export function sixthMonthNotRegularizedReason(e: Pick<Employee, "id">, notes: MilestoneNote[]): string {
  const n = notes.find((m) => m.employeeId === e.id && m.milestoneType === "sixth");
  return n?.note === NOT_REGULARIZED ? (n.reason || "").trim() : "";
}

/**
 * Reason for a probationary termination: what was typed as the Reason for Resignation,
 * otherwise the 6th Month notes (the Not Regularized reason, else the status itself).
 */
export function probationTerminationReason(e: Employee, notes: MilestoneNote[]): string {
  const typed = terminationReasonOf(e);
  if (typed) return typed;
  const fromSixth = sixthMonthNotRegularizedReason(e, notes);
  if (fromSixth) return fromSixth;
  return notes.find((m) => m.employeeId === e.id && m.milestoneType === "sixth")?.note || "";
}

/** How someone left: terminated during probation, or resigned. */
export const SEPARATION_TERMINATION = "Termination of Probationary";
export function separationType(e: Employee): "Termination of Probationary" | "Resigned" {
  return e.probationTermination ? SEPARATION_TERMINATION : "Resigned";
}

/**
 * The Reason of Termination saved on the employee. Older records kept it in the
 * resignation reason field, so that is read when it isn't the generic placeholder.
 */
export function terminationReasonOf(e: Employee): string {
  const own = (e.terminationReason || "").trim();
  if (own) return own;
  const legacy = e.probationTermination ? (e.reasonForLeaving || "").trim() : "";
  return legacy && legacy !== PROBATION_TERMINATION_REASON ? legacy : "";
}

/** The reason shown against a reliever whose engagement has run its course. */
export const RELIEVER_CONTRACT_ENDED_REASON = "End of Contract (Reliever)";

/**
 * A reliever taken on into the company. They stay marked as a reliever (that history is
 * kept) and the absorption date is stored on its own, so their onboarding date and the
 * 3rd Month / 6th Month / 1 Year milestones counted from it never move.
 */
export function isAbsorbed(e: Employee): boolean {
  return !!e.isReliever && !!e.relieverAbsorbedDate;
}

/** A reliever still on their temporary engagement — not yet absorbed. */
export function isTemporaryReliever(e: Employee): boolean {
  return !!e.isReliever && !e.relieverAbsorbedDate;
}

/** "Temporary Reliever", "Absorbed", or "" for everyone else — the tag shown by their name. */
export function relieverTag(e: Employee): "" | "Temporary Reliever" | "Absorbed" {
  return isAbsorbed(e) ? "Absorbed" : isTemporaryReliever(e) ? "Temporary Reliever" : "";
}

/**
 * The day a reliever's contract ran out, if that day has passed.
 *
 * A reliever engagement ends on a date agreed up front, and nobody files a resignation
 * for it — so without this the contract would lapse and the employee would stay in the
 * headcount indefinitely. The date has to be in the past: an engagement ending next month
 * is a current employee with a known end date, which is what the Reliever Contract
 * milestone list is for.
 */
export function relieverContractEnded(e: Employee, now: Date = new Date()): string | null {
  // An absorbed reliever stays on past the old contract end: it no longer ends anything.
  if (!isTemporaryReliever(e) || !e.relieverEndDate) return null;
  const end = new Date(e.relieverEndDate);
  if (Number.isNaN(end.getTime())) return null;
  return end.getTime() <= now.getTime() ? e.relieverEndDate : null;
}

/**
 * Separation date, or null when the employee has not resigned. An empty string means
 * resigned with no date on record — never their date added, which is not a last day.
 */
export function separationDate(
  e: Employee,
  coeIndex: Map<string, string>,
  now: Date = new Date()
): string | null {
  // A Separation / Last Day still ahead means they are current until that day arrives.
  if (e.lastDay) return lastDayArrived(e.lastDay, now) ? e.lastDay : null;
  const fromCoe = coeIndex.get(nameKey(e.name));
  // A COE for Resigned dated before a rehire belongs to the earlier employment.
  const beforeRehire = !!e.rehire && !!fromCoe && fromCoe.slice(0, 10) < e.rehire.rehireDate.slice(0, 10);
  if (fromCoe && !beforeRehire) return fromCoe;
  if (e.resignedStatus === "resigned") return "";
  // Checked after the explicit records above, so a last day entered by hand still wins.
  return relieverContractEnded(e, now);
}

/**
 * Why someone left, for the Resigned list.
 *
 * A reliever is the one case the system can answer by itself: no one records a reason
 * because the contract simply reached the date it was written to reach.
 */
export function separationReason(
  e: Employee,
  coeIndex: Map<string, string>,
  now: Date = new Date()
): string {
  // Terminated during probation: not a resignation, so its own label and reason.
  if (e.probationTermination) {
    const reason = terminationReasonOf(e);
    return reason ? `${SEPARATION_TERMINATION} – ${reason}` : SEPARATION_TERMINATION;
  }
  if (e.reasonForLeaving?.trim()) return e.reasonForLeaving.trim();
  if (!e.lastDay && !coeIndex.get(nameKey(e.name)) && relieverContractEnded(e, now)) {
    return RELIEVER_CONTRACT_ENDED_REASON;
  }
  return "";
}

/**
 * A new hire whose onboarding date is still ahead of them — hired on paper, but not yet
 * started, so they are counted separately from current staff.
 */
export function isAwaitingOnboarding(e: Employee, now: Date = new Date()): boolean {
  if (!e.dateHired) return false;
  const start = new Date(e.dateHired);
  if (Number.isNaN(start.getTime())) return false;
  return start.getTime() > now.getTime();
}

export function classifyEmployee(
  e: Employee,
  coeIndex: Map<string, string>,
  now: Date = new Date()
): EmployeeStatus {
  if (separationDate(e, coeIndex, now) !== null) return "resigned";
  if (isAwaitingOnboarding(e, now)) return "newHire";
  return "active";
}

/**
 * Splits the roster once so every count on a screen comes from the same pass. System and
 * placeholder rows are set aside rather than sorted into a bucket, and returned as
 * `excluded` so a screen can say how many it left out instead of silently disagreeing
 * with the number of records on file.
 */
/**
 * The employment a rehired employee left, as its own record for the Resigned list:
 * previous position, hire date and last day. Its id ends in "~previous" so it never
 * collides with the current record; links strip that suffix.
 */
export function previousEmploymentRecord(e: Employee): Employee | null {
  const r = e.rehire;
  if (!r) return null;
  return {
    ...e,
    id: `${e.id}~previous`,
    position: r.previousPosition,
    dateHired: r.previousDateHired,
    lastDay: r.previousLastDay,
    resignedStatus: "resigned",
    reasonForLeaving: r.previousReasonForLeaving,
    rehire: undefined,
  };
}

export function groupEmployees(
  employees: Employee[],
  coeRequests: COERequest[],
  now: Date = new Date()
): {
  active: Employee[];
  newHires: Employee[];
  resigned: Employee[];
  excluded: Employee[];
  coeIndex: Map<string, string>;
} {
  const coeIndex = resignedCoeIndex(coeRequests);
  const active: Employee[] = [];
  const newHires: Employee[] = [];
  const resigned: Employee[] = [];
  const excluded: Employee[] = [];
  employees.forEach((e) => {
    if (isNonEmployeeRecord(e)) {
      excluded.push(e);
      return;
    }
    const status = classifyEmployee(e, coeIndex, now);
    if (status === "resigned") resigned.push(e);
    else if (status === "newHire") newHires.push(e);
    else active.push(e);
    // A rehired employee is current now, and their earlier employment stays under Resigned.
    const previous = previousEmploymentRecord(e);
    if (previous) resigned.push(previous);
  });
  return { active, newHires, resigned, excluded, coeIndex };
}
