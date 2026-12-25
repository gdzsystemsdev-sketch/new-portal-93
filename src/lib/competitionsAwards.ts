/* Extended Competitions + idempotent Competition Awards ledger — 100%
   local-only. Both live in the shared snapshot store (minicookies_snapshot in
   localStorage, baselined by src/data/projectSnapshot.json): competitions in
   the existing `competitions` table (extended fields written alongside the
   legacy mirrors so the current Admin/Model competition pages keep reading
   them) and awards in the dedicated `competition_awards` table.
   Zero Supabase, zero network, zero webhooks — `announceToDiscord` is a local
   boolean flag only. */

import { readTable, writeTable } from '@/lib/snapshotStore';
import { safeArr, safeObj, safeTrim } from '@/lib/strings';
import { newId } from '@/lib/modelCompetitions';

/* ---------- Enums ---------- */

export const COMPETITION_METRIC_TYPES = [
  'tokens',
  'revenue_usd',
  'stream_hours',
  'consistent_shifts',
] as const;
export type CompetitionMetricType = (typeof COMPETITION_METRIC_TYPES)[number];

export const COMPETITION_CADENCES = ['daily', 'weekly', 'monthly', 'custom'] as const;
export type CompetitionCadence = (typeof COMPETITION_CADENCES)[number];

export const COMPETITION_RULE_MODES = ['highest_rank', 'milestone_target'] as const;
export type CompetitionRuleMode = (typeof COMPETITION_RULE_MODES)[number];

export const COMPETITION_AUDIENCES = ['models', 'team', 'both'] as const;
export type CompetitionAudience = (typeof COMPETITION_AUDIENCES)[number];

export const EXTENDED_COMPETITION_STATUSES = ['upcoming', 'active', 'completed'] as const;
export type ExtendedCompetitionStatus = (typeof EXTENDED_COMPETITION_STATUSES)[number];

export const COMPETITION_REWARD_KINDS = [
  'cash_bonus',
  'giveback',
  'giveaway',
  'spa_day',
  'hotel_getaway',
  'luxury_item',
  'custom',
] as const;
export type CompetitionRewardKind = (typeof COMPETITION_REWARD_KINDS)[number];

export const COMPETITION_AWARD_STATUSES = ['pending', 'paid', 'fulfilled'] as const;
export type CompetitionAwardStatus = (typeof COMPETITION_AWARD_STATUSES)[number];

/* ---------- Legacy <-> extended mapping ---------- */

const LEGACY_METRIC_MAP: Record<string, CompetitionMetricType> = {
  'total tokens': 'tokens',
  'gross revenue (usd)': 'revenue_usd',
  'streaming hours': 'stream_hours',
  'consistent shifts': 'consistent_shifts',
};

const REVERSE_METRIC_MAP: Record<CompetitionMetricType, string> = {
  tokens: 'Total Tokens',
  revenue_usd: 'Gross Revenue (USD)',
  stream_hours: 'Streaming Hours',
  consistent_shifts: 'Consistent Shifts',
};

const LEGACY_REWARD_MAP: Record<string, CompetitionRewardKind> = {
  'luxury interactive device': 'luxury_item',
  'sponsored spa day': 'spa_day',
  'luxury weekend hotel getaway': 'hotel_getaway',
};

/* ---------- Extended competition record ---------- */

export interface ExtendedCompetition {
  id: string;
  title: string;
  metricType: CompetitionMetricType;
  cadence: CompetitionCadence;
  ruleMode: CompetitionRuleMode;
  /** Milestone target for ruleMode 'milestone_target'; null for 'highest_rank'. */
  targetValue: number | null;
  audience: CompetitionAudience;
  /** Model or team-member ids. Empty array = everyone in the audience. */
  eligibleIds: string[];
  /** Always true — there is no opt-in or accept flow. */
  autoEnroll: true;
  startDateIso: string;
  endDateIso: string;
  status: ExtendedCompetitionStatus;
  rewardKind: CompetitionRewardKind;
  rewardLabel: string;
  /** Cash amount in USD — always 0 for non-cash reward kinds. */
  rewardCashUsd: number;
  agencyCostUsd: number;
  /** Local flag only — never triggers any webhook or network call. */
  announceToDiscord: boolean;
  created_at: string;
  updated_at: string;
}

export interface ExtendedCompetitionInput {
  title: string;
  metricType: CompetitionMetricType;
  cadence: CompetitionCadence;
  ruleMode: CompetitionRuleMode;
  targetValue: number | null;
  audience: CompetitionAudience;
  eligibleIds: string[];
  startDateIso: string;
  endDateIso: string;
  status: ExtendedCompetitionStatus;
  rewardKind: CompetitionRewardKind;
  rewardLabel: string;
  rewardCashUsd: number;
  agencyCostUsd: number;
  announceToDiscord: boolean;
}

function numOr(value: unknown, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function enumOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  const raw = safeTrim(value).toLowerCase();
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
}

function legacyMetricType(value: unknown): CompetitionMetricType {
  const raw = safeTrim(value).toLowerCase();
  const mapped = LEGACY_METRIC_MAP[raw];
  if (mapped) return mapped;
  return enumOf(value, COMPETITION_METRIC_TYPES, 'tokens');
}

function legacyRewardKind(value: unknown): CompetitionRewardKind {
  const mapped = LEGACY_REWARD_MAP[safeTrim(value).toLowerCase()];
  if (mapped) return mapped;
  return enumOf(value, COMPETITION_REWARD_KINDS, 'custom');
}

function stringListValue(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => safeTrim(entry)).filter(Boolean);
}

/* Reads any stored competitions row — new extended rows and legacy rows
   (metric_type / target_value / start_date / eligible_creators / reward_tier)
   both normalize into the extended shape, so nothing is lost on migration. */
export function normalizeExtendedCompetition(raw: unknown): ExtendedCompetition | null {
  const row = safeObj(raw);
  const id = safeTrim(row.id);
  if (!id) return null;
  const now = new Date().toISOString();
  const title = safeTrim(row.title);
  const rewardKind = legacyRewardKind(row.rewardKind ?? row.reward_tier);
  const rewardLabel =
    safeTrim(row.rewardLabel) || safeTrim(row.reward_tier) || 'Custom reward';
  /* Non-cash reward kinds always carry 0 cash — legacy rows never had cash. */
  const rewardCashUsd = rewardKind === 'cash_bonus' ? Math.max(0, numOr(row.rewardCashUsd, 0)) : 0;
  const targetValue = numOrNull(row.targetValue ?? row.target_value);
  return {
    id,
    title,
    metricType: legacyMetricType(row.metricType ?? row.metric_type),
    cadence: enumOf(row.cadence, COMPETITION_CADENCES, 'custom'),
    ruleMode: enumOf(row.ruleMode, COMPETITION_RULE_MODES, 'milestone_target'),
    targetValue: targetValue !== null && targetValue > 0 ? targetValue : null,
    audience: enumOf(row.audience, COMPETITION_AUDIENCES, 'models'),
    eligibleIds: stringListValue(row.eligibleIds ?? row.eligible_creators),
    autoEnroll: true,
    startDateIso: safeTrim(row.startDateIso ?? row.start_date),
    endDateIso: safeTrim(row.endDateIso ?? row.end_date),
    status: enumOf(row.status, EXTENDED_COMPETITION_STATUSES, 'upcoming'),
    rewardKind,
    rewardLabel,
    rewardCashUsd,
    agencyCostUsd: Math.max(0, numOr(row.agencyCostUsd, rewardCashUsd)),
    announceToDiscord: row.announceToDiscord === true,
    created_at: safeTrim(row.created_at) || now,
    updated_at: safeTrim(row.updated_at) || now,
  };
}

/* Extended fields are written alongside the legacy mirror fields so the
   existing Admin Competitions page and Model Competitions page keep working
   against the same rows. */
function toStorageRow(competition: ExtendedCompetition): Record<string, unknown> {
  const statusLabel =
    competition.status.charAt(0).toUpperCase() + competition.status.slice(1);
  return {
    id: competition.id,
    title: competition.title,
    metricType: competition.metricType,
    cadence: competition.cadence,
    ruleMode: competition.ruleMode,
    targetValue: competition.targetValue,
    audience: competition.audience,
    eligibleIds: competition.eligibleIds,
    autoEnroll: true,
    startDateIso: competition.startDateIso,
    endDateIso: competition.endDateIso,
    rewardKind: competition.rewardKind,
    rewardLabel: competition.rewardLabel,
    rewardCashUsd: competition.rewardCashUsd,
    agencyCostUsd: competition.agencyCostUsd,
    announceToDiscord: competition.announceToDiscord,
    /* Legacy mirrors */
    metric_type: REVERSE_METRIC_MAP[competition.metricType],
    target_value: competition.targetValue ?? 0,
    start_date: competition.startDateIso,
    end_date: competition.endDateIso,
    eligible_creators: competition.eligibleIds,
    reward_tier: competition.rewardLabel,
    /* Legacy pages filter and pill on capitalized statuses. */
    status: statusLabel,
    created_at: competition.created_at,
    updated_at: competition.updated_at,
  };
}

export function loadExtendedCompetitions(): ExtendedCompetition[] {
  return readTable<Record<string, unknown>>('competitions')
    .map((row) => normalizeExtendedCompetition(row))
    .filter((competition): competition is ExtendedCompetition => competition !== null)
    .sort((a, b) => a.startDateIso.localeCompare(b.startDateIso) || a.title.localeCompare(b.title));
}

export function loadExtendedCompetition(id: string): ExtendedCompetition | null {
  const target = safeTrim(id);
  if (!target) return null;
  return loadExtendedCompetitions().find((competition) => competition.id === target) ?? null;
}

/* Creates or updates one extended competition. New records get a local UUID
   id; existing records keep theirs (idempotent upsert by id). */
export function saveExtendedCompetition(input: ExtendedCompetitionInput, existingId = ''): ExtendedCompetition | null {
  const title = safeTrim(input.title);
  if (!title) return null;
  const now = new Date().toISOString();
  const rows = readTable<Record<string, unknown>>('competitions');
  const targetId = safeTrim(existingId);
  const existing = targetId
    ? rows.map((row) => normalizeExtendedCompetition(row)).find((c) => c?.id === targetId) ?? null
    : null;
  const competition: ExtendedCompetition = {
    id: existing?.id ?? 'comp-' + newId(),
    title,
    metricType: input.metricType,
    cadence: input.cadence,
    ruleMode: input.ruleMode,
    targetValue: input.ruleMode === 'milestone_target' ? input.targetValue : null,
    audience: input.audience,
    eligibleIds: input.eligibleIds,
    autoEnroll: true,
    startDateIso: safeTrim(input.startDateIso),
    endDateIso: safeTrim(input.endDateIso),
    status: input.status,
    rewardKind: input.rewardKind,
    rewardLabel: safeTrim(input.rewardLabel) || 'Custom reward',
    rewardCashUsd: input.rewardKind === 'cash_bonus' ? Math.max(0, numOr(input.rewardCashUsd, 0)) : 0,
    agencyCostUsd: Math.max(0, numOr(input.agencyCostUsd, input.rewardCashUsd)),
    announceToDiscord: input.announceToDiscord === true,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  };
  const next = existing
    ? rows.map((row) => (safeTrim(safeObj(row).id) === competition.id ? toStorageRow(competition) : row))
    : [...rows, toStorageRow(competition)];
  writeTable('competitions', next);
  return competition;
}

/* Removes the competition row. Award ledger records are intentionally kept —
   they are a payment history and must survive the competition itself. */
export function deleteExtendedCompetition(id: string): boolean {
  const target = safeTrim(id);
  if (!target) return false;
  const rows = readTable<Record<string, unknown>>('competitions');
  const kept = rows.filter((row) => safeTrim(safeObj(row).id) !== target);
  if (kept.length === rows.length) return false;
  writeTable('competitions', kept);
  return true;
}

/* ---------- Awards ledger ---------- */

export const COMPETITION_AWARDS_TABLE = 'competition_awards';

export type AwardRecipientType = 'model' | 'team';

export interface CompetitionAward {
  id: string;
  competitionId: string;
  competitionTitle: string;
  recipientId: string;
  recipientType: AwardRecipientType;
  recipientName: string;
  payoutKind: 'cash_payout' | 'non_cash_prize';
  rewardLabel: string;
  cashPayoutUsd: number;
  agencyCostUsd: number;
  status: CompetitionAwardStatus;
  awardedAtIso: string;
}

function resolveRecipientType(recipientId: string): AwardRecipientType {
  const id = safeTrim(recipientId);
  const isTeam = readTable<Record<string, unknown>>('team_onboarding').some(
    (row) => safeTrim(safeObj(row).id) === id
  );
  return isTeam ? 'team' : 'model';
}

function resolveRecipientName(recipientId: string, recipientType: AwardRecipientType): string {
  const id = safeTrim(recipientId);
  if (recipientType === 'team') {
    const row = readTable<Record<string, unknown>>('team_onboarding')
      .map((entry) => safeObj(entry))
      .find((entry) => safeTrim(entry.id) === id);
    return safeTrim(row?.fullName) || 'Unknown team member';
  }
  const row = readTable<Record<string, unknown>>('creators')
    .map((entry) => safeObj(entry))
    .find((entry) => safeTrim(entry.id) === id);
  return (
    safeTrim(row?.display_name) || safeTrim(row?.name) || safeTrim(row?.stage_name) || 'Unknown model'
  );
}

function normalizeAward(raw: unknown): CompetitionAward | null {
  const row = safeObj(raw);
  const id = safeTrim(row.id);
  const competitionId = safeTrim(row.competitionId);
  const recipientId = safeTrim(row.recipientId);
  if (!id || !competitionId || !recipientId) return null;
  const payoutKind = safeTrim(row.payoutKind) === 'cash_payout' ? 'cash_payout' : 'non_cash_prize';
  const cash = Math.max(0, numOr(row.cashPayoutUsd, 0));
  return {
    id,
    competitionId,
    competitionTitle: safeTrim(row.competitionTitle),
    recipientId,
    recipientType: safeTrim(row.recipientType) === 'team' ? 'team' : 'model',
    recipientName: safeTrim(row.recipientName),
    payoutKind,
    rewardLabel: safeTrim(row.rewardLabel),
    cashPayoutUsd: payoutKind === 'cash_payout' ? cash : 0,
    agencyCostUsd: Math.max(0, numOr(row.agencyCostUsd, cash)),
    status: enumOf(row.status, COMPETITION_AWARD_STATUSES, 'pending'),
    awardedAtIso: safeTrim(row.awardedAtIso),
  };
}

function persistAwards(rows: CompetitionAward[]): void {
  writeTable(
    COMPETITION_AWARDS_TABLE,
    rows as unknown as Record<string, unknown>[]
  );
}

export function loadCompetitionAwards(competitionId = ''): CompetitionAward[] {
  const rows = readTable<Record<string, unknown>>(COMPETITION_AWARDS_TABLE)
    .map((row) => normalizeAward(row))
    .filter((award): award is CompetitionAward => award !== null);
  const target = safeTrim(competitionId);
  const scoped = target ? rows.filter((award) => award.competitionId === target) : rows;
  return scoped.sort(
    (a, b) => b.awardedAtIso.localeCompare(a.awardedAtIso) || a.recipientName.localeCompare(b.recipientName)
  );
}

export function loadCompetitionAwardsSummary(): {
  pendingCashUsd: number;
  paidCashUsd: number;
  totalAgencyCostUsd: number;
  pendingCount: number;
  settledCount: number;
} {
  const awards = loadCompetitionAwards();
  let pendingCashUsd = 0;
  let paidCashUsd = 0;
  let totalAgencyCostUsd = 0;
  let pendingCount = 0;
  let settledCount = 0;
  for (const award of awards) {
    totalAgencyCostUsd += award.agencyCostUsd;
    if (award.status === 'pending') {
      pendingCount += 1;
      pendingCashUsd += award.cashPayoutUsd;
    } else {
      settledCount += 1;
      paidCashUsd += award.cashPayoutUsd;
    }
  }
  return { pendingCashUsd, paidCashUsd, totalAgencyCostUsd, pendingCount, settledCount };
}

/* Idempotency guard: an award is keyed by competitionId + recipientId. Once a
   record exists for that pair it is returned untouched — winners can never be
   double-paid no matter how many times issuance runs. */
export function findCompetitionAward(competitionId: string, recipientId: string): CompetitionAward | null {
  const comp = safeTrim(competitionId);
  const recipient = safeTrim(recipientId);
  if (!comp || !recipient) return null;
  return (
    loadCompetitionAwards().find(
      (award) => award.competitionId === comp && award.recipientId === recipient
    ) ?? null
  );
}

/* ---------- Winner resolution ---------- */

export interface AwardWinner {
  recipientId: string;
  recipientType: AwardRecipientType;
  progressValue: number;
}

function progressRowsFor(competitionId: string): { recipientId: string; value: number }[] {
  const target = safeTrim(competitionId);
  return readTable<Record<string, unknown>>('competition_progress')
    .map((row) => safeObj(row))
    .filter((row) => safeTrim(row.competition_id) === target)
    .map((row) => ({
      recipientId: safeTrim(row.creator_id) || safeTrim(row.creatorId) || safeTrim(row.recipientId),
      value: Math.max(0, numOr(row.progress_value, 0)),
    }))
    .filter((row) => row.recipientId);
}

/* highest_rank: the single top performer. milestone_target: everyone at or
   above the target. Both are scoped to eligibleIds when that list is
   non-empty; autoEnroll means no accept flow is required. */
export function resolveCompetitionWinners(competition: ExtendedCompetition): AwardWinner[] {
  const rows = progressRowsFor(competition.id);
  const eligible =
    competition.eligibleIds.length > 0
      ? rows.filter((row) => competition.eligibleIds.includes(row.recipientId))
      : rows;
  if (competition.ruleMode === 'highest_rank') {
    const top = [...eligible].sort((a, b) => b.value - a.value)[0];
    if (!top || top.value <= 0) return [];
    return [{ recipientId: top.recipientId, recipientType: resolveRecipientType(top.recipientId), progressValue: top.value }];
  }
  if (competition.targetValue === null || competition.targetValue <= 0) return [];
  return eligible
    .filter((row) => row.value >= (competition.targetValue ?? Infinity))
    .map((row) => ({
      recipientId: row.recipientId,
      recipientType: resolveRecipientType(row.recipientId),
      progressValue: row.value,
    }));
}

function buildAward(competition: ExtendedCompetition, winner: AwardWinner): CompetitionAward {
  const isCash = competition.rewardKind === 'cash_bonus';
  return {
    id: 'award-' + newId(),
    competitionId: competition.id,
    competitionTitle: competition.title,
    recipientId: winner.recipientId,
    recipientType: winner.recipientType,
    recipientName: resolveRecipientName(winner.recipientId, winner.recipientType),
    payoutKind: isCash ? 'cash_payout' : 'non_cash_prize',
    rewardLabel: competition.rewardLabel,
    cashPayoutUsd: isCash ? competition.rewardCashUsd : 0,
    agencyCostUsd: competition.agencyCostUsd,
    status: 'pending',
    awardedAtIso: new Date().toISOString(),
  };
}

/* Issues awards for every current winner of a competition. Existing
   competitionId + recipientId pairs are never rewritten or duplicated, so
   repeated calls (or a re-run after more people hit the milestone) only add
   genuinely new winners. */
export function issueCompetitionAwards(competitionId: string): CompetitionAward[] {
  const competition = loadExtendedCompetition(competitionId);
  if (!competition) return [];
  for (const winner of resolveCompetitionWinners(competition)) {
    if (findCompetitionAward(competition.id, winner.recipientId)) continue;
    const awards = loadCompetitionAwards();
    persistAwards([buildAward(competition, winner), ...awards]);
  }
  return loadCompetitionAwards(competition.id);
}

/* Manual "Award / Settle Winner(s)" issuance with admin-confirmed amounts.
   Strictly idempotent: an existing competitionId + recipientId pair is never
   rewritten or re-paid, no matter what amounts are passed. */
export function awardCompetitionWinner(
  competition: ExtendedCompetition,
  recipientId: string,
  cashPayoutUsd: number,
  agencyCostUsd: number
): { award: CompetitionAward; created: boolean } | null {
  const comp = loadExtendedCompetition(competition.id);
  const recipient = safeTrim(recipientId);
  if (!comp || !recipient) return null;
  const existing = findCompetitionAward(comp.id, recipient);
  if (existing) return { award: existing, created: false };
  const isCash = comp.rewardKind === 'cash_bonus';
  const cash = isCash ? Math.max(0, Number.isFinite(cashPayoutUsd) ? cashPayoutUsd : 0) : 0;
  const recipientType = resolveRecipientType(recipient);
  const award: CompetitionAward = {
    id: 'award-' + newId(),
    competitionId: comp.id,
    competitionTitle: comp.title,
    recipientId: recipient,
    recipientType,
    recipientName: resolveRecipientName(recipient, recipientType),
    payoutKind: isCash ? 'cash_payout' : 'non_cash_prize',
    rewardLabel: comp.rewardLabel,
    cashPayoutUsd: cash,
    agencyCostUsd: Math.max(0, Number.isFinite(agencyCostUsd) ? agencyCostUsd : cash),
    status: 'pending',
    awardedAtIso: new Date().toISOString(),
  };
  persistAwards([award, ...loadCompetitionAwards()]);
  return { award, created: true };
}

/* Manual issuance for a specific recipient (admin override outside the
   automatic winner computation) — still strictly one record per pair. */
export function ensureCompetitionAward(
  competitionId: string,
  recipientId: string
): { award: CompetitionAward; created: boolean } | null {
  const competition = loadExtendedCompetition(competitionId);
  if (!competition) return null;
  const existing = findCompetitionAward(competition.id, recipientId);
  if (existing) return { award: existing, created: false };
  const award = buildAward(competition, {
    recipientId: safeTrim(recipientId),
    recipientType: resolveRecipientType(recipientId),
    progressValue: 0,
  });
  persistAwards([award, ...loadCompetitionAwards()]);
  return { award, created: true };
}

/* Status transitions: pending -> paid (cash) or fulfilled (non-cash).
   Setting the same status again is a no-op (idempotent). */
export function setCompetitionAwardStatus(awardId: string, status: CompetitionAwardStatus): CompetitionAward | null {
  const target = safeTrim(awardId);
  if (!target) return null;
  const rows = loadCompetitionAwards();
  const index = rows.findIndex((award) => award.id === target);
  if (index < 0) return null;
  if (rows[index].status === status) return rows[index];
  const next = [...rows];
  next[index] = { ...next[index], status };
  persistAwards(next);
  return next[index];
}

/* Admin edit of the agency cost on an issued win. Only agencyCostUsd is
   editable here — cash payout amounts are locked once the award exists. */
export function updateCompetitionAwardCost(awardId: string, agencyCostUsd: number): CompetitionAward | null {
  const target = safeTrim(awardId);
  if (!target) return null;
  const rows = loadCompetitionAwards();
  const index = rows.findIndex((award) => award.id === target);
  if (index < 0) return null;
  const next = [...rows];
  next[index] = { ...next[index], agencyCostUsd: Math.max(0, numOr(agencyCostUsd, next[index].agencyCostUsd)) };
  persistAwards(next);
  return next[index];
}

export function markCompetitionAwardPaid(awardId: string): CompetitionAward | null {
  return setCompetitionAwardStatus(awardId, 'paid');
}

export function markCompetitionAwardFulfilled(awardId: string): CompetitionAward | null {
  return setCompetitionAwardStatus(awardId, 'fulfilled');
}
