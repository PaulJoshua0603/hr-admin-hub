/**
 * Grocery Package receiving record as one landscape Word document: every team's signing
 * table, two columns to a page so the whole roster fits in about three pages.
 */
import type { Employee } from "@/types";
import { groceryFullName, groceryNote, type GrocerySheet } from "@/lib/groceryPackage";

/**
 * Employees whose Grocery Package line shows the position held before their latest move
 * (HR's call, for this export only): Emerson Hernandez.
 */
const SHOW_PREVIOUS_POSITION = [/\bemerson\b.*\bhernandez\b/i, /\bhernandez\b.*\bemerson\b/i];

function positionFor(e: Employee): string {
  if (SHOW_PREVIOUS_POSITION.some((re) => re.test(e.name || ""))) {
    const lateral = [...(e.lateralTransfers || [])].sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0];
    return lateral?.previousPosition || e.rehire?.previousPosition || e.position || "";
  }
  return e.position || "";
}

/** The two signing documents built from the same team tables. */
export type AttendanceDocKind = "grocery" | "yearEnd";
export const ATTENDANCE_DOC_TITLES: Record<AttendanceDocKind, { heading: string; file: string }> = {
  grocery: { heading: "GROCERY PACKAGE — ACKNOWLEDGEMENT OF RECEIPT", file: "Grocery" },
  yearEnd: { heading: "ATTENDANCE — YEAR-END CELEBRATION", file: "Attendance for Year-End Celebration" },
};

export async function buildGroceryPackageDocx(
  groups: GrocerySheet[],
  asOf: string,
  kind: AttendanceDocKind = "grocery"
): Promise<Blob> {
  const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    Table,
    TableRow,
    TableCell,
    WidthType,
    BorderStyle,
    AlignmentType,
    VerticalAlign,
    PageOrientation,
    HeightRule,
    ShadingType,
    Header,
  } = await import("docx");

  const FONT = "Arial";
  const SIZE = 13; // 6.5pt: ~54 signing rows per column
  // Column widths (twips) inside one newspaper column of a landscape A4 page.
  const W = [380, 720, 2450, 2850, 1400];
  const TOTAL_W = W.reduce((a, b) => a + b, 0);
  const line = { style: BorderStyle.SINGLE, size: 4, color: "9CA3AF" };
  const borders = { top: line, bottom: line, left: line, right: line };
  const run = (text: string, opts: { bold?: boolean; color?: string; size?: number; italic?: boolean } = {}) =>
    new TextRun({ text, font: FONT, size: opts.size ?? SIZE, bold: opts.bold, color: opts.color, italics: opts.italic });
  const cell = (
    text: string,
    width: number,
    opts: { bold?: boolean; center?: boolean; fill?: string; color?: string; span?: number } = {}
  ) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      columnSpan: opts.span,
      borders,
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 10, bottom: 10, left: 60, right: 60 },
      shading: opts.fill ? { type: ShadingType.CLEAR, color: "auto", fill: opts.fill } : undefined,
      children: [
        new Paragraph({
          alignment: opts.center ? AlignmentType.CENTER : AlignmentType.LEFT,
          spacing: { before: 0, after: 0, line: 200, lineRule: "auto" },
          children: [run(text, { bold: opts.bold, color: opts.color })],
        }),
      ],
    });

  const titleRow = (text: string, fill = "0E5E56", color = "FFFFFF") =>
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: [cell(text, TOTAL_W, { bold: true, fill, color, span: 5 })],
    });
  const headerRow = () =>
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: ["No.", "ID No.", "Full Name", "Position", "Signature"].map((h, i) =>
        cell(h, W[i], { bold: true, center: i === 0, fill: "E4F0EE" })
      ),
    });
  const personRow = (e: Employee, n: number) => {
    const vietnam = !!groceryNote(e);
    return new TableRow({
      cantSplit: true,
      height: { value: 192, rule: HeightRule.ATLEAST }, // room to sign
      children: [
        cell(String(n), W[0], { center: true }),
        cell(vietnam ? "VIETNAM" : e.companyIdNumber || "", W[1], { fill: vietnam ? "FDE68A" : undefined }),
        cell(groceryFullName(e), W[2]),
        cell(positionFor(e), W[3]),
        cell("", W[4]),
      ],
    });
  };
  const totalRow = (label: string) =>
    new TableRow({
      cantSplit: true,
      children: [cell(label, TOTAL_W, { bold: true, span: 5, fill: "FFFF00" })],
    });

  const children: (InstanceType<typeof Table> | InstanceType<typeof Paragraph>)[] = [];
  groups.forEach((g) => {
    const rows = [
      titleRow(`${g.title.toUpperCase()}  ·  ${g.employees.length} Employee${g.employees.length === 1 ? "" : "s"}`),
      headerRow(),
      ...g.employees.map((e, i) => personRow(e, i + 1)),
      totalRow(`Total: ${g.employees.length}`),
    ];
    // Admin & HR: the people who sign here without being on the team (Leadership,
    // Management), numbered with their own total.
    if (g.appended.length > 0) {
      rows.push(titleRow("Also signing on this sheet", "E4F0EE", "0A2E2A"));
      g.appended.forEach(({ employee }, i) => rows.push(personRow(employee, i + 1)));
      rows.push(totalRow(`Total: ${g.appended.length}`));
    }
    children.push(
      new Table({ width: { size: TOTAL_W, type: WidthType.DXA }, columnWidths: W, rows }),
      new Paragraph({ spacing: { after: 40 }, children: [run("", { size: 6 })] })
    );
  });

  const doc = new Document({
    // Empty cells (Signature) would otherwise take Word's 11pt line and make every row taller.
    styles: { default: { document: { run: { font: FONT, size: SIZE }, paragraph: { spacing: { before: 0, after: 0 } } } } },
    sections: [
      {
        properties: {
          page: {
            size: { orientation: PageOrientation.LANDSCAPE, width: 11906, height: 16838 },
            margin: { top: 560, bottom: 360, left: 420, right: 420, header: 200 },
          },
          column: { count: 2, space: 300 },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  run(ATTENDANCE_DOC_TITLES[kind].heading, { bold: true, size: 20, color: "0A2E2A" }),
                  run(`     As of ${asOf}`, { size: 16, color: "6B7280", italic: true }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });
  return Packer.toBlob(doc);
}
