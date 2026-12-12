import {
  DEFAULT_WORK_LOCATION,
  Employee,
  getLackingRequirements,
  PRE_EMPLOYMENT_CHECKLIST_LABELS,
  MEDICAL_EXAM_CHECKLIST_LABELS,
  emptyPreEmploymentChecklist,
  emptyMedicalExamChecklist,
  type PreEmploymentChecklistKey,
  type MedicalExamChecklistKey,
  regularizationFigures,
  FIXED_ALLOWANCE_LINES,
} from "@/types";
import { formatDate } from "./dates";
import { properCase } from "./textCase";
export { properCase };
import { employeeNameParts } from "./employeeNamePdf";
import { applyLetterheadToDocx, withLetterhead } from "./letterhead";
import { supabase, supabaseReady } from "./supabaseClient";

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Who checks the 201 file, printed on every Employee 201 Checklist. */
const CHECKED_BY = "Hazel E. Bayani";

export async function exportRequirementsListDocx(employee: Employee) {
  const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    HeadingLevel,
    AlignmentType,
    BorderStyle,
    Table,
    TableRow,
    TableCell,
    WidthType,
    HeightRule,
    VerticalAlign,
  } = await import("docx");

  const pre = employee.preEmploymentChecklist || emptyPreEmploymentChecklist();
  const med = employee.medicalExamChecklist || emptyMedicalExamChecklist();

  const BODY_FONT = "Aptos";
  const BODY_SIZE = 20; // 10pt — tightened slightly to guarantee a single page with the larger top margin
  const ACCENT = "0E5E56";

  const checklistParagraph = (label: string, checked: boolean) =>
    new Paragraph({
      children: [
        new TextRun({ text: checked ? "☑ " : "☐ ", size: BODY_SIZE, font: BODY_FONT }),
        new TextRun({ text: label, size: BODY_SIZE, font: BODY_FONT }),
      ],
      spacing: { after: 150, line: 260 },
    });

  const fieldLine = (label: string, value: string, underline = false, before = 0) =>
    new Paragraph({
      children: [
        new TextRun({ text: `${label}: `, bold: true, size: BODY_SIZE, font: BODY_FONT }),
        new TextRun({ text: value || "________________________", size: BODY_SIZE, font: BODY_FONT }),
      ],
      spacing: { before, after: underline ? 180 : 130 },
      border: underline
        ? {
            bottom: {
              style: BorderStyle.SINGLE,
              size: 4,
              space: 6,
              color: "999999",
            },
          }
        : undefined,
    });

  const sectionHeading = (text: string, checkPrefix = false) =>
    new Paragraph({
      children: [
        ...(checkPrefix
          ? [new TextRun({ text: "✓ ", bold: true, size: 24, font: BODY_FONT, color: ACCENT })]
          : []),
        new TextRun({ text, bold: true, size: 24, font: BODY_FONT, color: "000000" }),
      ],
      spacing: { before: 260, after: 160 },
      border: {
        bottom: { style: BorderStyle.SINGLE, size: 6, space: 6, color: "CCCCCC" },
      },
    });

  // Pre-Employment Requirements — combined documents + medical exam checklist,
  // sourced directly from the app's checklist definitions and data.
  const documentsRequired: { label: string; checked: boolean }[] = (
    Object.keys(PRE_EMPLOYMENT_CHECKLIST_LABELS) as PreEmploymentChecklistKey[]
  ).map((key) => ({
    label: PRE_EMPLOYMENT_CHECKLIST_LABELS[key],
    checked: !!pre[key],
  }));

  const medicalRequirements: { label: string; checked: boolean }[] = (
    Object.keys(MEDICAL_EXAM_CHECKLIST_LABELS) as MedicalExamChecklistKey[]
  ).map((key) => ({
    label: MEDICAL_EXAM_CHECKLIST_LABELS[key],
    checked: !!med[key],
  }));

  const allDocsChecked = documentsRequired.every((d) => d.checked);
  const allMedChecked = medicalRequirements.every((d) => d.checked);
  const isComplete = allDocsChecked && allMedChecked;

  const remarksText = getLackingRequirements(employee).join("; ");

  // --- Left column: Employee info + Documents Required ---
  const leftColumn: InstanceType<typeof Paragraph>[] = [
    fieldLine("Employee Name", employee.name, true),
    fieldLine("Position", employee.position || "", true),
    fieldLine("Date Hired", employee.dateHired ? formatDate(employee.dateHired, "MMMM d, yyyy") : "", true),
    sectionHeading("PRE-EMPLOYMENT REQUIREMENTS", true),
    ...documentsRequired.map((d) => checklistParagraph(d.label, d.checked)),
  ];

  // --- Right column: Medical exam + Completion status ---
  const rightColumn: InstanceType<typeof Paragraph>[] = [
    new Paragraph({
      children: [
        new TextRun({
          text: "PRE-EMPLOYMENT MEDICAL EXAM (Original Copies)",
          bold: true,
          size: 24,
          font: BODY_FONT,
        }),
      ],
      spacing: { after: 200 },
    }),
    sectionHeading("MEDICAL REQUIREMENTS", true),
    ...medicalRequirements.map((d) => checklistParagraph(d.label, d.checked)),
    sectionHeading("COMPLETION STATUS"),
    checklistParagraph("Complete Requirements", isComplete),
    checklistParagraph("Incomplete Requirements", !isComplete),
    fieldLine("Remarks", ""),
    fieldLine("Realcognita email issued", employee.realcognitaEmail || "", false, 380),
    fieldLine("Biometrics number", employee.biometricsNo || "", false, 300),
    fieldLine("ID number", employee.companyIdNumber || "", false, 300),
    new Paragraph({
      children: [
        new TextRun({ text: "Checked By: ", size: BODY_SIZE, font: BODY_FONT }),
        new TextRun({ text: CHECKED_BY, bold: true, underline: {}, size: BODY_SIZE, font: BODY_FONT }),
      ],
      spacing: { before: 500, after: 240 },
    }),
    new Paragraph({
      children: [
        new TextRun({ text: "Date Checked: ", size: BODY_SIZE, font: BODY_FONT }),
        employee.dateHired
          ? new TextRun({
              text: formatDate(employee.dateHired, "MMMM dd, yyyy"),
              bold: true,
              underline: {},
              size: BODY_SIZE,
              font: BODY_FONT,
            })
          : new TextRun({ text: "_______________________", size: BODY_SIZE, font: BODY_FONT }),
      ],
      spacing: { before: 220 },
    }),
  ];

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: { font: BODY_FONT, size: BODY_SIZE },
        },
        heading1: {
          run: { font: BODY_FONT, size: 32, bold: true, color: "000000" },
          paragraph: { spacing: { after: 320 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 }, // A4 in twips
            margin: { top: 1620, right: 560, bottom: 560, left: 560 },
          },
        },
        children: [
          new Paragraph({
            text: "EMPLOYEE 201 FILE CHECKLIST",
            heading: HeadingLevel.HEADING_1,
            alignment: AlignmentType.CENTER,
            spacing: { after: 320 },
            border: {
              bottom: { style: BorderStyle.SINGLE, size: 10, space: 10, color: ACCENT },
            },
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 6, color: "BBBBBB" },
              bottom: { style: BorderStyle.SINGLE, size: 6, color: "BBBBBB" },
              left: { style: BorderStyle.SINGLE, size: 6, color: "BBBBBB" },
              right: { style: BorderStyle.SINGLE, size: 6, color: "BBBBBB" },
              insideHorizontal: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
              insideVertical: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
            },
            rows: [
              new TableRow({
                cantSplit: true,
                height: { value: 12200, rule: HeightRule.ATLEAST },
                children: [
                  new TableCell({
                    width: { size: 52, type: WidthType.PERCENTAGE },
                    margins: { top: 200, right: 300, bottom: 200, left: 300 },
                    verticalAlign: VerticalAlign.TOP,
                    children: leftColumn,
                  }),
                  new TableCell({
                    width: { size: 48, type: WidthType.PERCENTAGE },
                    margins: { top: 200, right: 300, bottom: 200, left: 300 },
                    verticalAlign: VerticalAlign.TOP,
                    borders: {
                      left: { style: BorderStyle.SINGLE, size: 6, color: "DDDDDD" },
                    },
                    children: rightColumn,
                  }),
                ],
              }),
            ],
          }),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  saveBlob(blob, `${employee.name} 201 Checklist.docx`);
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Replace every exact <w:t>EXACT</w:t> node's text with `replacement`. */
function replaceExactRunTextAll(xml: string, exact: string, replacement: string): string {
  const re = new RegExp(`(<w:t[^>]*>)${escapeRegExp(exact)}(</w:t>)`, "g");
  return xml.replace(re, (_m, open, close) => `${open}${escapeXml(replacement)}${close}`);
}

/** Replace each exact <w:t>EXACT</w:t> node's text in document order with the next value from `replacements`. */
function replaceExactRunTextSequential(xml: string, exact: string, replacements: string[]): string {
  const re = new RegExp(`(<w:t[^>]*>)${escapeRegExp(exact)}(</w:t>)`, "g");
  let i = 0;
  return xml.replace(re, (_m, open, close) => {
    const val = i < replacements.length ? replacements[i] : exact;
    i++;
    return `${open}${escapeXml(val)}${close}`;
  });
}

/** Replace everything from the first occurrence of `startAnchor` through the
 * next occurrence of `endAnchor` (inclusive of both) with `replacement`. */
function replaceSpan(xml: string, startAnchor: string, endAnchor: string, replacement: string): string {
  const startIdx = xml.indexOf(startAnchor);
  if (startIdx === -1) return xml;
  const endIdx = xml.indexOf(endAnchor, startIdx);
  if (endIdx === -1) return xml;
  const endOfSpan = endIdx + endAnchor.length;
  return xml.slice(0, startIdx) + replacement + xml.slice(endOfSpan);
}

/** Build a single clean <w:r> run with the given text, matching the COE
 * templates' base formatting (Arial 12pt), optionally bold/uppercase. */
function buildRun(text: string, opts: { bold?: boolean; upper?: boolean } = {}): string {
  const t = opts.upper ? text.toUpperCase() : text;
  const boldTag = opts.bold ? "<w:b/><w:bCs/>" : "";
  return `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${boldTag}<w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:t xml:space="preserve">${escapeXml(
    t
  )}</w:t></w:r>`;
}

/** Find every run of one-or-more consecutive yellow-highlighted <w:r> runs
 * (i.e. each "highlighted field" in a Word template) and replace each block,
 * in document order, with the corresponding pre-built run XML. */
function replaceHighlightedBlocksSequential(xml: string, replacements: string[]): string {
  const pattern =
    /(?:<w:r(?: [^>]*)?><w:rPr>(?:(?!<\/w:rPr>)[\s\S])*?<w:highlight w:val="yellow"\/>(?:(?!<\/w:rPr>)[\s\S])*?<\/w:rPr>(?:(?!<\/w:r>)[\s\S])*?<\/w:r>)+/g;
  let i = 0;
  return xml.replace(pattern, (match) => {
    const val = i < replacements.length ? replacements[i] : undefined;
    i++;
    return val === undefined ? match : val;
  });
}

/** How many yellow-highlighted blocks a template holds, for checking it still lines up. */
function countHighlightedBlocks(xml: string): number {
  const pattern =
    /(?:<w:r(?: [^>]*)?><w:rPr>(?:(?!<\/w:rPr>)[\s\S])*?<w:highlight w:val="yellow"\/>(?:(?!<\/w:rPr>)[\s\S])*?<\/w:rPr>(?:(?!<\/w:r>)[\s\S])*?<\/w:r>)+/g;
  return (xml.match(pattern) || []).length;
}

/** "9th of September 2026" style ordinal date. */
/** "2026-12-04" (the Date Issued picked) → that local date; nothing picked → today. */
function issuedOn(day?: string): Date {
  if (!day) return new Date();
  return new Date(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10));
}

function ordinalDateLong(date: Date): string {
  const day = date.getDate();
  const suffix =
    day % 10 === 1 && day !== 11
      ? "st"
      : day % 10 === 2 && day !== 12
      ? "nd"
      : day % 10 === 3 && day !== 13
      ? "rd"
      : "th";
  const month = date.toLocaleString("en-US", { month: "long" });
  return `${day}${suffix} of ${month} ${date.getFullYear()}`;
}

function salutationFor(gender?: string): string {
  return gender === "Male" ? "Mr." : gender === "Female" ? "Ms." : "Mr./Ms.";
}

function pronounFor(gender?: string): string {
  return gender === "Male" ? "He" : gender === "Female" ? "She" : "He/She";
}

function possessivePronounFor(gender?: string): string {
  return gender === "Male" ? "His" : gender === "Female" ? "Her" : "His/Her";
}

async function uploadCOEFile(blob: Blob, employeeId: string | undefined, filename: string) {
  if (!supabaseReady || !employeeId) return null;
  const path = `coe-files/${employeeId}/${Date.now()}-${filename}`;
  const { error } = await supabase.storage.from("files").upload(path, blob, { upsert: true });
  return error ? null : path;
}

export async function exportCOEWithPurposeDocx(
  employeeName: string,
  purpose: string,
  employee?: Employee,
  /** Date Issued, "yyyy-mm-dd": "Issued on 4th of December 2026 at Taguig City, Philippines." */
  issuedDay?: string
) {
  const blob = await fetch("/templates/coe-with-purpose.docx").then((r) => r.blob());
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(blob);
  const docPath = "word/document.xml";
  const file = zip.file(docPath);
  if (!file) {
    saveBlob(blob, `COE for ${purpose} - ${employeeName}.docx`);
    return;
  }
  let xml = await file.async("text");

  const salutation = salutationFor(employee?.gender);
  const pronoun = pronounFor(employee?.gender);
  const hiredDate = employee?.dateHired ? formatDate(employee.dateHired, "dd MMMM yyyy") : "";
  const compensation = employee?.totalMonthlyGrossCompensation || "0.00";
  const dateIssued = ordinalDateLong(issuedOn(issuedDay));

  xml = replaceHighlightedBlocksSequential(xml, [
    buildRun(purpose, { bold: true, upper: true }),
    buildRun(`${salutation} ${employeeName}`),
    buildRun(properCase(employee?.position || "")),
    buildRun(pronoun),
    buildRun(hiredDate),
    buildRun(compensation),
    buildRun(dateIssued),
  ]);

  // The template hardcodes "His latest compensation…" regardless of gender —
  // replace that literal "H"+"is" run pair with the correct possessive pronoun.
  xml = replaceSpan(
    xml,
    "<w:t>H</w:t></w:r>",
    '<w:t>is</w:t></w:r><w:r w:rsidR="00245C53"',
    `</w:r>${buildRun(possessivePronounFor(employee?.gender))}<w:r w:rsidR="00245C53"`
  );

  zip.file(docPath, withPesoFont(xml));
  await applyLetterheadToDocx(zip);
  const outBlob = await zip.generateAsync({
    type: "blob",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  const filename = `COE for ${purpose} - ${employeeName}.docx`;
  await uploadCOEFile(outBlob, employee?.id, filename);
  saveBlob(outBlob, filename);
}

export async function exportCOEResignedDocx(employeeName: string, employee?: Employee, issuedDay?: string) {
  const blob = await fetch("/templates/coe-resigned.docx").then((r) => r.blob());
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(blob);
  const docPath = "word/document.xml";
  const file = zip.file(docPath);
  if (!file) {
    saveBlob(blob, `COE_Resigned_${employeeName}.docx`);
    return;
  }
  let xml = await file.async("text");

  const salutation = salutationFor(employee?.gender);
  const hiredDate = employee?.dateHired ? formatDate(employee.dateHired, "MMMM dd, yyyy") : "";
  const lastDate = employee?.lastDay ? formatDate(employee.lastDay, "MMMM dd, yyyy") : "";
  const duration = [hiredDate, lastDate].filter(Boolean).join(" to ");
  const dateIssued = ordinalDateLong(issuedOn(issuedDay));

  xml = replaceHighlightedBlocksSequential(xml, [
    buildRun(`${salutation} ${employeeName}`),
    buildRun(properCase(employee?.position || "")),
    buildRun(duration),
    buildRun(dateIssued),
  ]);

  zip.file(docPath, withPesoFont(xml));
  await applyLetterheadToDocx(zip);
  const outBlob = await zip.generateAsync({
    type: "blob",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  const filename = `COE_Resigned_${employeeName}.docx`;
  await uploadCOEFile(outBlob, employee?.id, filename);
  saveBlob(outBlob, filename);
}

function firstNameOf(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  const idx = parts.findIndex((p) => /^[A-Za-z]\.$/.test(p));
  const givenNames = idx > 0 ? parts.slice(0, idx) : [parts[0]];
  return givenNames.join(" ") || fullName;
}

function buildRunSmall(text: string): string {
  return `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr><w:t xml:space="preserve">${escapeXml(
    text
  )}</w:t></w:r>`;
}

/**
 * Regularization W/Increase salary table (HR's "New Version"): Description | Previous
 * Compensation | New Compensation, amounts right-aligned, Basic Salary and Total rows in
 * the letterhead's mint green. Every cell carries its own borders so none go missing.
 */
function compensationComparisonTable(f: NonNullable<ReturnType<typeof regularizationFigures>>): string {
  const BORDER = "808080";
  const HEADER_FILL = "C9EEDC";
  const HIGHLIGHT_FILL = "E3F6EC";
  const edge = (side: string) => `<w:${side} w:val="single" w:sz="6" w:space="0" w:color="${BORDER}"/>`;
  const cellEdges = ["top", "left", "bottom", "right"].map(edge).join("");
  const tableEdges = ["top", "left", "bottom", "right", "insideH", "insideV"].map(edge).join("");
  const run = (text: string, bold = false) =>
    `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${bold ? "<w:b/><w:bCs/>" : ""}<w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
  const WIDTHS = [2500, 1250, 1250];
  const cell = (text: string, col: number, o: { fill?: string; bold?: boolean; align?: string } = {}) =>
    `<w:tc><w:tcPr><w:tcW w:w="${WIDTHS[col]}" w:type="pct"/><w:tcBorders>${cellEdges}</w:tcBorders>${
      o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : ""
    }<w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:spacing w:before="50" w:after="50"/><w:jc w:val="${o.align || "left"}"/></w:pPr>${run(
      text,
      o.bold
    )}</w:p></w:tc>`;
  const row = (label: string, before: string, after: string, o: { fill?: string; bold?: boolean } = {}) =>
    `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cell(label, 0, o)}${cell(`₱${before}`, 1, { ...o, align: "right" })}${cell(`₱${after}`, 2, {
      ...o,
      align: "right",
    })}</w:tr>`;
  const head = { fill: HEADER_FILL, bold: true, align: "center" };
  return [
    `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:jc w:val="center"/><w:tblBorders>${tableEdges}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="110" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr><w:tblGrid><w:gridCol w:w="4680"/><w:gridCol w:w="2340"/><w:gridCol w:w="2340"/></w:tblGrid>`,
    `<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>${cell("DESCRIPTION", 0, head)}${cell("PREVIOUS COMPENSATION", 1, head)}${cell("NEW COMPENSATION", 2, head)}</w:tr>`,
    row("Basic Salary", f.previousBasic, f.newBasic, { fill: HIGHLIGHT_FILL }),
    ...FIXED_ALLOWANCE_LINES.map((a) => row(a.label, a.amount, a.amount)),
    row("Total Monthly Gross Salary", f.previousGross, f.newGross, { fill: HIGHLIGHT_FILL, bold: true }),
    "</w:tbl>",
  ].join("");
}

/** Swaps the template table that contains `marker` for `table`. */
function replaceTableContaining(xml: string, marker: string, table: string): string {
  for (let i = xml.indexOf("<w:tbl>"); i >= 0; i = xml.indexOf("<w:tbl>", i + 1)) {
    const end = xml.indexOf("</w:tbl>", i) + "</w:tbl>".length;
    if (xml.slice(i, end).includes(marker)) return xml.slice(0, i) + table + xml.slice(end);
  }
  return xml;
}

export async function exportRegularizationWithIncreaseDocx(employee: Employee, issuedDay?: string) {
  const blob = await fetch("/templates/regularization-with-increase.docx").then((r) => r.blob());
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(blob);
  const docPath = "word/document.xml";
  const file = zip.file(docPath);
  const filename = `Regularization W/Increase (${employee.name})`;
  if (!file) {
    saveBlob(blob, `${filename}.docx`);
    return;
  }
  let xml = await file.async("text");

  const issued = issuedOn(issuedDay);
  const dateIssued = issued.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const regDate = employee.dateHired
    ? formatDate(addMonthsISOLocal(employee.dateHired, 6), "MMMM d, yyyy")
    : "";

  // Exactly the figures the employee page shows (applied raise or worked out from the %),
  // so the letter and the system always agree. With no increase on file the current
  // salary stands on both sides.
  const figures = regularizationFigures(employee) ?? {
    percent: "",
    increaseAmount: "",
    previousBasic: employee.basicSalary || "0.00",
    previousGross: employee.totalMonthlyGrossCompensation || "0.00",
    newBasic: employee.basicSalary || "0.00",
    newGross: employee.totalMonthlyGrossCompensation || "0.00",
    applied: false,
  };
  const newBasic = figures.newBasic;
  const newGross = figures.newGross;

  xml = replaceHighlightedBlocksSequential(xml, [
    buildRunSmall(dateIssued),
    buildRunSmall(employee.name),
    buildRunSmall(properCase(employee.position || "")),
    buildRunSmall(firstNameOf(employee.name)),
    buildRunSmall(regDate),
    buildRunSmall(newBasic),
    buildRunSmall(newGross),
    buildRunSmall(employee.name),
  ]);

  xml = replaceTableContaining(xml, "Rice Subsidy", compensationComparisonTable(figures));
  zip.file(docPath, withPesoFont(xml));
  await applyLetterheadToDocx(zip);
  const outBlob = await zip.generateAsync({
    type: "blob",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  saveBlob(outBlob, `${filename}.docx`);
}

export async function exportRegularizationNoIncreaseDocx(employee: Employee, issuedDay?: string) {
  const blob = await fetch("/templates/regularization-no-increase.docx").then((r) => r.blob());
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(blob);
  const docPath = "word/document.xml";
  const file = zip.file(docPath);
  const filename = `Regularization No Increase (${employee.name})`;
  if (!file) {
    saveBlob(blob, `${filename}.docx`);
    return;
  }
  let xml = await file.async("text");

  const issued = issuedOn(issuedDay);
  const dateIssued = issued.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const regDate = employee.dateHired
    ? formatDate(addMonthsISOLocal(employee.dateHired, 6), "MMMM d, yyyy")
    : "";

  xml = replaceHighlightedBlocksSequential(xml, [
    buildRunSmall(dateIssued),
    buildRunSmall(employee.name),
    buildRunSmall(properCase(employee.position || "")),
    buildRunSmall(firstNameOf(employee.name)),
    buildRunSmall(regDate),
    buildRunSmall(employee.name),
  ]);

  zip.file(docPath, withPesoFont(xml));
  await applyLetterheadToDocx(zip);
  const outBlob = await zip.generateAsync({
    type: "blob",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  saveBlob(outBlob, `${filename}.docx`);
}

function addMonthsISOLocal(iso: string, months: number): string {
  const d = new Date(iso);
  d.setMonth(d.getMonth() + months);
  return d.toISOString();
}

export async function listEmployeeCOEFiles(employeeId: string) {
  if (!supabaseReady) return [];
  const { data, error } = await supabase.storage.from("files").list(`coe-files/${employeeId}`, {
    limit: 100,
    sortBy: { column: "name", order: "desc" },
  });
  if (error || !data) return [];
  return data.filter((f) => f.name !== ".keep");
}

export async function downloadEmployeeCOEFile(employeeId: string, name: string) {
  if (!supabaseReady) return;
  const path = `coe-files/${employeeId}/${name}`;
  const { data } = await supabase.storage.from("files").createSignedUrl(path, 60);
  if (data?.signedUrl) window.open(data.signedUrl, "_blank");
}

export async function deleteEmployeeCOEFile(employeeId: string, name: string) {
  if (!supabaseReady) return;
  await supabase.storage.from("files").remove([`coe-files/${employeeId}/${name}`]);
}

/** Parse a "6:30am – 3:00pm" style shift string into ["6:30 a.m.", "3:00 p.m."]. */
function parseWorkingHours(shift?: string): [string, string] {
  if (!shift) return ["", ""];
  const parts = shift.split(/\s+to\s+|[–—-]/i).map((s) => s.trim());
  const toFormal = (t: string) => {
    const m = t.match(/(\d{1,2}:\d{2})\s*([ap])\.?m\.?/i);
    if (!m) return t;
    return `${m[1]} ${m[2].toLowerCase()}.m.`;
  };
  return [toFormal(parts[0] || ""), toFormal(parts[1] || "")];
}

/**
 * Layout clean-up for the Contract of Employment, which the taller letterhead re-flows:
 * - a numbered section heading ("8. 13th Month Pay" — short, underlined) stays on the
 *   same page as the text under it instead of being left alone at a page bottom;
 * - an empty numbered item (a stray "b." with nothing after it) is dropped;
 * - every paragraph keeps at least two lines together at page breaks.
 */
function tidyContractLayout(xml: string): string {
  const textOf = (p: string) => [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");
  // Word wants pPr children in schema order: pStyle, keepNext, …, widowControl, numPr, ….
  const addToPPr = (p: string, tags: string) => {
    if (/<w:pPr>/.test(p)) {
      return /<w:pPr><w:pStyle [^>]*\/>/.test(p)
        ? p.replace(/(<w:pPr><w:pStyle [^>]*\/>)/, `$1${tags}`)
        : p.replace("<w:pPr>", `<w:pPr>${tags}`);
    }
    return p.replace(/^<w:p(\s[^>]*)?>/, (open) => `${open}<w:pPr>${tags}</w:pPr>`);
  };
  let inSignOff = false;
  let afterHeading = false;
  let previousBlank = false;
  return xml.replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, (p) => {
    if (/<w:tbl[\s>]/.test(p) || /<w:sectPr/.test(p)) return p;
    const text = textOf(p).trim();
    const numbered = /<w:numPr>/.test(p);
    if (numbered && !text && !/<w:drawing|<w:pict|<w:fldChar/.test(p)) return "";
    // Runs of blank lines (spacing made for the old layout) shrink to one; the sign-off
    // keeps its blank lines, which are the space to sign in.
    const blank = !text && !/<w:drawing|<w:pict|<w:fldChar|<w:br /.test(p);
    if (blank && previousBlank && !inSignOff) return "";
    previousBlank = blank;
    const heading =
      text.length > 0 && text.length <= 60 && /<w:u w:val="(?!none)/.test(p) && (numbered || /^\d+\./.test(text));
    // The sign-off — from "Yours sincerely" to the employee's "I, … hereby sign" line —
    // stays together, so the two signatures never land on different pages.
    if (/^(yours sincerely|sincerely|very truly yours)/i.test(text)) inSignOff = true;
    // Blank lines between a heading and its text carry the keep too, or the chain breaks.
    const blankAfterHeading = afterHeading && !text;
    afterHeading = heading || blankAfterHeading;
    const keepWithNext = heading || blankAfterHeading || (inSignOff && !/hereby sign/i.test(text));
    if (/hereby sign/i.test(text)) inSignOff = false;
    const tags =
      (keepWithNext && !/<w:keepNext/.test(p) ? "<w:keepNext/>" : "") +
      (!/<w:keepNext|<w:keepLines|<w:pageBreakBefore|<w:framePr|<w:widowControl/.test(p) ? "<w:widowControl/>" : "");
    return tags ? addToPPr(p, tags) : p;
  });
}

/**
 * A numbered item that stops mid-sentence ("…for your own benefit or for the") with the
 * sentence carried on as the next item ("benefit of any other person…") is one item: the
 * second one's text joins the first (and the blank line between them goes).
 */
function joinSplitListItems(xml: string): string {
  const paras = [...xml.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)];
  const textOf = (p: string) => [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("").trim();
  const edits: { start: number; end: number; text: string }[] = [];
  for (let i = 0; i < paras.length; i++) {
    const a = paras[i];
    if (!/<w:numPr>/.test(a[0])) continue;
    const aText = textOf(a[0]);
    if (!aText || /[.;:,!?)"”]$/.test(aText)) continue;
    let j = i + 1;
    if (j < paras.length && !textOf(paras[j][0]) && !/<w:numPr>/.test(paras[j][0])) j++;
    const b = paras[j];
    if (!b || !/<w:numPr>/.test(b[0]) || !/^[a-z]/.test(textOf(b[0]))) continue;
    const runs = b[0].replace(/^<w:p(?:\s[^>]*)?>(?:<w:pPr>[\s\S]*?<\/w:pPr>)?/, "").replace(/<\/w:p>$/, "");
    const space = /\s$/.test(aText) ? "" : '<w:r><w:t xml:space="preserve"> </w:t></w:r>';
    edits.push({ start: a.index!, end: b.index! + b[0].length, text: a[0].replace(/<\/w:p>$/, `${space}${runs}</w:p>`) });
    i = j;
  }
  return edits.reverse().reduce((x, e) => x.slice(0, e.start) + e.text + x.slice(e.end), xml);
}

/** A font that has the ₱ glyph and sits well beside the contracts' Garamond. */
const PESO_FONT = "Times New Roman";
const PESO_RFONTS = `<w:rFonts w:ascii="${PESO_FONT}" w:eastAsia="${PESO_FONT}" w:hAnsi="${PESO_FONT}" w:cs="${PESO_FONT}"/>`;

/**
 * Garamond, which the contract templates are set in, has no ₱ — Word shows a box in its
 * place. Every ₱ is moved into a run of its own set in PESO_FONT; the text around it keeps
 * the template's font and formatting. A run with more than plain text in it (tabs, breaks)
 * is switched to PESO_FONT whole rather than split, so nothing in it is lost.
 */
function withPesoFont(xml: string): string {
  return xml.replace(/<w:r(?:\s[^>]*)?>(?:(?!<\/w:r>)[\s\S])*?<\/w:r>/g, (run) => {
    if (!run.includes("₱")) return run;
    const open = run.match(/^<w:r(?:\s[^>]*)?>/)![0];
    const rPr = run.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "<w:rPr></w:rPr>";
    const pesoRPr = /<w:rFonts\s[^>]*\/>/.test(rPr)
      ? rPr.replace(/<w:rFonts\s[^>]*\/>/, PESO_RFONTS)
      : rPr.replace("<w:rPr>", `<w:rPr>${PESO_RFONTS}`);
    const plain = run.match(
      /^<w:r(?:\s[^>]*)?>(?:<w:rPr>[\s\S]*?<\/w:rPr>)?<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t><\/w:r>$/
    );
    if (!plain) {
      return run.includes("<w:rPr>") ? run.replace(rPr, pesoRPr) : run.replace(open, open + pesoRPr);
    }
    return plain[1]
      .split("₱")
      .map(
        (text, i) =>
          (i > 0 ? `${open}${pesoRPr}<w:t>₱</w:t></w:r>` : "") +
          (text ? `${open}${rPr}<w:t xml:space="preserve">${text}</w:t></w:r>` : "")
      )
      .join("");
  });
}

export async function exportContractOfEmploymentDocx(employee: Employee) {
  let blob: Blob;
  if (supabaseReady) {
    const { data } = await supabase.storage
      .from("files")
      .download("templates/contract-of-employment.docx");
    blob = data || (await fetch("/templates/contract-of-employment.docx").then((r) => r.blob()));
  } else {
    blob = await fetch("/templates/contract-of-employment.docx").then((r) => r.blob());
  }

  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(blob);
  const docPath = "word/document.xml";
  const file = zip.file(docPath);
  if (!file) {
    saveBlob(blob, `${employee.name} Contract of Employment.docx`);
    return;
  }

  let xml = await file.async("text");

  const issueDate = employee.dateHired
    ? formatDate(employee.dateHired, "MMMM d, yyyy")
    : formatDate(todayISOString(), "MMMM d, yyyy");
  const hireDate = employee.dateHired ? formatDate(employee.dateHired, "MMMM d, yyyy") : "";

  xml = joinSplitListItems(tidyContractLayout(xml));

  // "Employee " immediately preceding "Fullname"/"Position" — drop the
  // literal "Employee " prefix so the placeholder reads as the real value.
  xml = replaceExactRunTextAll(xml, "Employee ", "");
  xml = replaceExactRunTextAll(xml, "Fullname", employee.name || "");
  xml = replaceExactRunTextAll(xml, "Position", employee.position || "");
  // Merged single-run placeholders.
  xml = replaceExactRunTextAll(xml, "Employee Position", employee.position || "");
  xml = replaceExactRunTextAll(xml, "Employee Name", employee.name || "");
  xml = replaceExactRunTextAll(xml, "Employee Address", employee.homeAddress || "");
  xml = replaceExactRunTextAll(xml, "Employee City", employee.homeCity || "");
  // Two "Month Day, Year" placeholders in document order: contract issue
  // date first, then the employment commencement (hire) date.
  xml = replaceExactRunTextSequential(xml, "Month Day, Year", [issueDate, hireDate]);

  // Compensation table amounts — "Basic Salary" row then "Total Monthly
  // Gross Compensation Income" row, each holding an identical "00,000.00"
  // placeholder run in that document order.
  const basicSalaryText = employee.basicSalary || "0.00";
  const totalGrossText = employee.totalMonthlyGrossCompensation || "0.00";
  xml = replaceExactRunTextSequential(xml, "00,000.00", [basicSalaryText, totalGrossText]);

  // 13th Month Pay clause references the total gross compensation, but its
  // amount run is fragmented into "₱" + "00" + ",000.00 " runs — collapse
  // that whole span into one clean run with the actual figure.
  xml = replaceSpan(
    xml,
    "<w:t>₱</w:t></w:r>",
    ",000.00 </w:t></w:r>",
    `<w:t>₱</w:t></w:r><w:r><w:rPr><w:rFonts w:ascii="Garamond" w:eastAsia="Garamond" w:hAnsi="Garamond" w:cs="Garamond"/><w:b/><w:bCs/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr><w:t xml:space="preserve">${escapeXml(
      totalGrossText
    )} </w:t></w:r>`
  );


  // Hours of Work — the "0:000 a.m. to 0:00 p.m" placeholder is fragmented
  // into a dozen single-character runs; collapse it into one clean run.
  const [workStart, workEnd] = parseWorkingHours(employee.workingHours);
  xml = replaceSpan(
    xml,
    `<w:t xml:space="preserve">Monday to Friday, </w:t></w:r>`,
    `<w:t>p.m</w:t></w:r><w:proofErr w:type="spellEnd"/>`,
    `<w:t xml:space="preserve">Monday to Friday, </w:t></w:r><w:r><w:rPr><w:rFonts w:ascii="Garamond" w:eastAsia="Garamond" w:hAnsi="Garamond" w:cs="Garamond"/><w:b/><w:bCs/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr><w:t xml:space="preserve">${escapeXml(
      workStart
    )} to ${escapeXml(workEnd)}</w:t></w:r>`
  );

  zip.file(docPath, withPesoFont(xml));
  await applyLetterheadToDocx(zip);
  const outBlob = await zip.generateAsync({
    type: "blob",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });

  saveBlob(outBlob, `${employee.name} Contract of Employment.docx`);
}

function todayISOString(): string {
  return new Date().toISOString();
}

/** Splits "7:30 AM to 4:30 PM" (or an en-dash form) into its two halves. */
function splitWorkingHours(shift?: string): [string, string] {
  const raw = (shift || "").trim();
  if (!raw) return ["", ""];
  const parts = raw.split(/\s+to\s+|[–—-]/i).map((p) => p.trim()).filter(Boolean);
  return [parts[0] || "", parts[1] || ""];
}

/**
 * The yellow fields of the Temporary Employment Contract (Reliever), in the order Word
 * lays them out. The filler walks the template's highlighted runs in document order, so
 * this list is the contract's spec — keep it in step with the template.
 */
export const RELIEVER_CONTRACT_FIELDS = [
  "Page 1 — date of agreement (hire date)",
  "Page 1 — employee full name",
  "Page 1 — home address and city",
  "Page 1 — employee position",
  "Page 1 — name of the employee being replaced",
  "Page 2 — covered from (hire date)",
  "Page 2 — covered until (end of contract)",
  "Page 2 — position being covered",
  "Page 2 — reason for coverage",
  "Page 2 — job duties",
  "Page 2 — work location",
  "Page 2 — employment commences on",
  "Page 2 — continues from",
  "Page 2 — until (end of contract)",
  "Page 3 — basic salary",
  "Page 3 — total monthly gross compensation",
  "Page 3 — working hours from",
  "Page 3 — working hours to",
  "Page 5 — employee full name",
] as const;

export async function uploadRelieverContractTemplate(file: File) {
  if (!supabaseReady) return { error: "Connect Supabase to host a custom template." };
  const { error } = await supabase.storage
    .from("files")
    .upload("templates/reliever-contract.docx", file, { upsert: true });
  return { error: error?.message || null };
}

export type RelieverContractResult = { expected: number; found: number };

/**
 * Fills the Temporary Employment Contract (Reliever) from the employee record and saves
 * it as Word. Only the highlighted placeholders are touched — the layout, wording and
 * branding of the template come through untouched.
 *
 * Returns how many highlighted blocks the template actually had, so the caller can warn
 * when a re-edited template no longer lines up rather than handing over a contract with
 * values in the wrong blanks.
 */
/**
 * A .docx is a zip, so its first two bytes are "PK". When a template has not been
 * uploaded the fetch falls through to the app's own 404 page and hands back HTML, which
 * JSZip reports as "Can't find end of central directory" — true, but useless to whoever
 * pressed the button. This turns that into something actionable.
 */
async function assertDocxTemplate(blob: Blob, label: string) {
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (head[0] !== 0x50 || head[1] !== 0x4b) {
    throw new Error(
      `The ${label} template has not been uploaded yet. Upload the Word (.docx) version of the form, then try again.`
    );
  }
}

export async function exportRelieverContractDocx(employee: Employee): Promise<RelieverContractResult> {
  let blob: Blob;
  if (supabaseReady) {
    const { data } = await supabase.storage.from("files").download("templates/reliever-contract.docx");
    blob = data || (await fetch("/templates/reliever-contract.docx").then((r) => r.blob()));
  } else {
    blob = await fetch("/templates/reliever-contract.docx").then((r) => r.blob());
  }
  await assertDocxTemplate(blob, "Reliever Contract");

  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(blob);
  const docPath = "word/document.xml";
  const file = zip.file(docPath);
  if (!file) {
    saveBlob(blob, `${employee.name}-Reliever Contract.docx`);
    return { expected: RELIEVER_CONTRACT_FIELDS.length, found: 0 };
  }

  let xml = await file.async("text");

  const longDate = (iso?: string) => (iso ? formatDate(iso, "MMMM d, yyyy") : "");
  const hireDate = longDate(employee.dateHired);
  const endDate = longDate(employee.relieverEndDate);
  // "174 Taal St. Grp 2 Post Proper Southside, Taguig City"
  const address = [employee.homeAddress, employee.homeCity].map((p) => (p || "").trim()).filter(Boolean).join(", ");
  const [hoursFrom, hoursTo] = splitWorkingHours(employee.workingHours);

  const values = [
    hireDate,
    employee.name || "",
    address,
    employee.position || "",
    employee.replacedEmployeeName || "",
    hireDate,
    endDate,
    employee.replacedPosition || "",
    employee.relieverReason || "",
    employee.replacedJobDuties || "",
    employee.workLocation || DEFAULT_WORK_LOCATION,
    hireDate,
    hireDate,
    endDate,
    employee.basicSalary || "0.00",
    employee.totalMonthlyGrossCompensation || "0.00",
    hoursFrom,
    hoursTo,
    employee.name || "",
  ];

  const found = countHighlightedBlocks(xml);
  xml = replaceHighlightedBlocksSequential(xml, values.map((v) => buildRun(v)));

  zip.file(docPath, withPesoFont(xml));
  await applyLetterheadToDocx(zip);
  const outBlob = await zip.generateAsync({
    type: "blob",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  saveBlob(outBlob, `${employee.name}-Reliever Contract.docx`);
  return { expected: values.length, found };
}

export async function uploadContractTemplate(file: File) {
  if (!supabaseReady) return { error: "Connect Supabase to host a custom template." };
  const { error } = await supabase.storage
    .from("files")
    .upload("templates/contract-of-employment.docx", file, { upsert: true });
  return { error: error?.message || null };
}

export async function exportEndorsementLetterDocx(employee: Employee) {
  const { Document, Packer, Paragraph, TextRun, AlignmentType, BorderStyle } = await import("docx");

  const FONT = "Arial";
  const SIZE = 20; // 10pt, matches the source template
  const dateText = employee.dateHired ? formatDate(employee.dateHired, "MMMM d, yyyy") : "";

  const bold = (text: string, extra: Partial<{ size: number }> = {}) =>
    new TextRun({ text, bold: true, font: FONT, size: extra.size || SIZE });
  const plain = (text: string) => new TextRun({ text, font: FONT, size: SIZE });

  const doc = new Document({
    numbering: {
      config: [
        {
          reference: "endorsement-list",
          levels: [
            {
              level: 0,
              format: "decimal",
              text: "%1.",
              alignment: AlignmentType.START,
              style: { paragraph: { indent: { left: 540, hanging: 300 } } },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          page: { margin: { top: 2500, right: 1080, bottom: 1440, left: 1080 } },
        },
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 320 },
            children: [bold("ENDORSEMENT LETTER", { size: 24 })],
          }),
          new Paragraph({
            children: [bold(`Date: ${dateText}`)],
            spacing: { after: 480 },
          }),
          // One centred line with a rule under it, instead of the title split over two
          // lines above a row of underscores.
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [bold("Opening of Payroll Accounts for Employees of Realcognita Inc.", { size: 22 })],
            border: { bottom: { style: BorderStyle.SINGLE, size: 8, space: 6, color: "000000" } },
            spacing: { after: 400 },
          }),
          new Paragraph({
            children: [plain("Dear Branch Manager Mr. Paul D. Joseph")],
            spacing: { after: 240 },
          }),
          new Paragraph({
            children: [
              plain("Please be advised that "),
              bold("Realcognita Inc."),
              plain(" has an existing payroll arrangement with BDO "),
              bold("University Parkway"),
              plain(" branch."),
            ],
            spacing: { after: 240 },
          }),
          new Paragraph({
            children: [
              plain("In view thereof, kindly assist the bearer of this letter as an employee of "),
              bold("Realcognita Inc."),
              plain(" who shall open a payroll account with your branch."),
            ],
            spacing: { after: 280 },
          }),
          new Paragraph({
            children: [plain("EMPLOYEE\u2019S NAME:\t"), plain(employee.name || "")],
            spacing: { after: 80 },
          }),
          new Paragraph({
            children: [plain("EMPLOYEE NUMBER:\t"), plain(employee.companyIdNumber || "")],
            spacing: { after: 280 },
          }),
          new Paragraph({
            children: [
              bold("Realcognita Inc."),
              plain(" employee should present the following along with this endorsement letter:"),
            ],
            spacing: { after: 140 },
          }),
          new Paragraph({
            numbering: { reference: "endorsement-list", level: 0 },
            children: [plain("Valid ID (follow existing policy)")],
            spacing: { after: 260 },
          }),
          new Paragraph({
            children: [
              plain(
                "Kindly ensure that the above-mentioned account opening requirement is submitted.  For any inquiries/clarifications, you may call Branch Head/Marketing Officer of "
              ),
              bold("University Parkway"),
              plain(" branch at tel no. "),
              bold("(02) 403-8158."),
            ],
            spacing: { after: 280 },
          }),
          new Paragraph({
            children: [plain("Thank you very much.")],
            spacing: { after: 700 },
          }),
          new Paragraph({
            children: [plain("_________________________________________")],
            spacing: { after: 60 },
          }),
          new Paragraph({ children: [bold("Joanne D. Ortuoste")], spacing: { after: 40 } }),
          new Paragraph({ children: [bold("VP \u2013 Finance & Administration")], spacing: { after: 40 } }),
          new Paragraph({ children: [bold("Realcognita Inc.")] }),
        ],
      },
    ],
  });

  const blob = await withLetterhead(await Packer.toBlob(doc));
  saveBlob(blob, `${employee.name} Endorsement Letter.docx`);
}

/** "Hazel E. Bayani" for the notice: given name(s), middle initial, surname. */
export function probationNoticeName(employee: Employee): { full: string; first: string; fileName: string } {
  const { surname, first, middleInitial } = employeeNameParts(employee);
  const full = [first, middleInitial, surname].filter(Boolean).join(" ") || employee.name;
  const fileName = [first, surname].filter(Boolean).join(" ") || employee.name;
  return { full, first: first || full, fileName };
}

/**
 * Notice of Termination of Probationary Employment, laid out like the HR template: the
 * TO / FROM / DATE / RE block over a rule, the letter, then Prepared / Verified / Noted /
 * Received by. Only the name and the two dates change; everything else is fixed text.
 */
export async function exportProbationTerminationDocx(
  employee: Employee,
  noticeDate: string,
  effectiveDate: string
) {
  const { Document, Packer, Paragraph, TextRun, AlignmentType, BorderStyle, TabStopType } = await import("docx");
  const FONT = "Arial";
  const SIZE = 22; // 11pt
  // Names are often saved in capitals; the letter writes them "Paul Joshua D. Carreon".
  const names = probationNoticeName(employee);
  const full = properCase(names.full);
  const first = properCase(names.first);
  const fileName = properCase(names.fileName);
  const LINE = 276; // 1.15 line spacing
  const noticeText = formatDate(noticeDate, "MMMM dd, yyyy").toUpperCase();
  const effectiveText = formatDate(effectiveDate, "MMMM d, yyyy");

  const run = (text: string, bold = false) => new TextRun({ text, bold, font: FONT, size: SIZE });
  const TAB = 1440;
  const headerLine = (label: string, value: string, last = false) =>
    new Paragraph({
      tabStops: [{ type: TabStopType.LEFT, position: TAB }],
      spacing: { after: last ? 240 : 320 },
      border: last ? { bottom: { style: BorderStyle.SINGLE, size: 12, space: 2, color: "000000" } } : undefined,
      children: [run(label, true), new TextRun({ text: `\t: ${value}`, bold: true, font: FONT, size: SIZE })],
    });
  const body = (text: string) =>
    new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { after: 240, line: LINE }, children: [run(text)] });
  const signature = (label: string, name: string, title?: string) => [
    new Paragraph({ spacing: { after: 400 }, keepNext: true, children: [run(label)] }),
    new Paragraph({ keepNext: true, keepLines: true, children: [run("_____________________")] }),
    new Paragraph({ keepNext: !!title, children: [run(name)] }),
    ...(title ? [new Paragraph({ spacing: { after: 200 }, children: [run(title)] })] : []),
  ];

  const doc = new Document({
    sections: [
      {
        properties: { page: { margin: { top: 2400, right: 1440, bottom: 1440, left: 1440 } } },
        children: [
          headerLine("TO", full.toUpperCase()),
          headerLine("FROM", "HR DEPARTMENT"),
          headerLine("DATE", noticeText),
          headerLine("RE", "NOTICE OF TERMINATION OF PROBATIONARY EMPLOYMENT", true),
          new Paragraph({ spacing: { before: 120, after: 240, line: LINE }, children: [run(`Dear ${first},`)] }),
          body(
            `We are writing to inform you about the outcome of your probationary employment with the company. After a thorough review of your employment during the probationary period, we regret to inform you that you did not meet the standards required for continued employment. As a result, your employment with the company will end effective ${effectiveText}.`
          ),
          body(
            "Please ensure that all company property in your possession, including keys and any other items under your custody or control, is returned to the company on or before your last working day."
          ),
          body(
            "We appreciate the time and effort you have allocated during your tenure, and we wish you the best in your future endeavors."
          ),
          ...signature("Prepared by:", "Hazel E. Bayani", "HR Admin"),
          ...signature("Verified by:", "Paula J. Paguntalan", "Senior HR Officer"),
          ...signature("Noted by:", "Lucia Bury", "Global Operations & Customer Solutions Manager"),
          ...signature("Received by:", full),
          new Paragraph({ spacing: { before: 80 }, children: [run("Date: ________________")] }),
        ],
      },
    ],
  });

  const blob = await withLetterhead(await Packer.toBlob(doc));
  const filename = `Notice of Termination of Probationary - ${fileName.replace(/[\\/:*?"<>|]/g, "")}.docx`;
  await uploadCOEFile(blob, employee.id, filename);
  saveBlob(blob, filename);
}


/** "Team Simonds BGC (Arch 1 & Simonds WA)" → "Simonds BGC", as the letter prints it. */
export function teamLetterLabel(team: string): string {
  return team.replace(/^Team\s+/i, "").replace(/\s*\(.*\)\s*$/, "").trim();
}

/**
 * Notification of Lateral Transfer, laid out like the HR template: date, name and the
 * position held before the move, the effective date, the new position with the old one in
 * brackets, the new department/team, Lucia's sign-off and the employee's acceptance line.
 */
export async function exportLateralTransferDocx(
  employee: Employee,
  t: {
    documentDate: string;
    effectiveDate: string;
    previousPosition: string;
    newPosition: string;
    departmentTeam: string;
    salutation: string;
  }
) {
  const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    AlignmentType,
    BorderStyle,
    Table,
    TableRow,
    TableCell,
    WidthType,
  } = await import("docx");
  const FONT = "Arial";
  const SIZE = 22; // 11pt
  const full = properCase(probationNoticeName(employee).full);
  const previousPosition = properCase(t.previousPosition);
  const newPosition = properCase(t.newPosition);
  const salutation = properCase(t.salutation);
  const departmentTeam = properCase(t.departmentTeam);
  const LINE = 276; // 1.15 line spacing, a little more air than single
  const run = (text: string, bold = false) => new TextRun({ text, bold, font: FONT, size: SIZE });
  const line = (text: string, after = 0, bold = false) =>
    new Paragraph({ spacing: { after, line: LINE }, children: [run(text, bold)] });
  const body = (text: string, after: number) =>
    new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { after, line: LINE }, children: [run(text)] });

  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const rule = { style: BorderStyle.SINGLE, size: 6, color: "000000" };
  const cell = (children: InstanceType<typeof Paragraph>[], width: number, ruled: boolean) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      borders: { top: ruled ? rule : none, bottom: none, left: none, right: none },
      children,
    });

  const doc = new Document({
    sections: [
      {
        properties: { page: { margin: { top: 2400, right: 1440, bottom: 1440, left: 1440 } } },
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 480 },
            children: [run("NOTIFICATION OF LATERAL TRANSFER", true)],
          }),
          line(`Date: ${formatDate(t.documentDate, "MMMM d, yyyy")}`, 320),
          line(full),
          line(previousPosition, 320),
          line(`Dear ${salutation},`, 280),
          body(
            `We are pleased to inform you that, effective ${formatDate(t.effectiveDate, "MMMM dd, yyyy")}, your employment details with Realcognita Inc. have been updated as follows:`,
            480
          ),
          line("POSITION:", 60, true),
          new Paragraph({
            spacing: { after: 320, line: LINE },
            children: [
              run(newPosition),
              ...(previousPosition && previousPosition !== newPosition ? [run(` (previously ${previousPosition})`)] : []),
            ],
          }),
          line(`DEPARTMENT/TEAM: ${departmentTeam}`, 480, true),
          body(
            "This update reflects a lateral transfer/designation change. There will be no change to your employment status, salary, benefits or other terms and conditions of your employment, unless otherwise communicated in writing.",
            480
          ),
          body(
            "All other terms and conditions of your employment not specifically amended by this letter shall remain unchanged and in full force and effect.",
            280
          ),
          line("We look forward to your continued success!", 280),
          new Paragraph({ spacing: { after: 480 }, keepNext: true, children: [run("Yours sincerely,")] }),
          new Paragraph({ keepNext: true, children: [run("______________________________")] }),
          new Paragraph({ keepNext: true, children: [run("Lucia Bury")] }),
          new Paragraph({ keepNext: true, spacing: { after: 720 }, children: [run("Global Operations Manager")] }),
          new Table({
            width: { size: 8550, type: WidthType.DXA },
            columnWidths: [6250, 360, 1940],
            borders: {
              top: none,
              bottom: none,
              left: none,
              right: none,
              insideHorizontal: none,
              insideVertical: none,
            },
            rows: [
              new TableRow({
                cantSplit: true,
                children: [
                  cell(
                    [
                      new Paragraph({
                        indent: { left: 120 },
                        children: [
                          run(
                            `I, ${full}, hereby sign and accept this letter and the terms and conditions contained herein.`
                          ),
                        ],
                      }),
                    ],
                    6250,
                    true
                  ),
                  cell([new Paragraph({ children: [] })], 360, false),
                  cell([new Paragraph({ alignment: AlignmentType.CENTER, children: [run("Date")] })], 1940, true),
                ],
              }),
            ],
          }),
        ],
      },
    ],
  });

  const blob = await withLetterhead(await Packer.toBlob(doc));
  saveBlob(blob, `Lateral Transfer - ${full.replace(/[\\/:*?"<>|]/g, "")}.docx`);
}

/**
 * A printable Employee Information slip: the six details HR hands on, Calibri 12 inside a
 * bordered box, with a dashed outer edge to cut along. Built from the employee record as
 * it is saved, so it always matches the profile — nothing is typed in by hand.
 */
export async function exportEmployeeInfoSlipDocx(employee: Employee, details: { client: string }) {
  const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    AlignmentType,
    BorderStyle,
    Table,
    TableRow,
    TableCell,
    WidthType,
    VerticalAlign,
  } = await import("docx");

  const FONT = "Calibri";
  const SIZE = 24; // 12pt, in half-points
  const LINE = { style: BorderStyle.SINGLE, size: 6, color: "808080" };
  const CUT = { style: BorderStyle.DASHED, size: 12, color: "000000" };

  const applicantType =
    employee.applicantType === "new"
      ? "New Applicant"
      : employee.applicantType === "replacement"
        ? "Replacement"
        : "";
  const fields: [string, string][] = [
    ["Full Name", employee.name || ""],
    ["Position", employee.position || ""],
    ["Department", employee.department || ""],
    ["Client", details.client],
    ["Immediate Supervisor", employee.immediateSupervisor || ""],
    ["Applicant Type", applicantType],
    ["Hired/Onboarding Date", employee.dateHired ? formatDate(employee.dateHired, "MMMM d, yyyy") : ""],
  ];

  const text = (value: string, bold = false) =>
    new Paragraph({ children: [new TextRun({ text: value, bold, font: FONT, size: SIZE })] });
  const cellMargins = { top: 120, bottom: 120, left: 160, right: 160 };

  const detailsTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: LINE,
      bottom: LINE,
      left: LINE,
      right: LINE,
      insideHorizontal: LINE,
      insideVertical: LINE,
    },
    rows: fields.map(
      ([label, value]) =>
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: 35, type: WidthType.PERCENTAGE },
              margins: cellMargins,
              verticalAlign: VerticalAlign.CENTER,
              children: [text(label, true)],
            }),
            new TableCell({
              width: { size: 65, type: WidthType.PERCENTAGE },
              margins: cellMargins,
              verticalAlign: VerticalAlign.CENTER,
              children: [text(value)],
            }),
          ],
        })
    ),
  });

  // The slip: a dashed box (the cut line) with generous padding around the title and table,
  // so cutting along the dashes leaves a clean margin around the details.
  const slip = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: { top: CUT, bottom: CUT, left: CUT, right: CUT, insideHorizontal: CUT, insideVertical: CUT },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            margins: { top: 360, bottom: 360, left: 360, right: 360 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: 240 },
                children: [new TextRun({ text: "EMPLOYEE INFORMATION", bold: true, font: FONT, size: SIZE })],
              }),
              detailsTable,
            ],
          }),
        ],
      }),
    ],
  });

  const doc = new Document({
    styles: { default: { document: { run: { font: FONT, size: SIZE } } } },
    sections: [
      {
        properties: { page: { margin: { top: 1080, bottom: 1080, left: 1080, right: 1080 } } },
        children: [slip],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  saveBlob(blob, `${employee.name} - Employee Information.docx`);
}
