import { v4 as uuidV4 } from "uuid";

export type Task = {
  id: string;
  title: string;
  notes?: string;
  createdAt: string; // ISO timestamp the record was first created (system, not shown)
  inputDate: string; // ISO date, user-editable, backdatable — shown as the task's display date
  deadline?: string; // ISO date, undefined = no deadline
  dateNeeded?: string; // ISO date, undefined = not set — when the task is actually needed by
  recurrence?: RecurrenceLabel; // e.g. "Every Monday" - display only
  recurrenceAt?: string; // ISO datetime, used when recurrence === "custom"
  accomplished: boolean;
  accomplishedAt?: string;
};

export type RecurrenceLabel =
  | "none"
  | "daily"
  | "weekly"
  | "monthly"
  | "yearly"
  | "custom";

// Reminders are a single, continuously-editable notepad rather than discrete
// items. Stored as one record (id: "note") with an in-app undo history.
export const REMINDER_NOTE_ID = "note";

export type ReminderNote = {
  id: string;
  content: string;
  updatedAt: string;
};

export type RequirementKey =
  | "listOfRequirements"
  | "preEmploymentMedical";

export type RequirementStatus = "pending" | "complete" | "lacking" | "withdrawApplication";

export const REQUIREMENT_STATUS_LABELS: Record<RequirementStatus, string> = {
  pending: "Not Yet Submitted",
  complete: "Complete",
  lacking: "Lacking",
  withdrawApplication: "Withdraw Application",
};

export type PreEmploymentChecklistKey =
  | "bdoForm"
  | "employmentContractCopy"
  | "jobOfferCopy"
  | "applicationForm"
  | "companyIdForm"
  | "philhealthForm"
  | "resume"
  | "diploma"
  | "coe"
  | "sssId"
  | "tinId"
  | "philhealthId"
  | "pagibigId"
  | "photos2x2"
  | "photos1x1"
  | "bir2316"
  | "nbi"
  | "birthCertificate"
  | "marriageCertificate";

export const PRE_EMPLOYMENT_CHECKLIST_LABELS: Record<PreEmploymentChecklistKey, string> = {
  bdoForm: "1 Copy of BDO Form",
  employmentContractCopy: "2 Copies of Employment Contract",
  jobOfferCopy: "1 Copy of Job Offer",
  applicationForm: "1 Copy of Employee Application Form (Form Attached)",
  companyIdForm: "1 Original Copy of Request for Company ID (Form Attached)",
  philhealthForm: "1 Original Copy of PhilHealth Form (Form Attached)",
  resume: "1 Copy of Updated Resume",
  diploma: "1 Photocopy of Diploma",
  coe: "Photocopy of Certificate(s) of Employment (COE from previous work)",
  sssId: "1 Copy of Colored SSS ID or E1",
  tinId: "1 Copy of Colored TIN ID",
  philhealthId: "1 Copy of Colored PhilHealth ID (PMRF Form)",
  pagibigId: "1 Copy of Colored Pag-IBIG (HMDF ID)",
  photos2x2: "2 Pcs. 2x2 Colored Pictures (White Background)",
  photos1x1: "2 Pcs. 1x1 Colored Pictures (White Background)",
  bir2316: "1 Photocopy of BIR Form 2316 (Year 2026) - Can be to follow",
  nbi: "1 Original Copy of NBI Clearance",
  birthCertificate: "2 Photocopies of Birth Certificate",
  marriageCertificate: "1 Photocopy of Marriage Certificate (if applicable)",
};

export function emptyPreEmploymentChecklist(): Record<PreEmploymentChecklistKey, boolean> {
  return {
    bdoForm: false,
    employmentContractCopy: false,
    jobOfferCopy: false,
    applicationForm: false,
    companyIdForm: false,
    philhealthForm: false,
    resume: false,
    diploma: false,
    coe: false,
    sssId: false,
    tinId: false,
    philhealthId: false,
    pagibigId: false,
    photos2x2: false,
    photos1x1: false,
    bir2316: false,
    nbi: false,
    birthCertificate: false,
    marriageCertificate: false,
  };
}

export type MedicalExamChecklistKey =
  | "urinalysis"
  | "chestXray"
  | "cbc"
  | "fecalysis"
  | "physicalExamination";

export const MEDICAL_EXAM_CHECKLIST_LABELS: Record<MedicalExamChecklistKey, string> = {
  urinalysis: "Urinalysis",
  chestXray: "Chest X-ray",
  cbc: "CBC",
  fecalysis: "Fecalysis",
  physicalExamination: "Physical Examination",
};

export function emptyMedicalExamChecklist(): Record<MedicalExamChecklistKey, boolean> {
  return {
    urinalysis: false,
    chestXray: false,
    cbc: false,
    fecalysis: false,
    physicalExamination: false,
  };
}

export type OnboardingNextStepKey =
  | "printRequirementsList"
  | "collectOriginalNbiMedical"
  | "scanSaveSharedFolder"
  | "printFolderName"
  | "fileInCabinet"
  | "prepareJobOffer"
  | "employmentContract"
  | "bdoForms"
  | "encodeInSprout"
  | "prepareHmoForm"
  | "preparePhilhealthEr2"
  | "prepareOrientationPpt"
  | "prepareVisitorPass"
  | "prepareIdWithLace"
  | "prepareOfficeSupplies";

export const ONBOARDING_NEXT_STEPS_LABELS: Record<OnboardingNextStepKey, string> = {
  printRequirementsList: "Print requirements list",
  collectOriginalNbiMedical: "Collect original NBI/Medical",
  scanSaveSharedFolder: "Scan/save to shared folder",
  printFolderName: "Print folder name",
  fileInCabinet: "File in cabinet (new employees on top, old below)",
  prepareJobOffer: "Prepare Job Offer",
  employmentContract: "Employment Contract (2 copies)",
  bdoForms: "BDO Forms (needs Finance signature)",
  encodeInSprout: "Encode in Sprout",
  prepareHmoForm: "Prepare HMO form/number",
  preparePhilhealthEr2: "Prepare PhilHealth ER2 (endorse to messenger: Dennis, Aljon, or Con)",
  prepareOrientationPpt: "Prepare Orientation PPT",
  prepareVisitorPass: "Visitor Pass",
  prepareIdWithLace: "ID with lace",
  prepareOfficeSupplies: "Office supplies (notebook, correction tape, red/blue/black pens)",
};

export const ONBOARDING_NEXT_STEPS_CATEGORIES: {
  category: string;
  keys: OnboardingNextStepKey[];
}[] = [
  {
    category: "Docs & Filing",
    keys: [
      "printRequirementsList",
      "collectOriginalNbiMedical",
      "scanSaveSharedFolder",
      "printFolderName",
      "fileInCabinet",
    ],
  },
  {
    category: "Contracts & Finance",
    keys: ["prepareJobOffer", "employmentContract", "bdoForms"],
  },
  {
    category: "Systems & Benefits",
    keys: ["encodeInSprout", "prepareHmoForm", "preparePhilhealthEr2"],
  },
  {
    category: "Orientation & Kit",
    keys: [
      "prepareOrientationPpt",
      "prepareVisitorPass",
      "prepareIdWithLace",
      "prepareOfficeSupplies",
    ],
  },
];

export function emptyOnboardingNextSteps(): Record<OnboardingNextStepKey, boolean> {
  return {
    printRequirementsList: false,
    collectOriginalNbiMedical: false,
    scanSaveSharedFolder: false,
    printFolderName: false,
    fileInCabinet: false,
    prepareJobOffer: false,
    employmentContract: false,
    bdoForms: false,
    encodeInSprout: false,
    prepareHmoForm: false,
    preparePhilhealthEr2: false,
    prepareOrientationPpt: false,
    prepareVisitorPass: false,
    prepareIdWithLace: false,
    prepareOfficeSupplies: false,
  };
}

export type CalendarEvent = {
  id: string;
  title: string;
  date: string; // ISO date (yyyy-MM-dd based)
  time?: string; // HH:mm, optional
  sourceNote?: string; // if created from a Reminders note, the note excerpt
  createdAt: string;
};

export type ActivityRow = {
  id: string;
  activity: string;
  category: string;
  hours: number;
};

export type ChallengeRow = {
  id: string;
  challenge: string;
  solution: string;
};

export type ReportImage = {
  id: string;
  path: string; // path within the "files" storage bucket
  name: string;
};

export type ActivityReport = {
  id: string;
  period: "daily" | "weekly";
  date: string; // ISO date this report covers (or week-start date)
  preparedBy: string;
  preparedByPosition?: string;
  summary: string; // rich text HTML - narrative summary
  activities: ActivityRow[];
  challenges: ChallengeRow[];
  actionPlan: string; // rich text HTML - next week's tasks / planned implementations
  images: ReportImage[];
  createdAt: string;
};


export type ResignedStatus = "active" | "resigned";

export const RESIGNED_STATUS_LABELS: Record<ResignedStatus, string> = {
  active: "Active",
  resigned: "Resigned",
};

export type MilestoneNote = {
  id: string; // `${employeeId}-${milestoneType}` composite key
  employeeId: string;
  milestoneType:
    | "birthday"
    | "relieverEnd"
    | "third"
    | "sixth"
    | "oneYear"
    | "twoYears"
    | "threeYears"
    | "milestonesDate"
    | "wIncrease"
    | "pictures";
  note: string;
  /** Why, when the 6th-month note is "Not Regularized". */
  reason?: string;
  /** 6th Month's Concern: notes from the 6th-month discussion with the employee. */
  concern?: string;
};

export type ER2ReportRow = {
  id: string;
  employeeName: string;
  position: string;
  department: string;
  dateCreated: string;
};

export type RegularizationReportRow = {
  id: string;
  employeeName: string;
  position: string;
  department: string;
  dateOfRegularization: string;
  dateCreated: string;
};

export type EventReportRow = {
  id: string;
  eventName: string;
  date: string;
  /** Start time — still called `time` because rows were saved under that name before end times existed. */
  time: string;
  endTime?: string;
  location: string;
  /** Unset until someone says how the event went; never assumed either way. */
  status?: EventStatus;
};

export type EventStatus = "done" | "cancelled";

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  done: "Done",
  cancelled: "Cancelled",
};

export type PlanReportRow = {
  id: string;
  plan: string;
  startDate: string;
  endDate: string;
};

export type CustomReportTable = {
  id: string;
  title: string;
  columns: string[];
  rows: Record<string, string>[];
};

export type COECategory = "withPurpose" | "endOfEmployment";



export type COERequest = {
  id: string;
  category: COECategory;
  employeeName: string;
  position: string;
  department: string;
  /** Falls back to the employee record's email when this is empty. */
  email?: string;
  purpose: string;
  dateRequested: string; // ISO date
  dateGiven?: string; // ISO date
};

export type OnboardingChecklistItem = {
  id: string;
  label: string;
  checked: boolean;
};

export type OnboardingChecklistCategory = {
  id: string;
  title: string;
  items: OnboardingChecklistItem[];
};

export const DEFAULT_NOTES_TASK_LIST_ITEMS: string[] = [
  "Send List of Requirements.",
  "Print List of Requirements (Application Form & ID Form) – 2 colored copies each, using the custom format.",
  "Print Job Offer and PhilHealth Form.",
  "Prepare Employee Folder, including Employee Name, Waiver, Picture Keeper, and BDO documents.",
  "Get Employee ID, Biometrics, and Email Address (before printing the 201 Checklist).",
  "Print BDO Endorsement Letter, Employee Information Sheet, Employment Contract, and 201 Checklist.",
  "Prepare Visitor's Pass and Supplies.",
  "Email Medical Receipt.",
  "Send Employee Handbook.",
  "Add Employee to Sprout.",
  "Scan and Upload Documents to the Shared Folder.",
  "Remind the employee to submit their COA Time-In and BDO Account Number to Payroll.",
];

/** Step 13 of the standard checklist, kept as its own group under the Notes / Task List. */
export const RESIGNATION_TASK_LIST_TITLE = "13. Once an Employee Resigns";
export const RESIGNATION_TASK_LIST_ITEMS: string[] = [
  "Collect and print the Resignation Letter (RL).",
  "Process the Certificate of Employment (COE).",
  "Record and verify the employee's End Date.",
  "Update the employee's status in Sprout.",
  "Move the employee's digital records to the Inactive Shared Folder.",
  "Transfer the employee's physical hard-copy records to the designated cabinet.",
];

/** The standard list before December 2026, to tell its items apart from ones HR added by hand. */
const PREVIOUS_STANDARD_ITEMS = [
  "Print Employee Name and Attach to White Long Folder",
  "Attach the 1x1 & 2x2 Picture in the Folder",
  "Print Employee 201 Checklist",
  "Print List of Requirements",
  "Print Application & ID Form – 2 Copies (Colored) Custom ID",
  "Attach Waiver Form",
  "Print Employment Contract",
  "Print Job Offer",
  "Print BDO Reference Sheet",
  "Print BDO Endorsement Letter",
  "Attach BDO signing notes (Name, Position, Department, Supervisor, New/Replacement)",
  "Prepare desk supplies (Black & Red Ballpens, Notebook, Correction Tape, Bottled Water)",
  "Issue Visitor Pass",
  "Collect 2x2 and 1x1 pictures",
  "Collect NBI Clearance",
  "Collect Medical Exam results",
  "Collect medical receipt",
  "Email Payroll regarding the Medical Receipt",
  "Email the 2316 Waiver form",
  "Email the HMO PhilCare number",
  "Send onboarding email (Handbook, Acknowledgement Form, Office Facilities Guide, Safety Handbook)",
  "Add employee profile in Sprout",
  "Get ID No. and Biometrics",
  "Process ER2 PhilHealth Form",
  "Upload files to the Shared Folder",
  'Remind employee to file Certificate of Attendance in Sprout (for "Time In" only)',
];

const sameLabel = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const isNotesCategory = (c: OnboardingChecklistCategory) => /notes/i.test(c.title || "");
const isResignationCategory = (c: OnboardingChecklistCategory) => /once an employee resigns/i.test(c.title || "");

/**
 * Brings an employee's task list onto the current standard checklist, once.
 *
 * The Notes / Task List takes the 12 standard steps in order; anything HR added by hand
 * stays, after them. A list that was fully ticked comes across fully ticked (onboarding
 * was finished). "13. Once an Employee Resigns" is added after it. Running it again on
 * an up-to-date list changes nothing.
 */
export function withNotesTaskListAdditions(
  categories: OnboardingChecklistCategory[]
): OnboardingChecklistCategory[] {
  let out = categories;
  const notes = out.find(isNotesCategory);
  if (notes && !notes.items.some((it) => sameLabel(it.label, DEFAULT_NOTES_TASK_LIST_ITEMS[0]))) {
    const custom = notes.items.filter(
      (it) =>
        !PREVIOUS_STANDARD_ITEMS.some((p) => sameLabel(p, it.label)) &&
        !DEFAULT_NOTES_TASK_LIST_ITEMS.some((d) => sameLabel(d, it.label))
    );
    const allDone = notes.items.length > 0 && notes.items.every((it) => it.checked);
    const items = [
      ...DEFAULT_NOTES_TASK_LIST_ITEMS.map((label) => ({ id: uuidV4(), label, checked: allDone })),
      ...custom,
    ];
    out = out.map((c) => (c === notes ? { ...c, items } : c));
  }
  if (out.length > 0 && !out.some(isResignationCategory)) {
    const resign: OnboardingChecklistCategory = {
      id: uuidV4(),
      title: RESIGNATION_TASK_LIST_TITLE,
      items: RESIGNATION_TASK_LIST_ITEMS.map((label) => ({ id: uuidV4(), label, checked: false })),
    };
    const at = out.findIndex(isNotesCategory);
    out = at < 0 ? [...out, resign] : [...out.slice(0, at + 1), resign, ...out.slice(at + 1)];
  }
  return out;
}

export function defaultOnboardingChecklist(): OnboardingChecklistCategory[] {
  return [
    {
      id: uuidV4(),
      title: "Notes / Task List",
      items: DEFAULT_NOTES_TASK_LIST_ITEMS.map((label) => ({
        id: uuidV4(),
        label,
        checked: false,
      })),
    },
    {
      id: uuidV4(),
      title: RESIGNATION_TASK_LIST_TITLE,
      items: RESIGNATION_TASK_LIST_ITEMS.map((label) => ({ id: uuidV4(), label, checked: false })),
    },
  ];
}

/**
 * The non-basic part of the monthly gross: rice subsidy 2,500, uniform and clothing
 * 666.67, medical cash allowance 333.33, laundry 400.
 *
 * These are de minimis benefits and are fixed amounts, not a share of pay, so a raise
 * lands entirely on the basic salary. That is why the new basic is the new gross less this
 * figure rather than the old basic plus a percentage.
 */
export const FIXED_MONTHLY_ALLOWANCES = 3900;

/** One raise, kept so the record shows where a salary came from. */
/**
 * A rehire: the employment they had before, kept intact, beside the new one that replaced
 * it on the record. Unticking Rehire Employee puts the previous values back from here.
 */
export type RehireRecord = {
  rehireDate: string; // ISO
  newPosition: string;
  newDateHired: string; // ISO
  previousPosition?: string;
  previousDateHired?: string;
  previousLastDay?: string;
  previousResignedStatus?: ResignedStatus;
  previousReasonForLeaving?: string;
  appliedAt: string; // ISO
};

export type SalaryChange = {
  id: string;
  /** ISO date the raise was applied. */
  appliedAt: string;
  /** What prompted it — "6th Month Appraisal / Regularization". */
  reason: string;
  /** The percentage used, as typed, when the figures came from one. */
  increasePercent?: string;
  previousBasicSalary?: string;
  previousTotalMonthlyGrossCompensation?: string;
  newBasicSalary?: string;
  newTotalMonthlyGrossCompensation?: string;
};

/** Reads a typed amount: "₱30,000.00", "30000" and "30,000" all give 30000. */
export function parseAmount(raw?: string): number | null {
  const text = (raw || "").trim();
  if (!text || !/\d/.test(text)) return null;
  const value = Number(text.replace(/[^\d.-]/g, ""));
  return Number.isFinite(value) ? value : null;
}

/** "31,200.00" — how every amount is written on a contract or a letter. */
export function formatAmount(value: number): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** The reason that marks the 6th-month raise in an employee's salary history. */
export const REGULARIZATION_RAISE_REASON = "6th Month Appraisal / Regularization";

/**
 * The "New Total Monthly Gross" shown in an employee's 6th-month milestone: the figure
 * the raise was applied at, once it has been, and otherwise what it works out to. Null
 * when neither exists — no increase on file.
 */
export function regularizationNewGross(e: Employee): string | null {
  const applied = (e.salaryHistory || []).find((h) => h.reason === REGULARIZATION_RAISE_REASON);
  if (applied?.newTotalMonthlyGrossCompensation) return applied.newTotalMonthlyGrossCompensation;
  const raise = regularizationIncrease(e);
  return raise ? formatAmount(raise.newGross) : null;
}

/**
 * What a regularization raise comes to.
 *
 * The percentage applies to the whole monthly gross, and the allowances inside that gross
 * are fixed sums — so the increase is taken on the gross and the new basic salary is
 * whatever is left of it once the allowances are set aside.
 *
 *   gross 30,000 at 17%  ->  +5,100  ->  gross 35,100, basic 31,200
 *
 * Returns null when there is nothing to work from, so a caller can tell the difference
 * between "no raise on file" and "a raise of nothing".
 */
export function regularizationIncrease(e: {
  basicSalary?: string;
  totalMonthlyGrossCompensation?: string;
  regularizationIncreasePercent?: string;
}): {
  percent: number;
  currentGross: number;
  increaseAmount: number;
  newGross: number;
  newBasic: number;
} | null {
  const percent = parseAmount(e.regularizationIncreasePercent);
  const currentGross = parseAmount(e.totalMonthlyGrossCompensation);
  if (percent === null || currentGross === null) return null;

  const increaseAmount = currentGross * (percent / 100);
  const newGross = currentGross + increaseAmount;
  return {
    percent,
    currentGross,
    increaseAmount,
    newGross,
    // A gross below the allowances would make this negative, which is not a salary.
    newBasic: Math.max(0, newGross - FIXED_MONTHLY_ALLOWANCES),
  };
}

/** The four fixed allowances, shown on both sides of the regularization letter. */
export const FIXED_ALLOWANCE_LINES: { label: string; amount: string }[] = [
  { label: "Rice Subsidy", amount: "2,500.00" },
  { label: "Uniform & Clothing Allowance", amount: "666.67" },
  { label: "Medical Cash Allowance for Dependents", amount: "333.33" },
  { label: "Laundry Allowance", amount: "400.00" },
];

/**
 * The regularization figures exactly as the employee page shows them, so the W/Increase
 * letter can never disagree with the screen. Once the raise has been applied, the saved
 * salary-history entry is used (recomputing from the raised salary would add it twice);
 * before that, the figures are worked out from the Increase % and the current salary.
 * Only the basic salary moves: the allowances stay at their fixed ₱3,900.00, so the new
 * gross is always the new basic plus 3,900.
 */
export function regularizationFigures(e: Employee): {
  percent: string;
  increaseAmount: string;
  previousBasic: string;
  previousGross: string;
  newBasic: string;
  newGross: string;
  applied: boolean;
} | null {
  const applied = (e.salaryHistory || []).find((h) => h.reason === REGULARIZATION_RAISE_REASON);
  if (applied) {
    const prev = parseAmount(applied.previousTotalMonthlyGrossCompensation);
    const next = parseAmount(applied.newTotalMonthlyGrossCompensation);
    return {
      percent: applied.increasePercent || "",
      increaseAmount: prev !== null && next !== null ? formatAmount(next - prev) : "",
      previousBasic: applied.previousBasicSalary || "",
      previousGross: applied.previousTotalMonthlyGrossCompensation || "",
      newBasic: applied.newBasicSalary || "",
      newGross: applied.newTotalMonthlyGrossCompensation || "",
      applied: true,
    };
  }
  const raise = regularizationIncrease(e);
  if (!raise) return null;
  const previousBasic = parseAmount(e.basicSalary);
  return {
    percent: String(raise.percent),
    increaseAmount: formatAmount(raise.increaseAmount),
    previousBasic: previousBasic !== null ? formatAmount(previousBasic) : formatAmount(Math.max(0, raise.currentGross - FIXED_MONTHLY_ALLOWANCES)),
    previousGross: formatAmount(raise.currentGross),
    newBasic: formatAmount(raise.newBasic),
    newGross: formatAmount(raise.newBasic + FIXED_MONTHLY_ALLOWANCES),
    applied: false,
  };
}

/** The office address offered as the ready-made choice on a reliever contract. */
export const DEFAULT_WORK_LOCATION =
  "15F Four/Neo 4th Avenue corner 30th and 31st Streets, Bonifacio Global City, Taguig City";

/** One lateral transfer: what the employee moved from and to, and the two letter dates. */
export type LateralTransfer = {
  id: string;
  /** Date printed on the letter (when it was created). */
  documentDate: string;
  /** Date the transfer takes effect. */
  effectiveDate: string;
  previousPosition: string;
  newPosition: string;
  previousDepartment: string;
  newDepartment: string;
  previousTeam?: string;
  newTeam?: string;
  /** "Dear ___," — the first name, or what the employee goes by. */
  salutation: string;
  createdAt: string;
  updatedAt?: string;
};

export type Employee = {
  id: string;
  name: string;
  position?: string;
  department?: string;
  birthday?: string; // ISO date
  dateAdded: string; // ISO - when name was input, drives 2-week deadline
  dateRequirementsSent?: string; // ISO - date requirements were sent, drives deadline
  dateHired?: string; // ISO - hire / onboarding date, drives milestone auto-calc
  requirementsDeadline: string; // computed: dateRequirementsSent (or dateAdded) + 14 days
  requirements: Record<RequirementKey, RequirementStatus>;
  requirementNotes?: Partial<Record<RequirementKey, string>>;
  preEmploymentChecklist?: Record<PreEmploymentChecklistKey, boolean>;
  medicalExamChecklist?: Record<MedicalExamChecklistKey, boolean>;
  onboardingNextSteps?: Record<OnboardingNextStepKey, boolean>;
  onboardingStepLabelOverrides?: Partial<Record<OnboardingNextStepKey, string>>;
  customOnboardingSteps?: OnboardingChecklistItem[]; // deprecated - replaced by onboardingChecklist
  onboardingChecklist?: OnboardingChecklistCategory[]; // fully user-editable checklist (titles + items)
  sharedFolderNote?: string; // notes/link for the employee's shared folder
  isRegular: boolean; // stays Regular until manually changed
  resignedStatus?: ResignedStatus;
  reasonForLeaving?: string;
  coeIssued?: boolean;
  form2316Issued?: boolean;
  lastDay?: string; // ISO date - offboarding last day
  lastPayDate?: string; // ISO date - auto-calculated as lastDay + 35 days (editable)
  milestoneRemindersSentAt?: string; // ISO - last time milestone reminders were generated
  requirementsCompletedAt?: string; // ISO - auto-set the moment requirements status becomes complete
  // Compensation
  basicSalary?: string;
  totalMonthlyGrossCompensation?: string;
  basicGrossSalary?: string;
  /** Regularization increase promised by the contract, as a percentage, e.g. "17". */
  regularizationIncreasePercent?: string;
  /**
   * Whether the 6-Month Salary Review found a raise or not — set from the Advanced
   * Filtering milestone list. "withIncrease" is only meaningful alongside a value in
   * `regularizationIncreasePercent`, which is the one field the letters actually read.
   */
  sixthMonthSalaryReview?: "asIs" | "withIncrease";
  /** Every raise applied to this record, newest last. */
  salaryHistory?: SalaryChange[];
  // Identification & profile
  philhealthNo?: string;
  /** Captured on import so forms needing "SURNAME, FIRST MIDDLE" can rebuild it. */
  firstName?: string;
  middleName?: string;
  lastName?: string;
  companyIdNumber?: string;
  biometricsNo?: string;
  realcognitaEmail?: string;
  personalEmail?: string;
  homeAddress?: string;
  homeCity?: string; // city/municipality, filled separately for docx templates like "City, Philippines"
  gender?: string;
  /** Civil status: Single, Married, Widowed or Separated. */
  civilStatus?: string;
  // Educational background
  /** High School Graduate, Senior High School Graduate or College Graduate. */
  educationLevel?: string;
  schoolName?: string;
  /** Four-digit years, kept as typed. */
  schoolStartYear?: string;
  schoolEndYear?: string;
  /** e.g. "Bachelor of Science in Psychology". */
  degreeEarned?: string;
  hobbies?: string;
  /** Path of the profile picture in Supabase Storage (bucket "files"). */
  photoPath?: string;
  /** Ticked once the resignation letter has been collected. */
  resignationLetterCollected?: boolean;
  /**
   * Notice of Termination of Probationary Employment: the date on the notice and the day
   * the employment ends. Saving it also sets the Last Day to the termination date.
   */
  probationTermination?: { noticeDate: string; effectiveDate: string; generatedAt: string };
  /** Reason of Termination, from the Termination of Probationary form (not a resignation reason). */
  terminationReason?: string;
  /** Every lateral transfer, oldest first. The latest one is the current position/department. */
  lateralTransfers?: LateralTransfer[];
  immediateSupervisor?: string;
  workingHours?: string;
  /** The client account the employee is placed on. */
  client?: string;
  /** Grocery Package team, when HR has moved them off the one their department maps to. */
  team?: string;
  /** Whether they were hired as a new applicant or as someone's replacement. */
  applicantType?: "new" | "replacement";
  costCenter?: string;
  mobileNo?: string;
  sssNo?: string;
  pagibigNo?: string;
  tinNo?: string;
  // Contact in case of emergency
  emergencyContactName?: string;
  emergencyContactAddress?: string;
  emergencyContactPhone?: string;
  emergencyContactRelationship?: string;
  // Reliever engagement. Only meaningful when isReliever is true; the temporary contract
  // and the end-of-contract milestone are both driven from these.
  isReliever?: boolean;
  /**
   * Official date a reliever was absorbed into the company. Stored apart from dateHired,
   * which is never changed by it; isReliever stays on as history.
   */
  relieverAbsorbedDate?: string; // ISO date
  /** Set once the employee is rehired; holds their previous employment. */
  rehire?: RehireRecord;
  /** Last day of the reliever assignment. */
  relieverEndDate?: string; // ISO date
  /** Who this employee is standing in for. */
  replacedEmployeeName?: string;
  /** Why the cover is needed, printed as "Reason for Coverage". */
  relieverReason?: string;
  /** Position being covered, which need not match the reliever's own title. */
  replacedPosition?: string;
  /** Duties of the position being covered, printed under Scope of Work. */
  replacedJobDuties?: string;
  /** Where the reliever works — the office address by default, or anything typed in. */
  workLocation?: string;
};

export const REQUIREMENT_LABELS: Record<RequirementKey, string> = {
  listOfRequirements: "Pre-Employment Requirements",
  preEmploymentMedical: "Pre-Employment Medical Exam",
};

export function emptyRequirements(): Record<RequirementKey, RequirementStatus> {
  return {
    listOfRequirements: "lacking",
    preEmploymentMedical: "lacking",
  };
}

// Requirements considered "critical" for onboarding readiness.
export function getLackingRequirements(e: Employee): string[] {
  const missing: string[] = [];

  // Employee Details
  if (!e.birthday) missing.push("Birthday");
  if (!e.dateHired) missing.push("Hired/Onboarding Date");

  // Compensation
  if (!e.basicSalary) missing.push("Basic Salary");
  if (!e.totalMonthlyGrossCompensation) missing.push("Total Monthly Gross Compensation Income");

  // Identification & Profile
  if (!e.companyIdNumber) missing.push("ID Number");
  if (!e.biometricsNo) missing.push("Biometrics No.");
  if (!e.philhealthNo) missing.push("PhilHealth No.");
  if (!e.realcognitaEmail) missing.push("Realcognita Issued Email");
  if (!e.homeAddress) missing.push("Home Address");

  // Pre-Employment Requirements checklist
  const checklist = e.preEmploymentChecklist || emptyPreEmploymentChecklist();
  (Object.keys(PRE_EMPLOYMENT_CHECKLIST_LABELS) as PreEmploymentChecklistKey[]).forEach((k) => {
    if (!checklist[k]) missing.push(PRE_EMPLOYMENT_CHECKLIST_LABELS[k]);
  });

  // Pre-Employment Medical Exam
  const medical = e.medicalExamChecklist || emptyMedicalExamChecklist();
  const missingMedical = (Object.keys(MEDICAL_EXAM_CHECKLIST_LABELS) as MedicalExamChecklistKey[]).filter(
    (k) => !medical[k]
  );
  if (missingMedical.length > 0) {
    missing.push(
      `Pre-Employment Medical Exam (Original Copies): ${missingMedical
        .map((k) => MEDICAL_EXAM_CHECKLIST_LABELS[k])
        .join(", ")}`
    );
  }

  return missing;
}

export type EmploymentMilestoneKey = "thirdMonth" | "sixthMonth" | "oneYear";

export const EMPLOYMENT_MILESTONE_LABELS: Record<EmploymentMilestoneKey, string> = {
  thirdMonth: "3rd Month Assessment",
  sixthMonth: "6th Month Appraisal / Regularization",
  oneYear: "1-Year Anniversary",
};

// Calendar months from dateHired for each milestone (e.g. hired Sep 7 -> 3rd month = Dec 7).
export const EMPLOYMENT_MILESTONE_MONTHS: Record<EmploymentMilestoneKey, number> = {
  thirdMonth: 3,
  sixthMonth: 6,
  oneYear: 12,
};

// HR notification offsets relative to each milestone date (negative = before, 0 = on the date, positive = after).
export type MilestoneReminderOffset = { label: string; offsetDays: number };

export const EMPLOYMENT_MILESTONE_REMINDER_OFFSETS: Record<
  EmploymentMilestoneKey,
  MilestoneReminderOffset[]
> = {
  thirdMonth: [{ label: "3 weeks before", offsetDays: -21 }],
  sixthMonth: [{ label: "4 months before", offsetDays: -122 }],
  oneYear: [{ label: "1 week before", offsetDays: -7 }],
};

export function getMissingCriticalItems(e: Employee): string[] {
  return getLackingRequirements(e);
}

/* ------------------------------ ER2 PhilHealth form ------------------------------ */

/** One employee line on the ER2 sheet. */
export type ER2Entry = {
  id: string;
  /** Employee this line was prefilled from, when it came from the employee list. */
  employeeId?: string;
  philhealthNo: string;
  name: string;
  position: string;
  salary: string;
  dateOfEmployment: string;
};

/**
 * The only single-value fields this app writes. The employer block, the list-type
 * checkbox and the signature line are already printed on the uploaded template, so
 * stamping them again would print over what is there.
 */
export type ER2SingleField = "totalListed" | "pageNo" | "sheets";

/** Previous Employer is on the sheet but is not one of the fields we fill in. */
export type ER2Column =
  | "philhealthNo"
  | "name"
  | "position"
  | "salary"
  | "dateOfEmployment";

/**
 * Where each value sits on the uploaded template, as a fraction of page width/height
 * (0,0 = top-left). Fractions rather than points so the same calibration holds for any
 * page size, and so a template scanned at a different resolution still lines up.
 */
export type ER2Layout = {
  fields: Record<ER2SingleField, { x: number; y: number }>;
  table: {
    firstRowY: number;
    rowHeight: number;
    maxRows: number;
    columns: Record<ER2Column, number>;
  };
  fontSize: number;
};

export type ER2Form = {
  id: string;
  title: string;
  coverageStart: string;
  coverageEnd: string;
  entries: ER2Entry[];
  pageNo: string;
  sheets: string;
  /** Per-form calibration; falls back to the default layout when unset. */
  layout?: ER2Layout;
  updatedAt: string;
};

/** The uploaded blank ER2 template, held as a data URL so it works with or without Supabase. */
export type ER2Template = {
  id: string;
  fileName: string;
  dataUrl: string;
  uploadedAt: string;
  /** /Rotate on page 1. A landscape ER2 is often a portrait page rotated 90. */
  pageRotation?: number;
  /** Fillable AcroForm fields found on the template, if any. */
  fieldCount?: number;
};
