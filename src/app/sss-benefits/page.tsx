"use client";

import { useState } from "react";
import { useSupabaseStore } from "@/lib/useSupabaseStore";
import { Button, Card, SectionHeading } from "@/components/ui";
import type { Employee } from "@/types";
import {
  DEFAULT_SSS_REFERENCE,
  SSS_CONTRIBUTIONS_KEY,
  SSS_REFERENCE_KEY,
  type SssContributionMonth,
  type SssReference,
} from "@/lib/sss/compute";
import { SicknessForm } from "./SicknessForm";
import { MaternityForm } from "./MaternityForm";
import { ContributionsPanel } from "./ContributionsPanel";
import { ReferencePanel } from "./ReferencePanel";
import { RecordsPanel } from "./RecordsPanel";

type Tab = "sickness" | "maternity" | "records" | "contributions" | "reference";
const TABS: [Tab, string][] = [
  ["sickness", "SSS Sickness Benefits Computation"],
  ["maternity", "SSS Maternity Benefits Computation"],
  ["records", "Records"],
  ["contributions", "SSS Contributions"],
  ["reference", "Reference Tables"],
];

/**
 * SSS Benefits: HR's Sickness and Maternity Excel computations, automated. Pick the
 * computation, choose the employee, enter the dates — contributions come from the uploaded
 * SSS contribution lists and the formulas are the workbooks' own.
 */
export default function SssBenefitsPage() {
  const { items: employees, hydrated } = useSupabaseStore<Employee>("hr_employees", []);
  const { items: months, setItems: setMonths } = useSupabaseStore<SssContributionMonth>(SSS_CONTRIBUTIONS_KEY, []);
  const { items: saved, setItems: setReference } = useSupabaseStore<SssReference>(SSS_REFERENCE_KEY, []);
  const [tab, setTab] = useState<Tab>("sickness");
  const reference = saved.find((r) => r.id === "reference") ?? DEFAULT_SSS_REFERENCE;

  if (!hydrated) return null;
  const loaded = [...months].map((m) => m.month).sort();

  return (
    <div className="w-full min-w-0">
      <SectionHeading
        title="SSS Benefits"
        titleClassName="font-premium text-3xl font-bold tracking-tight"
        subtitle={
          loaded.length
            ? `Contribution lists on file: ${loaded.length} month${loaded.length === 1 ? "" : "s"} (${loaded[0]} to ${loaded.at(-1)}).`
            : "Upload the SSS contribution lists under SSS Contributions to fill the computations automatically."
        }
        action={
          tab === "sickness" || tab === "maternity" ? (
            <Button variant="ghost" onClick={() => window.print()}>
              Print / Save PDF
            </Button>
          ) : undefined
        }
      />
      <div className="mb-5 inline-flex flex-wrap gap-1 rounded-xl border border-border bg-surface p-1 shadow-sm">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
              tab === key ? "bg-accent text-white shadow-sm" : "text-ink-muted hover:text-ink"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <Card>
        {tab === "sickness" && <SicknessForm employees={employees} months={months} reference={reference} />}
        {tab === "maternity" && <MaternityForm employees={employees} months={months} reference={reference} />}
        {tab === "records" && <RecordsPanel />}
        {tab === "contributions" && <ContributionsPanel months={months} save={(next) => void setMonths(next)} />}
        {tab === "reference" && <ReferencePanel reference={reference} save={(next) => void setReference([next])} />}
      </Card>
    </div>
  );
}
