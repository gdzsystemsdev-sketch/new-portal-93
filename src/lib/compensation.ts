/* Dated Compensation History — admin-managed per team member, stored on the
   team_onboarding record (shared snapshot store, minicookies_snapshot in
   localStorage, baseline projectSnapshot.json). Zero Supabase, zero network.

   Each rule is a dated rate card: on any shift or payout day the rule whose
   effectiveFrom is the LATEST date on or before that day applies, so mid-month
   promotions never retroactively rewrite earlier dates. */

import { readTable } from '@/lib/snapshotStore';
import { safeObj, safeTrim } from '@/lib/strings';

export const COMPENSATION_SCOPES = [
  'worked_shifts',
  'assigned_models_all',
  'off_platform_only',
  'none',
] as const;
export type CompensationScope = (typeof COMPENSATION_SCOPES)[number];

export const COMPENSATION_SCOPE_LABELS: Record<CompensationScope, string> = {
  worked_shifts: 'Worked Shifts Only',
  assigned_models_all: 'All Assigned-Model Revenue',
  off_platform_only: 'Off-Platform Sales Only',
  none: 'No Commission (Hourly / Flat Only)',
};

export interface CompensationRule {
  id: string;
  /** Strict dd/mm/yyyy — the day this rate starts applying. */
  effectiveFrom: string;
  roleLabel: string;
  hourlyRate: number;
  flatMonthlyOrPerTask: number;
  commissionPercent: number;
  commissionScope: CompensationScope;
}

/* ---------- dd/mm/yyyy <-> ISO converters (local, zero dependencies) ---------- */

export function ddMmYyyyToIso(value: string): string {
  const match = safeTrim(value).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return '';
  const day = Number(match[1]);
  const month = Number(match[2]);
  if (day < 1 || day > 31 || month < 1 || month > 12) return '';
  return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
}

export function isoToDdMmYyyy(value: string): string {
  const match = safeTrim(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

export function isValidDdMmYyyy(value: string): boolean {
  return ddMmYyyyToIso(value) !== '';
}

export function todayDdMmYyyy(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return pad(now.getDate()) + '/' + pad(now.getMonth() + 1) + '/' + now.getFullYear();
}

export function newCompensationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'comp-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/* ---------- Normalization (persistence round-trips) ---------- */

export function normalizeCompensationRule(raw: unknown): CompensationRule | null {
  const source = safeObj(raw);
  const iso = ddMmYyyyToIso(safeTrim(source.effectiveFrom));
  if (!iso) return null;
  const scope = COMPENSATION_SCOPES.find((entry) => entry === source.commissionScope) ?? 'none';
  const num = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
  return {
    id: safeTrim(source.id) || newCompensationId(),
    effectiveFrom: isoToDdMmYyyy(iso),
    roleLabel: safeTrim(source.roleLabel),
    hourlyRate: num(source.hourlyRate),
    flatMonthlyOrPerTask: num(source.flatMonthlyOrPerTask),
    commissionPercent: num(source.commissionPercent),
    commissionScope: scope,
  };
}

export function normalizeCompensationHistory(raw: unknown): CompensationRule[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(normalizeCompensationRule)
    .filter((rule): rule is CompensationRule => rule !== null)
    .sort((a, b) => ddMmYyyyToIso(b.effectiveFrom).localeCompare(ddMmYyyyToIso(a.effectiveFrom)));
}

/* ---------- The dated-rate lookup helper ---------- */

/* Given the member's rules and a shift/day date (dd/mm/yyyy), returns the
   active rule: the entry whose effectiveFrom is the latest date <= that day.
   Returns null when no rule has taken effect yet. */
export function effectiveRuleForDate(
  rules: CompensationRule[],
  dateDdMmYyyy: string
): CompensationRule | null {
  const targetIso = ddMmYyyyToIso(dateDdMmYyyy);
  if (!targetIso) return null;
  return (
    rules
      .filter((rule) => {
        const iso = ddMmYyyyToIso(rule.effectiveFrom);
        return iso !== '' && iso <= targetIso;
      })
      .sort((a, b) => ddMmYyyyToIso(b.effectiveFrom).localeCompare(ddMmYyyyToIso(a.effectiveFrom)))[0] ??
    null
  );
}

/* Same lookup straight from storage: member id + shift/day date. */
export function activeCompensationRuleForMember(
  memberId: string,
  dateDdMmYyyy: string
): CompensationRule | null {
  const id = safeTrim(memberId);
  if (!id) return null;
  const row = readTable<Record<string, unknown>>('team_onboarding')
    .map((entry) => safeObj(entry))
    .find((entry) => safeTrim(entry.id) === id);
  if (!row) return null;
  return effectiveRuleForDate(normalizeCompensationHistory(row.compensationHistory), dateDdMmYyyy);
}

/* One-line human summary of a rule set, used in promotion-history diffs. */
export function compensationSummary(rules: CompensationRule[]): string {
  if (rules.length === 0) return 'No dated compensation rules';
  const latest = [...rules].sort((a, b) =>
    ddMmYyyyToIso(b.effectiveFrom).localeCompare(ddMmYyyyToIso(a.effectiveFrom))
  )[0];
  const bits: string[] = [];
  if (latest.hourlyRate > 0) bits.push('$' + latest.hourlyRate + '/hr');
  if (latest.flatMonthlyOrPerTask > 0) bits.push('$' + latest.flatMonthlyOrPerTask + ' flat');
  if (latest.commissionPercent > 0)
    bits.push(latest.commissionPercent + '% ' + COMPENSATION_SCOPE_LABELS[latest.commissionScope]);
  if (bits.length === 0) bits.push('no pay components set');
  return (
    rules.length +
    ' rule' +
    (rules.length === 1 ? '' : 's') +
    ' · latest ' +
    latest.effectiveFrom +
    (latest.roleLabel ? ' · ' + latest.roleLabel : '') +
    ' · ' +
    bits.join(' + ')
  );
}
