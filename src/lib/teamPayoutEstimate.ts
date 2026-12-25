/* Split-Period Payout Estimate for Team Statistics & Earnings (/team/payouts).
   Evaluates every day inside the selected From–To range against the member's
   dated compensationHistory[] rules (Part 1) and groups consecutive days
   sharing one rule into rate-period segments — so a mid-range promotion
   automatically splits the estimate into one line per period. All figures
   derive from the member's OWN shift logs and their assigned models' revenue
   entries; no seed or fake data. Zero Supabase, zero network. */

import { readTable } from '@/lib/snapshotStore';
import { normalizeEntryHours } from '@/lib/statistics';
import { safeObj, safeTrim, safeArr } from '@/lib/strings';
import {
  effectiveRuleForDate,
  isoToDdMmYyyy,
  ddMmYyyyToIso,
  type CompensationRule,
  type CompensationScope,
} from '@/lib/compensation';
import { loadTeamShifts } from '@/lib/teamShifts';
import { normalizeStreamPlatformMetrics } from '@/lib/platformMetrics';
import { assignmentsOfRowSafe } from '@/lib/teamPayoutsAssignments';
import type { TeamOnboardingRecord } from '@/lib/teamOnboarding';
import type { TeamStatsFilters } from '@/pages/team/TeamFilterBar';

const round2 = (value: number) => Math.round(value * 100) / 100;
const round1 = (value: number) => Math.round(value * 10) / 10;

export function fmtNum(value: number, digits = 1): string {
  return Number.isFinite(value) ? round1(value).toLocaleString('en-US', { maximumFractionDigits: digits }) : '—';
}

/* Zero-division-safe division: em dash when the divisor is 0. */
export function safeDiv(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(denominator) || denominator === 0) return null;
  return numerator / denominator;
}

export function fmtSafeDiv(numerator: number, denominator: number, suffix = ''): string {
  const value = safeDiv(numerator, denominator);
  return value === null ? '—' : fmtNum(value) + suffix;
}

/* ---------- Date-range helpers (ISO yyyy-mm-dd, UTC-safe) ---------- */

function addIsoDays(iso: string, days: number): string {
  const date = new Date(iso + 'T00:00:00Z');
  if (Number.isNaN(date.getTime())) return '';
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

const MAX_ESTIMATE_DAYS = 1100;

/* Resolves the evaluated range: the filter's From–To when set, otherwise
   All Time — from the earliest evidence (rule start / shift / revenue) up to
   today. Returns null when nothing has ever been logged. */
export function resolveEstimateRange(
  member: TeamOnboardingRecord,
  filters: TeamStatsFilters
): { fromIso: string; toIso: string } | null {
  if (filters.range && filters.range.start && filters.range.end) {
    return filters.range.start <= filters.range.end
      ? { fromIso: filters.range.start, toIso: filters.range.end }
      : null;
  }
  if (filters.range && (filters.range.start || filters.range.end)) {
    const start = filters.range.start || filters.range.end;
    const end = filters.range.end || filters.range.start;
    return { fromIso: start, toIso: end };
  }
  let earliest = todayIso();
  for (const rule of member.compensationHistory ?? []) {
    const iso = ddMmYyyyToIso(rule.effectiveFrom);
    if (iso && iso < earliest) earliest = iso;
  }
  for (const shift of loadTeamShifts(member)) {
    if (shift.date && shift.date < earliest) earliest = shift.date;
  }
  for (const row of readTable<Record<string, unknown>>('revenue_entries')) {
    const day = safeTrim(safeObj(row).entry_date).slice(0, 10);
    if (day && day < earliest) earliest = day;
  }
  return { fromIso: earliest, toIso: todayIso() };
}

/* ---------- Per-segment raw aggregates (shifts + revenue + platforms) ---------- */

interface ModelAgg {
  shifts: number;
  hours: number;
  net: number;
  hourlyPay: number;
  commission: number;
  tokens: number;
  offSales: number;
  offRevenue: number;
  streamingRevenue: number;
  subscriptionRevenue: number;
  offPlatformRevenue: number;
}

interface PlatformAgg {
  tokens: number;
  net: number;
  hours: number;
  csvHours: number;
  shifts: number;
}

interface SegmentAgg {
  shifts: number;
  hours: number;
  activeDays: Set<string>;
  streamNet: number;
  offSales: number;
  offRevenue: number;
  allRevenue: number;
  byModel: Map<string, ModelAgg>;
  byPlatform: Map<string, PlatformAgg>;
}

function emptyModelAgg(): ModelAgg {
  return {
    shifts: 0, hours: 0, net: 0, hourlyPay: 0, commission: 0, tokens: 0,
    offSales: 0, offRevenue: 0, streamingRevenue: 0, subscriptionRevenue: 0,
    offPlatformRevenue: 0,
  };
}

function modelKeyFor(member: TeamOnboardingRecord, creatorId: string, nameIndex: Map<string, string>): string {
  return nameIndex.get(creatorId) || creatorId || 'Unknown model';
}

function allowedModelNames(member: TeamOnboardingRecord, filters: TeamStatsFilters, nameIndex: Map<string, string>): Set<string> | null {
  if (filters.modelIds.length === 0) return null;
  const names = new Set<string>();
  for (const id of filters.modelIds) {
    names.add(nameIndex.get(id) || id);
    if (member.assignedModels.includes(id)) names.add(nameIndex.get(id) || id);
  }
  return names;
}

function platformAllowed(filters: TeamStatsFilters, platform: string): boolean {
  return filters.platforms.length === 0 || filters.platforms.includes(platform);
}

/* One pass over the member's shifts + schedule rows + assigned-model revenue
   entries, scoped to a single segment (fromIso..toIso inclusive). */
function aggregateSegment(
  member: TeamOnboardingRecord,
  fromIso: string,
  toIso: string,
  filters: TeamStatsFilters,
  nameIndex: Map<string, string>,
  allowedNames: Set<string> | null,
  shiftCache: ReturnType<typeof loadTeamShifts>,
  rule: CompensationRule
): SegmentAgg {
  const agg: SegmentAgg = {
    shifts: 0, hours: 0, activeDays: new Set(), streamNet: 0,
    offSales: 0, offRevenue: 0, allRevenue: 0,
    byModel: new Map(), byPlatform: new Map(),
  };
  const modelAgg = (model: string): ModelAgg => {
    let entry = agg.byModel.get(model);
    if (!entry) { entry = emptyModelAgg(); agg.byModel.set(model, entry); }
    return entry;
  };
  const platformAgg = (platform: string): PlatformAgg => {
    let entry = agg.byPlatform.get(platform);
    if (!entry) { entry = { tokens: 0, net: 0, hours: 0, csvHours: 0, shifts: 0 }; agg.byPlatform.set(platform, entry); }
    return entry;
  };

  for (const shift of shiftCache) {
    if (shift.status === 'Cancelled') continue;
    const dayIso = safeTrim(shift.checkInAt).slice(0, 10) || shift.date;
    if (dayIso < fromIso || dayIso > toIso) continue;
    if (allowedNames && !allowedNames.has(shift.modelName)) continue;
    const hours = (() => {
      const override = shift.actualHours;
      if (override !== null && override !== undefined && override > 0) return override;
      const [sh, sm] = shift.start.split(':').map(Number);
      const [eh, em] = shift.end.split(':').map(Number);
      const mins = (eh || 0) * 60 + (em || 0) - ((sh || 0) * 60 + (sm || 0));
      return mins > 0 ? mins / 60 : 0;
    })();
    agg.shifts += 1;
    agg.hours += hours;
    agg.activeDays.add(dayIso);
    const model = modelAgg(shift.modelName);
    model.shifts += 1;
    model.hours += hours;
    if (!shift.sandbox) {
      const row = safeObj(
        readTable<Record<string, unknown>>('schedule_shifts').find((r) => safeObj(r).id === shift.id)
      );
      const metrics = normalizeStreamPlatformMetrics(row.platformMetrics);
      const seen = new Set<string>();
      for (const metric of metrics) {
        if (!platformAllowed(filters, metric.platform)) continue;
        if (!seen.has(metric.platform)) { seen.add(metric.platform); platformAgg(metric.platform).shifts += 1; }
        platformAgg(metric.platform).tokens += metric.tokens;
        platformAgg(metric.platform).net += metric.net;
        platformAgg(metric.platform).hours += metric.hours;
      }
      if (seen.size > 0 || metrics.length === 0) {
        const net = metrics.reduce((sum, metric) => sum + (platformAllowed(filters, metric.platform) ? metric.net : 0), 0);
        model.net += net;
        agg.streamNet += net;
        model.hourlyPay += hours * (rule.hourlyRate || 0);
        model.commission += net * ((rule.commissionPercent || 0) / 100);
      }
    }
  }

  const assigned = new Set(member.assignedModels.map((id) => safeTrim(id)).filter(Boolean));
  const revenueFilterIds = filters.modelIds.length > 0
    ? filters.modelIds.filter((id) => assigned.has(id))
    : [...assigned];
  const allowedIds = new Set(revenueFilterIds);
  for (const row of readTable<Record<string, unknown>>('revenue_entries')) {
    const source = safeObj(row);
    const creatorId = safeTrim(source.creator_id);
    if (!allowedIds.has(creatorId)) continue;
    const dayIso = safeTrim(source.entry_date).slice(0, 10);
    if (dayIso < fromIso || dayIso > toIso) continue;
    const platform = safeTrim(source.platform);
    if (!platformAllowed(filters, platform)) continue;
    const gross = Number(source.gross_usd) || 0;
    const csvHours = normalizeEntryHours(source);
    const kind = safeTrim(source.source);
    const model = modelAgg(modelKeyFor(member, creatorId, nameIndex));
    agg.allRevenue += gross;
    if (csvHours > 0) platformAgg(platform).csvHours += csvHours;
    if (kind === 'streaming') model.streamingRevenue += gross;
    else if (kind === 'subscription') model.subscriptionRevenue += gross;
    else if (kind === 'off_platform') {
      model.offSales += 1;
      model.offRevenue += gross;
      agg.offSales += 1;
      agg.offRevenue += gross;
    }
  }
  return agg;
}

/* ---------- Segment pay math per commissionScope ---------- */

export interface EstimatePeriod {
  fromIso: string;
  toIso: string;
  rule: CompensationRule;
  hours: number;
  gross: number;
  hourlyPay: number;
  commissionPay: number;
  flatPay: number;
  total: number;
  agg: SegmentAgg;
}

export interface EstimateResult {
  range: { fromIso: string; toIso: string } | null;
  periods: EstimatePeriod[];
  total: number;
  scope: CompensationScope;
  totalHours: number;
  totalShifts: number;
  totalActiveDays: number;
  totalStreamNet: number;
  totalOffSales: number;
  totalOffRevenue: number;
  totalAllRevenue: number;
  byModel: Map<string, ModelAgg>;
  byPlatform: Map<string, PlatformAgg>;
  assignedCount: number;
  tasksHandled: number;
}

function scopeGross(scope: CompensationScope, agg: SegmentAgg): number {
  if (scope === 'worked_shifts') return agg.streamNet;
  if (scope === 'off_platform_only') return agg.offRevenue;
  if (scope === 'assigned_models_all') return agg.allRevenue;
  return 0;
}

/* Splits the range into consecutive per-rule segments and prices each one.
   Days before the first effective rule are skipped (nothing was payable). */
export function buildEstimate(
  member: TeamOnboardingRecord,
  filters: TeamStatsFilters
): EstimateResult {
  const rules = member.compensationHistory ?? [];
  const range = resolveEstimateRange(member, filters);
  const nameIndex = new Map<string, string>();
  for (const row of readTable<Record<string, unknown>>('creators')) {
    const source = safeObj(row);
    const id = safeTrim(source.id);
    if (id) nameIndex.set(id, safeTrim(source.display_name) || safeTrim(source.name) || safeTrim(source.stage_name) || id);
  }
  const allowedNames = allowedModelNames(member, filters, nameIndex);
  const shiftCache = loadTeamShifts(member);

  const empty: EstimateResult = {
    range, periods: [], total: 0, scope: 'none', totalHours: 0, totalShifts: 0,
    totalActiveDays: 0, totalStreamNet: 0, totalOffSales: 0, totalOffRevenue: 0,
    totalAllRevenue: 0, byModel: new Map(), byPlatform: new Map(),
    assignedCount: member.assignedModels.length, tasksHandled: 0,
  };
  if (!range || rules.length === 0) return empty;

  const periods: EstimatePeriod[] = [];
  let cursor = range.fromIso;
  const hardEnd = range.toIso;
  let guard = 0;
  while (cursor <= hardEnd && guard < MAX_ESTIMATE_DAYS) {
    guard += 1;
    const rule = effectiveRuleForDate(rules, isoToDdMmYyyy(cursor));
    if (!rule) { cursor = addIsoDays(cursor, 1); continue; }
    let segmentEnd = cursor;
    while (segmentEnd < hardEnd) {
      const nextDay = addIsoDays(segmentEnd, 1);
      const nextRule = effectiveRuleForDate(rules, isoToDdMmYyyy(nextDay));
      if (!nextRule || nextRule.id !== rule.id) break;
      segmentEnd = nextDay;
      guard += 1;
      if (guard >= MAX_ESTIMATE_DAYS) break;
    }
    const agg = aggregateSegment(member, cursor, segmentEnd, filters, nameIndex, allowedNames, shiftCache, rule);
    const hours = round2(agg.hours);
    const gross = round2(scopeGross(rule.commissionScope, agg));
    const hourlyPay = round2(hours * (rule.hourlyRate || 0));
    const commissionPay = round2(gross * ((rule.commissionPercent || 0) / 100));
    /* Flat fee applies once per rate period segment. */
    const flatPay = rule.flatMonthlyOrPerTask > 0 ? round2(rule.flatMonthlyOrPerTask) : 0;
    periods.push({
      fromIso: cursor,
      toIso: segmentEnd,
      rule,
      hours,
      gross,
      hourlyPay,
      commissionPay,
      flatPay,
      total: round2(hourlyPay + commissionPay + flatPay),
      agg,
    });
    cursor = addIsoDays(segmentEnd, 1);
  }

  const merged: EstimateResult = {
    ...empty,
    periods,
    total: round2(periods.reduce((sum, period) => sum + period.total, 0)),
    scope: latestScope(member),
    totalHours: round2(periods.reduce((sum, period) => sum + period.hours, 0)),
    totalShifts: periods.reduce((sum, period) => sum + period.agg.shifts, 0),
    totalActiveDays: new Set(periods.flatMap((period) => [...period.agg.activeDays])).size,
    totalStreamNet: round2(periods.reduce((sum, period) => sum + period.agg.streamNet, 0)),
    totalOffSales: periods.reduce((sum, period) => sum + period.agg.offSales, 0),
    totalOffRevenue: round2(periods.reduce((sum, period) => sum + period.agg.offRevenue, 0)),
    totalAllRevenue: round2(periods.reduce((sum, period) => sum + period.agg.allRevenue, 0)),
    byModel: mergeModels(periods),
    byPlatform: mergePlatforms(periods),
    tasksHandled: countTasksHandled(member, filters),
  };
  return merged;
}

/* The section layout follows the member's current (latest) commissionScope,
   matching the pinned filter bar's scope pills. */
export function latestScope(member: TeamOnboardingRecord): CompensationScope {
  const rules = member.compensationHistory ?? [];
  const today = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const todayDdMm = pad(today.getDate()) + '/' + pad(today.getMonth() + 1) + '/' + today.getFullYear();
  const latest = effectiveRuleForDate(rules, todayDdMm) ?? rules[0] ?? null;
  return latest?.commissionScope ?? 'none';
}

function mergeModels(periods: EstimatePeriod[]): Map<string, ModelAgg> {
  const merged = new Map<string, ModelAgg>();
  for (const period of periods) {
    for (const [model, entry] of period.agg.byModel) {
      const current = merged.get(model) ?? emptyModelAgg();
      current.shifts += entry.shifts;
      current.hours += entry.hours;
      current.net += entry.net;
      current.hourlyPay += entry.hourlyPay;
      current.commission += entry.commission;
      current.tokens += entry.tokens;
      current.offSales += entry.offSales;
      current.offRevenue += entry.offRevenue;
      current.streamingRevenue += entry.streamingRevenue;
      current.subscriptionRevenue += entry.subscriptionRevenue;
      current.offPlatformRevenue += entry.offPlatformRevenue;
      merged.set(model, current);
    }
  }
  return merged;
}

function mergePlatforms(periods: EstimatePeriod[]): Map<string, PlatformAgg> {
  const merged = new Map<string, PlatformAgg>();
  for (const period of periods) {
    for (const [platform, entry] of period.agg.byPlatform) {
      const current = merged.get(platform) ?? { tokens: 0, net: 0, hours: 0, csvHours: 0, shifts: 0 };
      current.tokens += entry.tokens;
      current.net += entry.net;
      current.hours += entry.hours;
      current.csvHours += entry.csvHours;
      current.shifts += entry.shifts;
      merged.set(platform, current);
    }
  }
  return merged;
}

/* Tasks handled: tasks whose creator is one of the member's assigned models. */
function countTasksHandled(member: TeamOnboardingRecord, filters: TeamStatsFilters): number {
  const assigned = new Set(member.assignedModels.map((id) => safeTrim(id)).filter(Boolean));
  if (assigned.size === 0) return 0;
  const visible = filters.modelIds.length > 0
    ? filters.modelIds.filter((id) => assigned.has(id))
    : [...assigned];
  if (visible.length === 0) return 0;
  const allowed = new Set(visible);
  return readTable<Record<string, unknown>>('tasks')
    .map((row) => safeObj(row))
    .filter((row) => allowed.has(safeTrim(row.creator_id))).length;
}

/* `01/12/2026 – 14/12/2026 (Coach — $15/hr, 0%)` label for one period line. */
export function periodLineLabel(period: EstimatePeriod): string {
  const role = safeTrim(period.rule.roleLabel) || 'Team Member';
  const bits: string[] = [];
  if (period.rule.hourlyRate > 0) bits.push('$' + period.rule.hourlyRate + '/hr');
  if (period.rule.flatMonthlyOrPerTask > 0) bits.push('$' + period.rule.flatMonthlyOrPerTask + ' flat');
  bits.push(period.rule.commissionPercent + '%');
  return (
    period.fromIso.split('-').reverse().join('/') +
    ' – ' +
    period.toIso.split('-').reverse().join('/') +
    ' (' + role + ' — ' + bits.join(', ') + ')'
  );
}

export type { ModelAgg, PlatformAgg, SegmentAgg };
