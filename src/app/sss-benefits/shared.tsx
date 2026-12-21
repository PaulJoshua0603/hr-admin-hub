"use client";

import { useMemo, useState } from "react";
import type { Employee } from "@/types";
import { formatAmount, parseAmount } from "@/types";
import { EmployeeNameInput } from "@/components/EmployeeNameInput";
import { Input } from "@/components/ui";
import { employeeNameParts } from "@/lib/employeeNamePdf";
import { ssDigits, SSS_LOGS_KEY, type SssBenefitLog, type SssContributionMonth } from "@/lib/sss/compute";
import { useSupabaseStore } from "@/lib/useSupabaseStore";

export const peso = (n: number | null | undefined) => (n === null || n === undefined ? "" : formatAmount(n));
export const num = (s: string) => (s.trim() === "" ? null : parseAmount(s));

const nameKey = (s: string) =>
  s
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z, ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Who the computation is for: the name picked from the suggestions fills the SSS Number
 * and Employee Number from the record (the SSS Number falls back to the contribution
 * list, matched by name, and can always be typed in). Contributions are then read by
 * SSS Number from the uploaded monthly lists.
 */
export function useEmployeeSss(employees: Employee[], months: SssContributionMonth[]) {
  const [name, setName] = useState("");
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [sss, setSss] = useState("");
  const [sssSource, setSssSource] = useState<"" | "record" | "list" | "manual">("");
  const [employeeNo, setEmployeeNo] = useState("");

  /** Name on the SSS list for this employee: "SURNAME, FIRST M". */
  function findOnList(e: Employee): string {
    const { surname, first } = employeeNameParts(e);
    if (!surname || !first) return "";
    const want = nameKey(`${surname}, ${first}`);
    for (const m of [...months].sort((a, b) => b.month.localeCompare(a.month))) {
      const hit = m.rows.find((r) => nameKey(r.name).startsWith(want));
      if (hit) return hit.ssNumber;
    }
    return "";
  }

  function select(id: string) {
    const e = employees.find((x) => x.id === id) || null;
    setEmployee(e);
    if (!e) return;
    setName(e.name);
    setEmployeeNo(e.companyIdNumber || "");
    const own = (e.sssNo || "").trim();
    const fromList = own ? "" : findOnList(e);
    setSss(own || fromList);
    setSssSource(own ? "record" : fromList ? "list" : "");
  }

  /** Month "2026-06" → that employee's Total Contribution on the list (SS + EC). */
  const byMonth = useMemo(() => {
    const digits = ssDigits(sss);
    const map = new Map<string, number>();
    if (digits.length < 8) return map;
    months.forEach((m) => {
      const row = m.rows.find((r) => ssDigits(r.ssNumber) === digits);
      if (row) map.set(m.month, row.total);
    });
    return map;
  }, [sss, months]);

  const sssNote =
    sssSource === "record"
      ? "From the employee record"
      : sssSource === "list"
        ? "Found on the SSS contribution list by name"
        : sssSource === "manual"
          ? "Entered manually"
          : employee
            ? "Not on record — type it in"
            : "";
  /** Each field on its own, for layouts that place them separately (the Excel-style sheet). */
  const parts = {
    name: (
      <EmployeeNameInput
        value={name}
        onChange={(v) => {
          setName(v);
          setEmployee(null);
        }}
        onSelect={(entry) => select(entry.id)}
        placeholder="Start typing the employee's name"
      />
    ),
    sss: (
      <Input
        value={sss}
        placeholder="e.g. 34-6722292-3"
        onChange={(e) => {
          setSss(e.target.value);
          setSssSource("manual");
        }}
      />
    ),
    employeeNo: <Input value={employeeNo} onChange={(e) => setEmployeeNo(e.target.value)} />,
    sssNote,
  };

  const fields = (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <label className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
        Name
        <EmployeeNameInput
          value={name}
          onChange={(v) => {
            setName(v);
            setEmployee(null);
          }}
          onSelect={(entry) => select(entry.id)}
          placeholder="Start typing the employee's name"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
        SSS Number
        <Input
          value={sss}
          placeholder="e.g. 34-6722292-3"
          onChange={(e) => {
            setSss(e.target.value);
            setSssSource("manual");
          }}
        />
        <span className="text-[11px] font-normal">
          {sssSource === "record"
            ? "From the employee record"
            : sssSource === "list"
              ? "Not on the employee record — found on the SSS contribution list by name"
              : sssSource === "manual"
                ? "Entered manually"
                : employee
                  ? "Not on record — type it in"
                  : ""}
        </span>
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
        Employee Number
        <Input value={employeeNo} onChange={(e) => setEmployeeNo(e.target.value)} />
      </label>
    </div>
  );

  return { name, employee, sss, employeeNo, byMonth, fields, parts };
}

/** An Excel-like section title bar. */
export function SheetTitle({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-accent px-4 py-2.5 text-center font-premium text-base font-bold tracking-wide text-white">
      {children}
    </div>
  );
}

export function Block({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-xl border border-border ${className}`}>
      <div className="bg-accent-soft px-3 py-2 text-center text-xs font-bold uppercase tracking-wider text-accent">{title}</div>
      {children}
    </div>
  );
}

/* -------------------------------------------------- manual contributions */

/** Contributions typed in for an employee (e.g. from a previous employer), kept per SSS Number. */
export type SssManualEntry = { id: string; months: Record<string, number>; updatedAt: string };
export const SSS_MANUAL_KEY = "hr_sss_manual";

/**
 * The months HR typed in for one employee, saved so they are there next time. Keyed by SSS
 * Number (digits only), or by name while no SSS Number is known.
 */
export function useManualContributions(sss: string, name: string) {
  const { items, setItems } = useSupabaseStore<SssManualEntry>(SSS_MANUAL_KEY, []);
  const digits = ssDigits(sss);
  const id = digits.length >= 8 ? digits : name.trim() ? `name:${name.trim().toLowerCase()}` : "";
  const months = (id && items.find((x) => x.id === id)?.months) || {};

  function write(next: Record<string, number>) {
    if (!id) return;
    const rest = items.filter((x) => x.id !== id);
    void setItems(Object.keys(next).length ? [...rest, { id, months: next, updatedAt: new Date().toISOString() }] : rest);
  }
  return {
    ready: !!id,
    months,
    get: (m: string): number | null => (m in months ? months[m] : null),
    set: (m: string, value: number | null) => {
      const next = { ...months };
      if (value === null) delete next[m];
      else next[m] = value;
      write(next);
    },
    setMany: (entries: Record<string, number>) => write({ ...months, ...entries }),
    clear: () => write({}),
  };
}

/* ---------------------------------------------------------- saved records */

/** Saves a computation to the SSS Benefits records (shown in Reports → Reports by Date). */
export function useBenefitLogs() {
  const { items, add } = useSupabaseStore<SssBenefitLog>(SSS_LOGS_KEY, []);
  return {
    logs: items,
    save: (log: Omit<SssBenefitLog, "id" | "createdAt">) =>
      add({ ...log, id: `${log.type}-${Date.now()}`, createdAt: new Date().toISOString() }),
  };
}
