/**
 * SSS Sickness and Maternity benefit computations, replicating HR's two Excel workbooks
 * formula for formula. The comments name the Excel cell each step comes from. The two
 * computations are deliberately separate: they pick months, rank and look up differently.
 */
import { MATERNITY_2025_DEFAULT, SICKNESS_2023_DEFAULT, SICKNESS_2025_DEFAULT } from "./referenceData";

/* ------------------------------------------------------------------ types */

export type SicknessRefRow = { contribution: number; totalMsc: number; regularMsc: number };
export type ScheduleRow = {
  from: number;
  to: number | null;
  mscRegular: number;
  mscMpf: number;
  mscTotal: number;
  erRegular: number;
  erMpf: number;
  erEc: number;
  erTotal: number;
  eeRegular: number;
  eeMpf: number;
  eeTotal: number;
  total: number;
};
/** The editable reference, saved as one row (id "reference") in the store below. */
export type SssReference = {
  id: string;
  sickness2023: SicknessRefRow[];
  sickness2025: SicknessRefRow[];
  maternity2025: ScheduleRow[];
  updatedAt?: string;
};
export const SSS_REFERENCE_KEY = "hr_sss_reference";

/** One month of the SSS e-CCL: every employee's contribution for that month. */
export type SssContributionRow = { ssNumber: string; name: string; ss: number; ec: number; total: number };
export type SssContributionMonth = {
  id: string; // "2026-06"
  month: string;
  rows: SssContributionRow[];
  source: string;
  importedAt: string;
};
export const SSS_CONTRIBUTIONS_KEY = "hr_sss_contributions";

export const DEFAULT_SSS_REFERENCE: SssReference = {
  id: "reference",
  sickness2023: SICKNESS_2023_DEFAULT.map(([contribution, totalMsc, regularMsc]) => ({ contribution, totalMsc, regularMsc })),
  sickness2025: SICKNESS_2025_DEFAULT.map(([contribution, totalMsc, regularMsc]) => ({ contribution, totalMsc, regularMsc })),
  maternity2025: MATERNITY_2025_DEFAULT.map((r) => ({
    from: r[0] ?? 0,
    to: r[1],
    mscRegular: r[2] ?? 0,
    mscMpf: r[3] ?? 0,
    mscTotal: r[4] ?? 0,
    erRegular: r[5] ?? 0,
    erMpf: r[6] ?? 0,
    erEc: r[7] ?? 0,
    erTotal: r[8] ?? 0,
    eeRegular: r[9] ?? 0,
    eeMpf: r[10] ?? 0,
    eeTotal: r[11] ?? 0,
    total: r[12] ?? 0,
  })),
};

/* ---------------------------------------------------------------- helpers */

/** "2026-06" month keys; Excel's EDATE on the first of a month. */
export function addMonths(ym: string, n: number): string {
  const y = +ym.slice(0, 4);
  const m = +ym.slice(5, 7) - 1 + n;
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, "0")}`;
}
/** DATE(YEAR(d), 3*INT((MONTH(d)-1)/3)+1, 1): first month of the date's quarter. */
function quarterStart(day: string): string {
  const y = +day.slice(0, 4);
  const m = +day.slice(5, 7);
  return `${y}-${String(3 * Math.floor((m - 1) / 3) + 1).padStart(2, "0")}`;
}
export const monthLabel = (ym: string) =>
  new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1).toLocaleDateString("en-US", { month: "short", year: "numeric" });
/** Excel TRUNC(x, 2), safe against 0.29 * 100 = 28.999… */
const trunc2 = (x: number) => Math.trunc(x * 100 + 1e-7) / 100;
/** Excel ROUND(x, 2). */
const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;

/* --------------------------------------------------------------- sickness */

export type SicknessMonth = {
  month: string; // E
  contribution: number | null; // F
  regularMsc: number | null; // X: exact match in the 2023 / 2025 reference
  rank: number | null; // H
  selectedMsc: number | null; // G
  order: number | null; // Y
};
export type SicknessResult = {
  months: SicknessMonth[];
  six: { month: string; msc: number }[]; // A13:B18
  totalMsc: number | null; // B19 / B21
  averageDaily: number | null; // D21
  dailyAllowance: number | null; // D22 / B24
  allowance: number | null; // D24
};

/**
 * SSS Sickness Benefits Computation (sheet "Employee 1").
 *  E13:E24  12 months: EDATE(EDATE(quarter start of the sickness date, -4), -11 … 0)
 *  X        Regular SS MSC: exact MATCH of the month's total contribution in the 2023
 *           reference before January 2025, the 2025 reference from then on
 *  H        rank: higher MSC first, then higher contribution, then the later month; top 6
 *  B19      SUM of the six — only when all six are found
 *  D21      TRUNC(B21 / 180, 2);  D22 TRUNC(D21 * 90%, 2)
 *  D24      ROUND((B19 / 180) * 90% * days approved, 2)
 */
export function computeSickness(input: {
  dateOfSickness: string;
  daysApproved: number | null;
  contribution: (month: string) => number | null;
  reference: SssReference;
}): SicknessResult | null {
  if (!input.dateOfSickness) return null;
  const base = addMonths(quarterStart(input.dateOfSickness), -4);
  const months: SicknessMonth[] = Array.from({ length: 12 }, (_, i) => {
    const month = addMonths(base, i - 11);
    const contribution = input.contribution(month);
    const table = month < "2025-01" ? input.reference.sickness2023 : input.reference.sickness2025;
    const regularMsc =
      contribution === null ? null : (table.find((r) => r.contribution === contribution)?.regularMsc ?? null);
    return { month, contribution, regularMsc, rank: null, selectedMsc: null, order: null };
  });
  months.forEach((m) => {
    if (m.regularMsc === null || m.contribution === null) return;
    const rank =
      1 +
      months.filter((o) => o.regularMsc !== null && o.regularMsc > m.regularMsc!).length +
      months.filter((o) => o.regularMsc === m.regularMsc && o.contribution !== null && o.contribution > m.contribution!).length +
      months.filter((o) => o.regularMsc === m.regularMsc && o.contribution === m.contribution && o.month > m.month).length;
    if (rank <= 6) {
      m.rank = rank;
      m.selectedMsc = m.regularMsc;
    }
  });
  let count = 0;
  months.forEach((m) => {
    if (m.rank !== null) m.order = ++count;
  });
  const six = months.filter((m) => m.order !== null).map((m) => ({ month: m.month, msc: m.selectedMsc! }));
  const totalMsc = six.length < 6 ? null : six.reduce((s, x) => s + x.msc, 0);
  const averageDaily = totalMsc === null ? null : trunc2(totalMsc / 180);
  const dailyAllowance = averageDaily === null ? null : trunc2(averageDaily * 0.9);
  const allowance =
    totalMsc === null || input.daysApproved === null ? null : round2((totalMsc / 180) * 0.9 * input.daysApproved);
  return { months, six, totalMsc, averageDaily, dailyAllowance, allowance };
}

/* -------------------------------------------------------------- maternity */

export type MaternityMonth = {
  month: string; // G
  contribution: number | null; // H
  rank: number | null; // J
  regularMsc: number | null; // I
  order: number | null; // K
};
export type MaternityResult = {
  semester: string; // B7
  sss: number | null; // B11
  government: number | null; // B11 + B12 + B13
  governmentTotal: number | null; // B15
  months: MaternityMonth[];
  six: { month: string; msc: number | null }[]; // A19:B24
  totalMsc: number; // B25
  averageDaily: number | null; // C27 / B29
  maternityBenefit: number | null; // C31
  fullPayDaily: number | null; // B35
  fullPayAnnual: number | null; // B36
  fullPay: number | null; // B37 / B41
  salaryDifferential: number | null; // B43
};

/**
 * SSS Maternity Benefits Computation (sheet "Employee 1").
 *  B7   semester: EDATE(quarter start, -3) – EOMONTH(quarter start, 2)
 *  B11  SSS: EE Regular SS + EE MPF from the 2025 schedule, MATCH(gross, Range From, 1)
 *  B15  (SSS + PHIC + HDMF) × 3
 *  G19:G30  EDATE(quarter start of the delivery date, -15 … -4)
 *  J    rank: higher contribution first, then the later month; top 6 (any number, 0 too)
 *  I    MSC Regular SS/EC: MATCH(contribution, TOTAL Contribution, 1) — approximate
 *  B25  SUM of the six;  C27 B25 / 180;  C31 × 105 days
 *  B35  gross × 12 / 260 (cut to 2 decimals, as the Maternity Notification does);
 *       B36 × 260;  B37 × 105 / 360 (cut to 2 decimals);  B43 B37 − B15
 */
export function computeMaternity(input: {
  deliveryDate: string;
  monthlyGross: number | null;
  phic: number | null;
  hdmf: number | null;
  contribution: (month: string) => number | null;
  reference: SssReference;
}): MaternityResult | null {
  if (!input.deliveryDate) return null;
  const q = quarterStart(input.deliveryDate);
  const semester = `${monthLabel(addMonths(q, -3))} - ${monthLabel(addMonths(q, 2))}`;
  const schedule = input.reference.maternity2025;
  const gross = input.monthlyGross;
  // MATCH(gross, Range From, 1): the last bracket starting at or below the salary.
  const bracket = gross === null ? undefined : [...schedule].reverse().find((r) => r.from <= gross);
  const sss = gross === null ? null : bracket ? bracket.eeRegular + bracket.eeMpf : null;
  const government = sss === null ? null : sss + (input.phic ?? 0) + (input.hdmf ?? 0);
  const governmentTotal = government === null ? null : government * 3;

  const months: MaternityMonth[] = Array.from({ length: 12 }, (_, i) => ({
    month: addMonths(q, i - 15),
    contribution: input.contribution(addMonths(q, i - 15)),
    rank: null,
    regularMsc: null,
    order: null,
  }));
  months.forEach((m) => {
    if (m.contribution === null) return;
    const rank =
      1 +
      months.filter((o) => o.contribution !== null && o.contribution > m.contribution!).length +
      months.filter((o) => o.contribution === m.contribution && o.month > m.month).length;
    if (rank <= 6) {
      m.rank = rank;
      // MATCH(H, TOTAL Contribution, 1): the last bracket whose total is at or below it.
      const row = [...schedule].reverse().find((r) => r.total <= m.contribution!);
      m.regularMsc = row ? row.mscRegular : null;
    }
  });
  let count = 0;
  months.forEach((m) => {
    if (m.rank !== null) m.order = ++count;
  });
  const six = months.filter((m) => m.order !== null).map((m) => ({ month: m.month, msc: m.regularMsc }));
  const totalMsc = six.reduce((s, x) => s + (x.msc ?? 0), 0);
  const averageDaily = totalMsc === 0 ? null : totalMsc / 180;
  const maternityBenefit = averageDaily === null ? null : averageDaily * 105;
  // Full pay as HR's Maternity Notification works it: the daily rate cut to 2 decimals
  // (26,250 × 12 / 260 = 1,211.53), × 260, × 105/360, the result cut to 2 decimals.
  const fullPayDaily = gross === null ? null : trunc2((gross * 12) / 260);
  const fullPayAnnual = fullPayDaily === null ? null : round2(fullPayDaily * 260);
  const fullPay = fullPayAnnual === null ? null : trunc2((fullPayAnnual * 105) / 360);
  const salaryDifferential = fullPay === null || governmentTotal === null ? null : round2(fullPay - governmentTotal);
  return {
    semester,
    sss,
    government,
    governmentTotal,
    months,
    six,
    totalMsc,
    averageDaily,
    maternityBenefit,
    fullPayDaily,
    fullPayAnnual,
    fullPay,
    salaryDifferential,
  };
}

/* --------------------------------------------------- e-CCL PDF reading */

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/**
 * Reads an SSS Electronic Contribution Collection List (e-CCL) PDF: the applicable month
 * from its summary, then every employee row (No., Name, SS Number, SS, EC, Total). The
 * row count is checked against the "Total Number of Employees" SSS prints on it.
 */
export async function readEcclPdf(file: File): Promise<{ month: SssContributionMonth; stated: number | null }> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const lines: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const content = await (await doc.getPage(p)).getTextContent();
    const rows = new Map<number, [number, string][]>();
    content.items.forEach((it) => {
      if (!("str" in it)) return;
      const y = Math.round(it.transform[5]);
      rows.set(y, [...(rows.get(y) || []), [it.transform[4], it.str]]);
    });
    [...rows.entries()]
      .sort((a, b) => b[0] - a[0])
      .forEach(([, items]) =>
        lines.push(
          items
            .sort((a, b) => a[0] - b[0])
            .map((i) => i[1])
            .filter((s) => s.trim())
            .join(" | ")
        )
      );
  }
  const text = lines.join("\n");
  const m = text.match(/Applicable Month of ([A-Za-z]+) (\d{4})/);
  if (!m) throw new Error(`${file.name}: not an SSS contribution collection list (no applicable month found).`);
  const monthIndex = MONTHS.indexOf(m[1].toLowerCase());
  if (monthIndex < 0) throw new Error(`${file.name}: unreadable month "${m[1]}".`);
  const month = `${m[2]}-${String(monthIndex + 1).padStart(2, "0")}`;
  const amount = (s: string) => +s.replace(/,/g, "");
  const seen = new Set<string>();
  const rows: SssContributionRow[] = [];
  for (const line of lines) {
    const r = line.match(/^(\d+) \| (.+?) \| (\d{2}-\d{7}-\d) \| ([\d,]+\.\d\d) \| ([\d,]+\.\d\d) \| ([\d,]+\.\d\d)$/);
    if (!r || seen.has(r[3])) continue; // each SS number once per month
    seen.add(r[3]);
    rows.push({ name: r[2].trim(), ssNumber: r[3], ss: amount(r[4]), ec: amount(r[5]), total: amount(r[6]) });
  }
  const stated = text.match(/Total Number of Employees \| : (\d+)/);
  return {
    month: { id: month, month, rows, source: file.name, importedAt: new Date().toISOString() },
    stated: stated ? +stated[1] : null,
  };
}

/** "34-6722292-3", "#3467222923", "3467222923" → "3467222923". */
export const ssDigits = (s = "") => s.replace(/\D/g, "");

/* ------------------------------------------------------------ saved records */

/**
 * A computation saved for the record (and for Reports → Reports by Date): who, the dates
 * it covers and the amounts, as they stood when saved.
 */
export type SssBenefitLog = {
  id: string;
  type: "sickness" | "maternity";
  employeeId?: string;
  name: string;
  position: string;
  department: string;
  sssNumber: string;
  employeeNo: string;
  /** "yyyy-mm-dd": first and last day the benefit covers. */
  coverageStart: string;
  coverageEnd: string;
  // Sickness
  dateOfSickness?: string;
  daysApproved?: number;
  dailyAllowance?: number | null;
  sicknessAllowance?: number | null;
  // Maternity
  deliveryDate?: string;
  semester?: string;
  monthlyGross?: number | null;
  maternityBenefit?: number | null;
  fullPay?: number | null;
  governmentTotal?: number | null;
  salaryDifferential?: number | null;
  // Both
  totalMsc?: number | null;
  createdAt: string;
};
export const SSS_LOGS_KEY = "hr_sss_benefit_logs";

/** "2026-10-06" + n days → "yyyy-mm-dd" (calendar days, no time zone drift). */
export function addDays(day: string, n: number): string {
  const d = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10) + n));
  return d.toISOString().slice(0, 10);
}
/** Maternity leave covers 105 days from the (expected) delivery date. */
export const MATERNITY_DAYS = 105;
