/**
 * Upper Head Management: the people above a team's Immediate Supervisor. Several are on
 * the client side (external, not on Realcognita's payroll), so Sprout doesn't list them
 * and the Immediate Supervisor imported from Sprout can't show them. They are kept per
 * team here instead, with Lucia Bury at the top of the whole organization.
 */
import type { Employee } from "@/types";
import { teamOf } from "@/lib/groceryPackage";

/** Top of the organization chart. */
export const COMPANY_HEAD = "Lucia Bury";
export const COMPANY_HEAD_TITLE = "Global Operations & Customer Solutions Manager";

/** "Lucia Bury", "Luchie", or Sprout's "Lucia Burry" typo. */
export function isCompanyHead(name = ""): boolean {
  return /\b(lucia|luchie)\b/i.test(name);
}

export const UPPER_HEADS_KEY = "hr_team_upper_heads";
/** Saved edits: one row per team (id = team name). */
export type TeamUpperHeads = { id: string; heads: string[] };

/**
 * As HR set them (Dec 2026). Struc 1 / Atlas Pre-Cast show Lucia as Immediate Supervisor
 * in Sprout, but day to day they are under Ada, Kayla and John Daryll.
 */
export const DEFAULT_UPPER_HEADS: Record<string, string[]> = {
  "Team Simonds Pampanga": ["Exequiel Patrick B. Gomez"],
  "Team Simonds BGC (Arch 1 & Simonds WA)": ["Exequiel Patrick B. Gomez"],
  "Team Atlas Pre-Cast": ["Ada Tenikaityte", "Kayla Grace A. Buniel", "John Daryll J. Reyes"],
  "Team DGS Technical Services": ["Ada Tenikaityte", "Kayla Grace A. Buniel", "John Daryll J. Reyes"],
  "Team Marketing and Business Development": ["Bill", COMPANY_HEAD],
  "Team HVAC (HVAC 1)": ["Tim Graham", "OD"],
  "Team Consolidated Energy (DE-Invoicing & DE-PO)": ["Charry M. Gabales"],
};

export function upperHeadsMap(saved: TeamUpperHeads[]): Map<string, string[]> {
  const map = new Map(Object.entries(DEFAULT_UPPER_HEADS));
  saved.forEach((s) => map.set(s.id, s.heads));
  return map;
}

/** The employee's Upper Head Management, from their team. */
export function upperHeadsOf(e: Employee, map: Map<string, string[]>): string[] {
  const team = teamOf(e)?.team;
  return (team && map.get(team)) || [];
}
