"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { useSupabaseStore } from "@/lib/useSupabaseStore";
import { Button, Card, Input, SectionHeading } from "@/components/ui";
import { EmployeeAvatar } from "@/components/ProfilePhoto";
import { groupEmployees } from "@/lib/employeeStatus";
import {
  GROCERY_TEAMS,
  NO_CLIENT,
  TEAM_CLIENTS_KEY,
  type TeamClient,
  clientOf,
  teamClientMap,
  teamOf,
} from "@/lib/groceryPackage";
import {
  COMPANY_HEAD,
  COMPANY_HEAD_TITLE,
  UPPER_HEADS_KEY,
  type TeamUpperHeads,
  isCompanyHead,
  upperHeadsMap,
} from "@/lib/orgHeads";
import { useNotifications } from "@/lib/notificationContext";
import { formatDate } from "@/lib/dates";
import { properCase } from "@/lib/textCase";
import type { COERequest, Employee } from "@/types";

/* ------------------------------------------------------------------ levels */

/**
 * Where a position sits in a team, read from its title. Checked top-down, so
 * "Senior Structural Engineer" is Senior and "Detailer & Modeller Manager" is Leadership.
 */
const TIERS = [
  {
    key: "leadership",
    label: "Leadership",
    match: /\b(director|head|manager|vp|vice president|chief|ceo|coo|cfo)\b/i,
    bar: "from-violet-500 to-fuchsia-500",
    chip: "border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-300",
  },
  {
    key: "leads",
    label: "Team Leads & Supervisors",
    match: /\b(lead|leader|supervisor|coordinator|principal)\b/i,
    bar: "from-amber-400 to-orange-500",
    chip: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300",
  },
  {
    key: "senior",
    label: "Senior Staff",
    match: /\b(senior|sr)\b/i,
    bar: "from-teal-400 to-emerald-500",
    chip: "border-teal-500/30 bg-teal-500/10 text-teal-600 dark:text-teal-300",
  },
  {
    key: "staff",
    label: "Team Members",
    match: null,
    bar: "from-sky-400 to-blue-500",
    chip: "border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-300",
  },
  {
    key: "junior",
    label: "Junior & Trainees",
    match: /\b(junior|jr|trainee|intern|apprentice)\b/i,
    bar: "from-lime-400 to-green-500",
    chip: "border-lime-500/30 bg-lime-500/10 text-lime-700 dark:text-lime-300",
  },
] as const;
type TierKey = (typeof TIERS)[number]["key"];
const TIER_RANK: Record<TierKey, number> = { leadership: 0, leads: 1, senior: 2, staff: 3, junior: 4 };

function tierOf(position = ""): TierKey {
  for (const key of ["leadership", "leads", "senior", "junior"] as const) {
    if (TIERS.find((t) => t.key === key)!.match!.test(position)) return key;
  }
  return "staff";
}

/* ----------------------------------------------------------------- helpers */

const UNASSIGNED = "No Team Assigned";
/** "Reports to" pointing at the top of the team (the Upper Head Management). */
const TOP = "__top__";
/** A team whose Immediate Supervisor box was cleared on purpose. */
const NO_HEAD = "__none__";

const norm = (name = "") => name.toLowerCase().replace(/[.,/]/g, " ").replace(/\s+/g, " ").trim();
/** "Lucia Bury" matches "Lucia M. Bury": first and last word. */
const looseKey = (name = "") => {
  const w = norm(name).split(" ").filter(Boolean);
  return w.length ? `${w[0]} ${w[w.length - 1]}` : "";
};

function tenure(dateHired?: string): string {
  if (!dateHired) return "";
  const start = new Date(dateHired);
  const now = new Date();
  const months = (now.getFullYear() - start.getFullYear()) * 12 + now.getMonth() - start.getMonth();
  if (months < 1) return "New";
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y ? `${y} yr${y > 1 ? "s" : ""}` : "", m ? `${m} mo${m > 1 ? "s" : ""}` : ""].filter(Boolean).join(" ");
}

const byStart = (a: Employee, b: Employee) => (a.dateHired || "9999").localeCompare(b.dateHired || "9999");

/**
 * Hand alignment saved from Arrange mode, chart-only (the profile and Sprout data are
 * untouched). One row per employee (level, order, reports-to) and one per team
 * ("team:<name>") for the Immediate Supervisor box.
 */
type OrgLayout = { id: string; tier?: TierKey; order?: number; reportsTo?: string; head?: string };
const LAYOUT_KEY = "hr_org_layout";

type Person = { name: string; employee?: Employee };

type TeamChart = {
  team: string;
  client: string;
  members: Employee[];
  incoming: Set<string>;
  /** Upper Head Management (Lucia left out — she is already at the top). */
  upper: Person[];
  /** As saved, Lucia included, for editing. */
  upperNames: string[];
  /** Immediate Supervisor box: computed from the profiles, or set in Arrange mode. */
  head: (Person & { inTeam: boolean }) | null;
  headAdjusted: boolean;
  tiers: { key: TierKey; people: Employee[] }[];
  /** Effective level and reports-to per employee id, overrides applied. */
  tierOfId: Record<string, TierKey>;
  reportsTo: Record<string, string>;
  /** Employee ids with a hand alignment. */
  adjusted: Set<string>;
};

type LayoutApi = {
  setMany: (rows: { id: string; patch: Partial<OrgLayout> }[]) => void;
  clear: (ids: string[]) => void;
};

/* -------------------------------------------------------------------- page */

/**
 * Organizational Chart per team, using the same team assignment as Milestones → Grocery
 * Package: Lucia Bury at the top, then the team's Upper Head Management (several are
 * client-side, so not in Sprout), then the Immediate Supervisor from the employees'
 * profiles, then everyone else by level (or as reporting lines). Arrange mode lets HR
 * drag people into place where the imported supervisor data doesn't match reality.
 */
export default function OrgChartPage() {
  const { items: employees, hydrated } = useSupabaseStore<Employee>("hr_employees", []);
  const { items: coeRequests } = useSupabaseStore<COERequest>("hr_coe_requests", []);
  const { items: savedClients } = useSupabaseStore<TeamClient>(TEAM_CLIENTS_KEY, []);
  const {
    items: savedHeads,
    add: addHeads,
    update: updateHeads,
  } = useSupabaseStore<TeamUpperHeads>(UPPER_HEADS_KEY, []);
  const { items: layout, setItems: setLayout } = useSupabaseStore<OrgLayout>(LAYOUT_KEY, []);
  const { notify } = useNotifications();
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const companyHead = employees.find((e) => isCompanyHead(e.name) && looseKey(e.name) === looseKey(COMPANY_HEAD));

  const charts = useMemo<TeamChart[]>(() => {
    const { active, newHires } = groupEmployees(employees, coeRequests);
    const clients = teamClientMap(savedClients);
    const heads = upperHeadsMap(savedHeads);
    const overrides = new Map(layout.map((l) => [l.id, l]));
    const byLoose = new Map(employees.map((e) => [looseKey(e.name), e]));
    /** A name as typed ("Kayla", "Kayla Grace A. Buniel") → the employee record, if one fits. */
    const resolve = (name: string): Employee | undefined => {
      const exact = byLoose.get(looseKey(name));
      if (exact) return exact;
      const first = norm(name);
      const hits = employees.filter((e) => norm(e.name).startsWith(`${first} `));
      return hits.length === 1 ? hits[0] : undefined;
    };

    const groups = new Map<string, Employee[]>();
    [...active, ...newHires]
      .filter((e) => !(isCompanyHead(e.name) && looseKey(e.name) === looseKey(COMPANY_HEAD)))
      .forEach((e) => {
        const team = teamOf(e)?.team || UNASSIGNED;
        if (!groups.has(team)) groups.set(team, []);
        groups.get(team)!.push(e);
      });
    const incoming = new Set(newHires.map((e) => e.id));
    const order = [...GROCERY_TEAMS.map((t) => t.team), UNASSIGNED];

    return [...groups.entries()]
      .sort(([a], [b]) => {
        const ia = order.indexOf(a);
        const ib = order.indexOf(b);
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b);
      })
      .map(([team, members]) => {
        const upperNames = heads.get(team) || [];
        const upper: Person[] = upperNames
          .filter((n) => !isCompanyHead(n))
          .map((name) => ({ name, employee: resolve(name) }));
        const aboveKeys = new Set(upper.map((p) => looseKey(p.employee?.name || p.name)));

        // Immediate Supervisor box: a hand-set choice wins; otherwise the supervisor named
        // most often, unless that's Lucia (already the top) or an upper head (shown above).
        let head: TeamChart["head"] = null;
        const headChoice = overrides.get(`team:${team}`)?.head;
        if (headChoice && headChoice !== NO_HEAD) {
          const employee = resolve(headChoice);
          const k = looseKey(employee?.name || headChoice);
          head = { name: employee?.name || headChoice, employee, inTeam: members.some((m) => looseKey(m.name) === k) };
        } else if (!headChoice) {
          const counts = new Map<string, { name: string; n: number }>();
          members.forEach((m) => {
            const name = (m.immediateSupervisor || "").trim();
            if (!name || isCompanyHead(name)) return;
            const k = looseKey(name);
            if (aboveKeys.has(k)) return;
            counts.set(k, { name, n: (counts.get(k)?.n || 0) + 1 });
          });
          const top = [...counts.entries()].sort((a, b) => b[1].n - a[1].n)[0];
          // One stray entry (a typo like "Ad") isn't the team's supervisor: at least two
          // members must name them, unless the team itself is that small.
          if (top && team !== UNASSIGNED && (top[1].n >= 2 || members.length <= 2)) {
            const inTeam = members.find((m) => looseKey(m.name) === top[0]);
            head = { employee: inTeam || byLoose.get(top[0]), name: top[1].name, inTeam: !!inTeam };
          }
        }

        const tierOfId: Record<string, TierKey> = {};
        const reportsTo: Record<string, string> = {};
        const adjusted = new Set<string>();
        members.forEach((m) => {
          const o = overrides.get(m.id);
          tierOfId[m.id] = o?.tier || tierOf(m.position);
          reportsTo[m.id] = o?.reportsTo ?? (m.immediateSupervisor || "").trim();
          if (o && (o.tier || o.order !== undefined || o.reportsTo !== undefined)) adjusted.add(m.id);
        });

        // Anyone shown higher up (team head, upper heads who are in the team) isn't repeated.
        const shownAbove = new Set([...aboveKeys, ...(head?.inTeam ? [looseKey(head.name)] : [])]);
        const rest = members.filter((m) => !shownAbove.has(looseKey(m.name)));
        const orderOf = (m: Employee) => overrides.get(m.id)?.order ?? Number.MAX_SAFE_INTEGER;
        const tiers = TIERS.map((t) => ({
          key: t.key,
          people: rest
            .filter((m) => tierOfId[m.id] === t.key)
            .sort((a, b) => orderOf(a) - orderOf(b) || byStart(a, b)),
        }));
        const firstWithClient = members.map((m) => clientOf(m, clients)).find((c) => c && c !== NO_CLIENT);
        return {
          team,
          client: firstWithClient || "",
          members,
          incoming,
          upper,
          upperNames,
          head,
          headAdjusted: !!headChoice,
          tiers,
          tierOfId,
          reportsTo,
          adjusted,
        };
      });
  }, [employees, coeRequests, savedClients, savedHeads, layout]);

  function saveUpperHeads(team: string, names: string[]) {
    if (savedHeads.some((s) => s.id === team)) updateHeads(team, { heads: names });
    else addHeads({ id: team, heads: names });
    notify(`Upper Head Management saved for ${team}`, "updated");
  }

  const api: LayoutApi = {
    setMany(rows) {
      const map = new Map(layout.map((l) => [l.id, { ...l }]));
      rows.forEach(({ id, patch }) => map.set(id, { ...(map.get(id) || { id }), ...patch }));
      void setLayout([...map.values()]);
    },
    clear(ids) {
      void setLayout(layout.filter((l) => !ids.includes(l.id)));
    },
  };

  if (!hydrated) return null;

  const term = search.trim().toLowerCase();
  const visibleCharts = charts.filter(
    (c) =>
      !term ||
      c.team.toLowerCase().includes(term) ||
      c.client.toLowerCase().includes(term) ||
      c.upperNames.some((n) => n.toLowerCase().includes(term)) ||
      c.members.some((m) => [m.name, m.position].some((v) => (v || "").toLowerCase().includes(term)))
  );
  const chart = charts.find((c) => c.team === selected) || null;
  const totalPeople = charts.reduce((n, c) => n + c.members.length, 0);

  return (
    <div className="w-full min-w-0">
      <SectionHeading
        title="Organizational Chart"
        titleClassName="font-premium text-3xl font-bold tracking-tight"
        subtitle={`${charts.length} teams · ${totalPeople} employees — Lucia Bury at the top, then each team's Upper Head Management, Immediate Supervisor and members.`}
        action={
          chart ? (
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => window.print()}>
                Print / Save PDF
              </Button>
              <Button variant="secondary" onClick={() => setSelected(null)}>
                ← All teams
              </Button>
            </div>
          ) : (
            <div className="w-72">
              <Input
                placeholder="Search team, client, name or position"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          )
        }
      />

      {chart ? (
        <TeamChartView
          key={chart.team}
          chart={chart}
          companyHead={companyHead}
          onSaveUpper={saveUpperHeads}
          api={api}
          notify={notify}
        />
      ) : (
        <div className="flex flex-col items-center">
          <CompanyHeadCard employee={companyHead} subtitle={`${charts.length} teams · ${totalPeople} employees`} />
          <Connector />
          <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {visibleCharts.map((c) => (
              <TeamCard key={c.team} chart={c} onOpen={() => setSelected(c.team)} />
            ))}
            {visibleCharts.length === 0 && (
              <p className="col-span-full rounded-xl border border-dashed border-border p-8 text-center text-sm text-ink-muted">
                No team matches “{search}”.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ building blocks */

function Connector() {
  return (
    <div className="flex flex-col items-center" aria-hidden>
      <span className="h-8 w-0.5 bg-gradient-to-b from-accent/70 to-border" />
      <span className="h-2 w-2 rounded-full bg-accent/70" />
      <span className="h-3 w-0.5 bg-border" />
    </div>
  );
}

/** Lucia Bury: the top of every chart. */
function CompanyHeadCard({ employee, subtitle }: { employee?: Employee; subtitle?: string }) {
  const body = (
    <>
      <span className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-violet-500 via-accent to-emerald-400" />
      <p className="text-[11px] font-bold uppercase tracking-widest text-violet-600 dark:text-violet-300">
        Top Management
      </p>
      <div className="mt-3 flex justify-center">
        <EmployeeAvatar path={employee?.photoPath} name={employee?.name || COMPANY_HEAD} size={80} />
      </div>
      <p className="font-premium mt-3 text-lg font-bold text-ink">{employee?.name || COMPANY_HEAD}</p>
      <p className="mt-0.5 text-xs text-ink-muted">{COMPANY_HEAD_TITLE}</p>
      {subtitle && <p className="mt-2 text-[11px] font-medium text-accent">{subtitle}</p>}
    </>
  );
  const cls =
    "relative block w-80 overflow-hidden rounded-2xl border border-violet-500/30 bg-surface p-5 text-center shadow-xl ring-4 ring-violet-500/10";
  return employee ? (
    <Link href={`/employees/${employee.id}`} className={`${cls} transition-transform hover:-translate-y-0.5`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function TeamCard({ chart, onOpen }: { chart: TeamChart; onOpen: () => void }) {
  const leaders = chart.members.filter((m) => ["leadership", "leads"].includes(chart.tierOfId[m.id])).length;
  const upperLabel = chart.upperNames.map((n) => n.split(" ").slice(0, 2).join(" ")).join(", ");
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-border bg-surface p-5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-lg"
    >
      <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-accent via-teal-400 to-emerald-400" />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-premium text-base font-bold leading-snug text-ink">{chart.team}</p>
          {chart.client && <p className="mt-0.5 truncate text-xs text-ink-muted">{chart.client}</p>}
        </div>
        <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent">
          {chart.members.length}
        </span>
      </div>
      {upperLabel && (
        <p className="mt-3 truncate rounded-lg border border-violet-500/20 bg-violet-500/5 px-3 py-1.5 text-[11px] text-violet-700 dark:text-violet-300">
          <span className="font-semibold">Upper Head:</span> {upperLabel}
        </p>
      )}
      {chart.head && (
        <div className="mt-2 flex items-center gap-2.5 rounded-xl bg-background px-3 py-2">
          <EmployeeAvatar path={chart.head.employee?.photoPath} name={chart.head.name} size={32} />
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-ink">{chart.head.employee?.name || chart.head.name}</p>
            <p className="text-[11px] text-ink-muted">Immediate Supervisor</p>
          </div>
        </div>
      )}
      <div className="mt-4 flex items-center justify-between">
        <div className="flex -space-x-2">
          {chart.members.slice(0, 6).map((m) => (
            <span key={m.id} className="rounded-full ring-2 ring-surface">
              <EmployeeAvatar path={m.photoPath} name={m.name} size={28} />
            </span>
          ))}
          {chart.members.length > 6 && (
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-background text-[10px] font-semibold text-ink-muted ring-2 ring-surface">
              +{chart.members.length - 6}
            </span>
          )}
        </div>
        <span className="text-[11px] text-ink-muted">
          {leaders} lead{leaders === 1 ? "" : "s"} · View chart →
        </span>
      </div>
    </button>
  );
}

/** One upper head: the employee's card when they are on file, otherwise marked External. */
function UpperHeadCard({ person }: { person: Person }) {
  const e = person.employee;
  const inner = (
    <>
      <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-violet-500 to-indigo-500" />
      <div className="flex items-center gap-3">
        <EmployeeAvatar path={e?.photoPath} name={e?.name || person.name} size={48} />
        <div className="min-w-0">
          <p className="font-premium truncate text-sm font-bold text-ink">{e?.name || person.name}</p>
          <p className="line-clamp-2 text-xs leading-snug text-ink-muted">
            {e ? properCase(e.position || "—") : "Client-side management"}
          </p>
        </div>
      </div>
      <span
        className={`mt-3 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
          e ? "bg-accent-soft text-accent" : "bg-violet-500/10 text-violet-600 dark:text-violet-300"
        }`}
      >
        {e ? "Realcognita" : "External"}
      </span>
    </>
  );
  const cls =
    "relative block w-60 overflow-hidden rounded-2xl border border-violet-500/30 bg-surface p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg";
  return e ? (
    <Link href={`/employees/${e.id}`} className={cls}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

type DragProps = React.HTMLAttributes<HTMLElement> & { draggable?: boolean };

/** A person's card. In Arrange mode it can be dragged, dropped onto, and has its own controls. */
function PersonCard({
  e,
  bar,
  incoming,
  note,
  compact = false,
  arrange,
  adjusted,
  highlight,
  dragProps,
  dropProps,
  controls,
}: {
  e: Employee;
  bar: string;
  incoming: boolean;
  note?: string;
  compact?: boolean;
  arrange: boolean;
  adjusted: boolean;
  highlight: boolean;
  dragProps?: DragProps;
  dropProps?: DragProps;
  controls?: React.ReactNode;
}) {
  const cls = `group relative ${compact ? "w-52 p-3" : "w-60 p-4"} overflow-hidden rounded-2xl border bg-surface text-left shadow-sm transition-all duration-200 ${
    highlight
      ? "border-accent ring-4 ring-accent/25"
      : incoming
        ? "border-dashed border-amber-500/50"
        : "border-border"
  } ${arrange ? "cursor-grab active:cursor-grabbing" : "hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-lg"}`;
  const body = (
    <>
      <span className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${bar}`} />
      {adjusted && (
        <span className="absolute right-2 top-2 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-600 dark:text-amber-400">
          Adjusted
        </span>
      )}
      <div className="flex items-center gap-3">
        <EmployeeAvatar path={e.photoPath} name={e.name} size={compact ? 40 : 48} />
        <div className="min-w-0">
          <p className="font-premium truncate text-sm font-bold text-ink group-hover:text-accent">{e.name}</p>
          <p className="line-clamp-2 text-xs leading-snug text-ink-muted">{properCase(e.position || "—")}</p>
        </div>
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-ink-muted">
        {incoming ? (
          <span className="font-semibold text-amber-600 dark:text-amber-400">
            Starts {e.dateHired ? formatDate(e.dateHired, "MMM d, yyyy") : "soon"}
          </span>
        ) : (
          <span>Since {e.dateHired ? formatDate(e.dateHired, "MMM yyyy") : "—"}</span>
        )}
        {!incoming && e.dateHired && (
          <span className="rounded-full bg-background px-2 py-0.5 font-medium">{tenure(e.dateHired)}</span>
        )}
      </div>
      {note && <p className="mt-1.5 truncate text-[11px] text-ink-muted">{note}</p>}
      {controls}
    </>
  );
  return arrange ? (
    <div className={cls} {...dragProps} {...dropProps}>
      {body}
    </div>
  ) : (
    <Link href={`/employees/${e.id}`} className={cls}>
      {body}
    </Link>
  );
}

/** A labelled band in the chart, e.g. "Upper Head Management · 3". */
function Band({
  label,
  chip,
  action,
  highlight = false,
  dropProps,
  children,
}: {
  label: string;
  chip: string;
  action?: React.ReactNode;
  highlight?: boolean;
  dropProps?: DragProps;
  children: React.ReactNode;
}) {
  return (
    <section
      {...dropProps}
      className={`relative w-full max-w-6xl rounded-2xl border bg-surface/70 px-4 pb-5 pt-8 shadow-sm backdrop-blur transition-colors ${
        highlight ? "border-accent bg-accent-soft/60 ring-4 ring-accent/20" : "border-border"
      }`}
    >
      <span
        className={`absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border bg-surface px-3 py-1 text-[11px] font-bold uppercase tracking-wider ${chip}`}
      >
        {label}
      </span>
      {action && <div className="absolute right-3 top-2 flex gap-1">{action}</div>}
      <div className="flex flex-wrap justify-center gap-4">{children}</div>
    </section>
  );
}

const SELECT =
  "mt-2 w-full rounded-lg border border-border bg-background px-2 py-1 text-[11px] text-ink outline-none focus:border-accent";

/* -------------------------------------------------------------- the chart */

function TeamChartView({
  chart,
  companyHead,
  onSaveUpper,
  api,
  notify,
}: {
  chart: TeamChart;
  companyHead?: Employee;
  onSaveUpper: (team: string, names: string[]) => void;
  api: LayoutApi;
  notify: (message: string, tone: "created" | "updated" | "deleted" | "warn") => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [view, setView] = useState<"level" | "supervisor">("level");
  const [arrange, setArrange] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const byId = new Map(chart.members.map((m) => [m.id, m]));
  const head = chart.head;
  const headMember = head?.inTeam ? chart.members.find((m) => looseKey(m.name) === looseKey(head.name)) : undefined;

  /* ---- stats */
  const now = chart.members.filter((m) => !chart.incoming.has(m.id) && m.dateHired);
  const avgMonths = now.length
    ? Math.round(
        now.reduce((sum, m) => {
          const s = new Date(m.dateHired!);
          const d = new Date();
          return sum + (d.getFullYear() - s.getFullYear()) * 12 + d.getMonth() - s.getMonth();
        }, 0) / now.length
      )
    : 0;
  const newest = [...now].sort(byStart).at(-1);
  const leaders = chart.members.filter((m) => ["leadership", "leads"].includes(chart.tierOfId[m.id])).length;
  const stats = [
    { label: "Members", value: String(chart.members.length) },
    { label: "Leadership & Leads", value: String(leaders) },
    {
      label: "Average Tenure",
      value: avgMonths >= 12 ? `${(avgMonths / 12).toFixed(1)} yrs` : `${avgMonths} mos`,
    },
    {
      label: "Newest Member",
      value: newest ? newest.name : "—",
      sub: newest?.dateHired ? formatDate(newest.dateHired, "MMM d, yyyy") : "",
    },
  ];
  const knownAbove = new Set([
    ...chart.upper.map((p) => looseKey(p.employee?.name || p.name)),
    ...chart.upper.map((p) => looseKey(p.name)),
    ...(head ? [looseKey(head.name)] : []),
  ]);

  /* ---- drag and drop */
  const dragProps = (id: string): DragProps | undefined =>
    arrange
      ? {
          draggable: true,
          onDragStart: (ev) => {
            ev.dataTransfer.setData("text/plain", id);
            ev.dataTransfer.effectAllowed = "move";
            setDragId(id);
          },
          onDragEnd: () => {
            setDragId(null);
            setOver(null);
          },
        }
      : undefined;
  const dropZone = (key: string, onDropId: (id: string) => void): DragProps | undefined =>
    arrange
      ? {
          onDragOver: (ev) => {
            if (!dragId) return;
            ev.preventDefault();
            ev.stopPropagation();
            if (over !== key) setOver(key);
          },
          onDragLeave: (ev) => {
            if (over === key && !ev.currentTarget.contains(ev.relatedTarget as Node)) setOver(null);
          },
          onDrop: (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const id = ev.dataTransfer.getData("text/plain") || dragId;
            setOver(null);
            setDragId(null);
            if (id && byId.has(id)) onDropId(id);
          },
        }
      : undefined;

  /** By Level: put someone in a level, before another card or at the end. */
  function moveToTier(id: string, tier: TierKey, beforeId?: string) {
    const list = (chart.tiers.find((t) => t.key === tier)?.people || []).map((p) => p.id).filter((p) => p !== id);
    const at = beforeId ? list.indexOf(beforeId) : -1;
    list.splice(at < 0 ? list.length : at, 0, id);
    const rows: { id: string; patch: Partial<OrgLayout> }[] = list.map((pid, i) => ({ id: pid, patch: { tier, order: i } }));
    // Dragging the Immediate Supervisor down into a level takes them out of that box.
    if (headMember?.id === id) rows.push({ id: `team:${chart.team}`, patch: { head: NO_HEAD } });
    api.setMany(rows);
  }

  function makeHead(id: string) {
    const m = byId.get(id);
    if (!m) return;
    api.setMany([{ id: `team:${chart.team}`, patch: { head: m.name } }]);
    notify(`${m.name} is now the Immediate Supervisor box for ${chart.team}`, "updated");
  }

  /** By Supervisor: who reports to whom, with loops refused. */
  const memberByKey = new Map(chart.members.map((m) => [looseKey(m.name), m]));
  const headKey = head ? looseKey(head.employee?.name || head.name) : "";
  const parentOf = (m: Employee): string | null => {
    if (headMember?.id === m.id) return null;
    const r = chart.reportsTo[m.id] || "";
    if (!r || r === TOP || isCompanyHead(r)) return null;
    const p = memberByKey.get(looseKey(r));
    if (p && p.id !== m.id) return p.id;
    if (head && !head.inTeam && looseKey(r) === headKey) return "__head__";
    return null;
  };
  const parent = new Map<string, string | null>();
  chart.members.forEach((m) => {
    // Walk up; a loop (A → B → A) makes this person a top-level card instead.
    let p = parentOf(m);
    const seen = new Set([m.id]);
    let cur = p;
    while (cur && cur !== "__head__") {
      if (seen.has(cur)) {
        p = null;
        break;
      }
      seen.add(cur);
      const next = byId.get(cur);
      cur = next ? parentOf(next) : null;
    }
    parent.set(m.id, p);
  });
  const childrenOf = (id: string) =>
    chart.members
      .filter((m) => parent.get(m.id) === id)
      .sort((a, b) => TIER_RANK[chart.tierOfId[a.id]] - TIER_RANK[chart.tierOfId[b.id]] || byStart(a, b));
  const descendants = (id: string): Set<string> => {
    const out = new Set<string>();
    const walk = (x: string) =>
      childrenOf(x).forEach((c) => {
        if (!out.has(c.id)) {
          out.add(c.id);
          walk(c.id);
        }
      });
    walk(id);
    return out;
  };

  function setReportsTo(id: string, target: string) {
    const m = byId.get(id);
    if (!m) return;
    const t = byId.get(target);
    if (t && (t.id === id || descendants(id).has(t.id))) {
      notify(`${m.name} can't report to someone who reports to them.`, "warn");
      return;
    }
    const name = target === TOP ? TOP : target === "__head__" ? head?.name || TOP : t?.name || TOP;
    api.setMany([{ id, patch: { reportsTo: name } }]);
  }

  const tierBar = (id: string) => TIERS.find((t) => t.key === chart.tierOfId[id])!.bar;
  const resetCard = (id: string) => api.clear([id]);

  function cardControls(m: Employee) {
    if (!arrange) return null;
    return (
      <div onClick={(ev) => ev.stopPropagation()} onMouseDown={(ev) => ev.stopPropagation()}>
        {view === "level" ? (
          <select
            className={SELECT}
            value={chart.tierOfId[m.id]}
            onChange={(ev) => moveToTier(m.id, ev.target.value as TierKey)}
            title="Move to level"
          >
            {TIERS.map((t) => (
              <option key={t.key} value={t.key}>
                Level: {t.label}
              </option>
            ))}
          </select>
        ) : (
          <select
            className={SELECT}
            value={parent.get(m.id) || TOP}
            onChange={(ev) => setReportsTo(m.id, ev.target.value)}
            title="Reports to"
          >
            <option value={TOP}>Reports to: Upper Head Management</option>
            {head && !head.inTeam && <option value="__head__">Reports to: {head.name}</option>}
            {chart.members
              .filter((x) => x.id !== m.id && !descendants(m.id).has(x.id))
              .sort((a, b) => TIER_RANK[chart.tierOfId[a.id]] - TIER_RANK[chart.tierOfId[b.id]] || a.name.localeCompare(b.name))
              .map((x) => (
                <option key={x.id} value={x.id}>
                  Reports to: {x.name}
                </option>
              ))}
          </select>
        )}
        {chart.adjusted.has(m.id) && (
          <button type="button" onClick={() => resetCard(m.id)} className="mt-1 text-[10px] text-accent hover:underline">
            Reset this card
          </button>
        )}
      </div>
    );
  }

  /* ---- By Supervisor: one node and its reports (a render function, not a component, so
     the cards aren't remounted while a drag is in progress) */
  function renderNode(m: Employee): React.ReactNode {
    const kids = childrenOf(m.id);
    const leaves = kids.filter((k) => childrenOf(k.id).length === 0);
    const asGrid = kids.length > 3 && leaves.length === kids.length;
    return (
      <li key={m.id}>
        <PersonCard
          e={m}
          bar={tierBar(m.id)}
          incoming={chart.incoming.has(m.id)}
          compact
          arrange={arrange}
          adjusted={chart.adjusted.has(m.id)}
          highlight={over === `node:${m.id}`}
          dragProps={dragProps(m.id)}
          dropProps={dropZone(`node:${m.id}`, (id) => setReportsTo(id, m.id))}
          controls={cardControls(m)}
        />
        {kids.length > 0 &&
          (asGrid ? (
            <div className="org-leaves">
              <div
                className="grid gap-3"
                style={{ gridTemplateColumns: `repeat(${kids.length > 8 ? 3 : 2}, minmax(0, 1fr))` }}
              >
                {kids.map((k) => (
                  <PersonCard
                    key={k.id}
                    e={k}
                    bar={tierBar(k.id)}
                    incoming={chart.incoming.has(k.id)}
                    compact
                    arrange={arrange}
                    adjusted={chart.adjusted.has(k.id)}
                    highlight={over === `node:${k.id}`}
                    dragProps={dragProps(k.id)}
                    dropProps={dropZone(`node:${k.id}`, (id) => setReportsTo(id, k.id))}
                    controls={cardControls(k)}
                  />
                ))}
              </div>
            </div>
          ) : (
            <ul>
              {kids.map((k) => renderNode(k))}
            </ul>
          ))}
      </li>
    );
  }

  const roots = chart.members
    .filter((m) => parent.get(m.id) === null)
    .sort((a, b) => TIER_RANK[chart.tierOfId[a.id]] - TIER_RANK[chart.tierOfId[b.id]] || byStart(a, b));
  const rootTrees = roots.filter((m) => m.id === headMember?.id || childrenOf(m.id).length > 0);
  const rootLeaves = roots.filter((m) => !rootTrees.includes(m));
  const externalHeadKids = head && !head.inTeam ? childrenOf("__head__") : [];

  const editButton = (
    <button
      type="button"
      onClick={() => {
        setDraft(chart.upperNames.join(", "));
        setEditing(true);
      }}
      className="rounded-lg px-2 py-1 text-xs font-medium text-accent hover:bg-accent-soft"
    >
      Edit
    </button>
  );

  const headBand = (
    <Band
      label="Immediate Supervisor"
      chip="border-accent/30 bg-accent-soft text-accent"
      highlight={over === "head"}
      dropProps={dropZone("head", makeHead)}
      action={
        arrange && (
          <>
            {head && (
              <button
                type="button"
                onClick={() => api.setMany([{ id: `team:${chart.team}`, patch: { head: NO_HEAD } }])}
                className="rounded-lg px-2 py-1 text-xs font-medium text-ink-muted hover:bg-background hover:text-warn"
              >
                Clear
              </button>
            )}
            {chart.headAdjusted && (
              <button
                type="button"
                onClick={() => api.clear([`team:${chart.team}`])}
                className="rounded-lg px-2 py-1 text-xs font-medium text-accent hover:bg-accent-soft"
              >
                Auto
              </button>
            )}
          </>
        )
      }
    >
      {head ? (
        <div className="relative w-64 overflow-hidden rounded-2xl border border-accent/40 bg-surface p-4 text-center shadow-md">
          <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-accent to-emerald-400" />
          {chart.headAdjusted && (
            <span className="absolute right-2 top-2 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-600 dark:text-amber-400">
              Adjusted
            </span>
          )}
          <div className="flex justify-center">
            <EmployeeAvatar path={head.employee?.photoPath} name={head.name} size={60} />
          </div>
          {head.employee && !arrange ? (
            <Link
              href={`/employees/${head.employee.id}`}
              className="font-premium mt-2 block text-sm font-bold text-ink hover:text-accent"
            >
              {head.employee.name}
            </Link>
          ) : (
            <p className="font-premium mt-2 text-sm font-bold text-ink">{head.employee?.name || head.name}</p>
          )}
          <p className="text-xs text-ink-muted">
            {head.employee?.position ? properCase(head.employee.position) : "Immediate Supervisor"}
          </p>
          {head.employee?.dateHired && (
            <p className="mt-1.5 text-[11px] text-ink-muted">
              Since {formatDate(head.employee.dateHired, "MMM yyyy")} · {tenure(head.employee.dateHired)}
            </p>
          )}
        </div>
      ) : (
        <p className="py-3 text-xs text-ink-muted">Drag a person here to make them the Immediate Supervisor.</p>
      )}
    </Band>
  );

  return (
    <div className="flex flex-col gap-6">
      <Card className="relative overflow-hidden">
        <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-accent via-teal-400 to-emerald-400" />
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-premium text-2xl font-bold text-ink">{chart.team}</p>
            {chart.client && (
              <span className="mt-2 inline-block rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
                Client: {chart.client}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2 text-[11px]">
            {TIERS.filter((t) => chart.tiers.some((x) => x.key === t.key && x.people.length)).map((t) => (
              <span key={t.key} className={`rounded-full border px-2.5 py-1 font-semibold ${t.chip}`}>
                {t.label}
              </span>
            ))}
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label} className="rounded-xl border border-border bg-background px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">{s.label}</p>
              <p className="font-premium mt-1 truncate text-lg font-bold text-ink">{s.value}</p>
              {s.sub && <p className="text-[11px] text-ink-muted">{s.sub}</p>}
            </div>
          ))}
        </div>
      </Card>

      {/* Toolbar: view and Arrange mode */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-border bg-surface p-1 shadow-sm">
          {(
            [
              ["level", "By Level"],
              ["supervisor", "By Supervisor"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setView(key)}
              className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
                view === key ? "bg-accent text-white shadow-sm" : "text-ink-muted hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {arrange && (
            <span className="text-xs text-ink-muted">
              {view === "level"
                ? "Drag a card to another level, onto a card to place it before that person, or onto the Immediate Supervisor box."
                : "Drag a card onto the person they report to, or onto the top area for Upper Head Management."}{" "}
              Saved automatically.
            </span>
          )}
          {arrange && (chart.adjusted.size > 0 || chart.headAdjusted) && (
            <Button
              variant="ghost"
              onClick={() => {
                if (!window.confirm(`Reset all hand alignment for ${chart.team}?`)) return;
                api.clear([...chart.adjusted, `team:${chart.team}`]);
                notify(`Org chart for ${chart.team} reset to the profile data`, "updated");
              }}
            >
              Reset layout
            </Button>
          )}
          <Button variant={arrange ? "primary" : "secondary"} onClick={() => setArrange((a) => !a)}>
            {arrange ? "Done arranging" : "Arrange chart"}
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-border bg-gradient-to-b from-accent-soft/40 to-transparent">
        <div className="mx-auto flex min-w-fit flex-col items-center px-4 py-8">
          <CompanyHeadCard employee={companyHead} />

          <Connector />
          <Band
            label={`Upper Head Management${chart.upper.length ? ` · ${chart.upper.length}` : ""}`}
            chip="border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-300"
            action={!editing && editButton}
          >
            {editing ? (
              <div className="flex w-full max-w-xl flex-col gap-2">
                <Input
                  autoFocus
                  value={draft}
                  placeholder="Names separated by commas, e.g. Ada Tenikaityte, Kayla Grace A. Buniel"
                  onChange={(e) => setDraft(e.target.value)}
                />
                <p className="text-[11px] text-ink-muted">
                  Include Lucia Bury if she also heads this team directly. Employees on file are linked automatically;
                  anyone else is shown as External.
                </p>
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setEditing(false)}>
                    Cancel
                  </Button>
                  <Button
                    onClick={() => {
                      onSaveUpper(
                        chart.team,
                        draft
                          .split(",")
                          .map((n) => n.trim())
                          .filter(Boolean)
                      );
                      setEditing(false);
                    }}
                  >
                    Save
                  </Button>
                </div>
              </div>
            ) : chart.upper.length ? (
              chart.upper.map((p) => <UpperHeadCard key={p.name} person={p} />)
            ) : (
              <p className="py-2 text-xs text-ink-muted">
                {chart.upperNames.some((n) => isCompanyHead(n))
                  ? "Lucia Bury heads this team directly."
                  : "Reports directly to top management — click Edit to add Upper Head Management."}
              </p>
            )}
          </Band>

          {view === "level" ? (
            <>
              {(head || arrange) && (
                <>
                  <Connector />
                  {headBand}
                </>
              )}
              {chart.tiers
                .filter((t) => t.people.length > 0 || arrange)
                .map((t) => {
                  const tier = TIERS.find((x) => x.key === t.key)!;
                  return (
                    <Fragment key={t.key}>
                      <Connector />
                      <Band
                        label={`${tier.label} · ${t.people.length}`}
                        chip={tier.chip}
                        highlight={over === `tier:${t.key}`}
                        dropProps={dropZone(`tier:${t.key}`, (id) => moveToTier(id, t.key))}
                      >
                        {t.people.length === 0 && (
                          <p className="py-3 text-xs text-ink-muted">Drag a card here to move it to this level.</p>
                        )}
                        {t.people.map((e) => {
                          const sup = (e.immediateSupervisor || "").trim();
                          const note =
                            sup && !isCompanyHead(sup) && !knownAbove.has(looseKey(sup)) ? `Reports to ${sup}` : "";
                          return (
                            <PersonCard
                              key={e.id}
                              e={e}
                              bar={tier.bar}
                              incoming={chart.incoming.has(e.id)}
                              note={note}
                              arrange={arrange}
                              adjusted={chart.adjusted.has(e.id)}
                              highlight={over === `card:${e.id}`}
                              dragProps={dragProps(e.id)}
                              dropProps={dropZone(`card:${e.id}`, (id) => id !== e.id && moveToTier(id, t.key, e.id))}
                              controls={cardControls(e)}
                            />
                          );
                        })}
                      </Band>
                    </Fragment>
                  );
                })}
            </>
          ) : (
            <>
              <Connector />
              <Band
                label="Reporting Lines"
                chip="border-accent/30 bg-accent-soft text-accent"
                highlight={over === "top"}
                dropProps={dropZone("top", (id) => setReportsTo(id, TOP))}
              >
                <div className="flex w-full flex-col items-center gap-8">
                  {(rootTrees.length > 0 || externalHeadKids.length > 0) && (
                    <div className="org-tree w-full">
                      <ul>
                        {head && !head.inTeam && (
                          <li>
                            <div
                              {...dropZone("node:__head__", (id) => setReportsTo(id, "__head__"))}
                              className={`relative w-52 overflow-hidden rounded-2xl border bg-surface p-3 text-center shadow-md ${
                                over === "node:__head__" ? "border-accent ring-4 ring-accent/25" : "border-accent/40"
                              }`}
                            >
                              <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-accent to-emerald-400" />
                              <div className="flex justify-center">
                                <EmployeeAvatar path={head.employee?.photoPath} name={head.name} size={44} />
                              </div>
                              <p className="font-premium mt-1.5 text-sm font-bold text-ink">
                                {head.employee?.name || head.name}
                              </p>
                              <p className="text-[11px] text-ink-muted">Immediate Supervisor</p>
                            </div>
                            {externalHeadKids.length > 0 && (
                              <ul>
                                {externalHeadKids.map((k) => renderNode(k))}
                              </ul>
                            )}
                          </li>
                        )}
                        {rootTrees.map((m) => renderNode(m))}
                      </ul>
                    </div>
                  )}
                  {rootLeaves.length > 0 && (
                    <div className="w-full">
                      <p className="mb-3 text-center text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        Directly under Upper Head Management · {rootLeaves.length}
                      </p>
                      <div className="flex flex-wrap justify-center gap-3">
                        {rootLeaves.map((m) => (
                          <PersonCard
                            key={m.id}
                            e={m}
                            bar={tierBar(m.id)}
                            incoming={chart.incoming.has(m.id)}
                            compact
                            arrange={arrange}
                            adjusted={chart.adjusted.has(m.id)}
                            highlight={over === `node:${m.id}`}
                            dragProps={dragProps(m.id)}
                            dropProps={dropZone(`node:${m.id}`, (id) => setReportsTo(id, m.id))}
                            controls={cardControls(m)}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </Band>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
