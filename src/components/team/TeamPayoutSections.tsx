/* Split-Period Payout Summary card + role-adaptive collapsible sections for
   /team/payouts. The estimate card renders one line per rate period
   (dd/mm/yyyy – dd/mm/yyyy (Role — $X/hr, N%): $T) with an exact $0.01 total.
   The sections below it adapt to the member's commissionScope: worked_shifts
   (Stream Chatter), off_platform_only (Off-Platform Chatter),
   assigned_models_all (Account Manager) and none (Coach / Tech Support /
   Profile Operator). Expand/Collapse All persists in localStorage. */

import { useMemo, useState } from 'react';
import {
  CalendarRange, Clock, Coffee, DollarSign, Globe, HandCoins, ListChecks,
  MessageCircle, Package, Radio, Smartphone, Users, Wallet,
} from 'lucide-react';
import SectionAccordion from '@/components/statistics/SectionAccordion';
import { loadSectionState, saveSectionState } from '@/lib/sectionState';
import {
  buildEstimate, fmtNum, fmtSafeDiv, latestScope, periodLineLabel,
  type EstimateResult, type EstimatePeriod,
} from '@/lib/teamPayoutEstimate';
import { fmtUsd } from '@/lib/teamPayouts';
import { COMPENSATION_SCOPE_LABELS } from '@/lib/compensation';
import type { TeamOnboardingRecord } from '@/lib/teamOnboarding';
import type { TeamStatsFilters } from '@/pages/team/TeamFilterBar';

const SECTIONS_KEY = 'minicookies_team_payout_sections';

type SectionKey = 'estimate' | 'breakdown' | 'platforms' | 'models' | 'roster' | 'summary';

const CARD =
  'rounded-2xl border border-white/10 bg-[#111111] p-4';
const LABEL =
  'text-[10px] font-bold uppercase tracking-[0.12em] text-[#666666]';
const VALUE = 'mt-1.5 text-xl font-bold text-white';
const TH =
  'px-3 py-2.5 text-left text-[10px] font-bold uppercase tracking-[0.1em] text-[#888888]';
const TH_RIGHT = TH + ' text-right';
const TD = 'px-3 py-2.5 text-xs text-[#BBBBBB]';
const TD_RIGHT = TD + ' text-right';
const PILL =
  'rounded-full border border-[#FF1493]/30 bg-[#FF1493]/10 px-2.5 py-1 text-[10px] font-semibold text-[#FF1493]';

/* ---------- My Estimated Payout card ---------- */

function RateLine({ period }: { period: EstimatePeriod }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-white">{periodLineLabel(period)}</p>
        <p className="mt-0.5 text-[11px] text-[#888888]">
          {fmtNum(period.hours)}h
          {period.rule.hourlyRate > 0 ? ' × ' + fmtUsd(period.rule.hourlyRate) + '/hr' : ''}
          {period.commissionPay > 0
            ? ' + ' + period.rule.commissionPercent + '% of ' + fmtUsd(period.gross)
            : period.rule.commissionPercent > 0
              ? ' + 0% of ' + fmtUsd(period.gross)
              : ''}
          {period.flatPay > 0 ? ' + ' + fmtUsd(period.flatPay) + ' flat' : ''}
        </p>
      </div>
      <p className="text-sm font-bold text-[#FF1493]">{fmtUsd(period.total)}</p>
    </div>
  );
}

function EstimatedPayoutCard({ estimate }: { estimate: EstimateResult }) {
  const range = estimate.range;
  return (
    <div className="rounded-2xl border border-[#FF1493]/30 bg-[#FF1493]/[0.06] p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FF1493]/15 text-[#FF1493]">
            <Wallet size={18} />
          </span>
          <div>
            <h2 className="text-base font-semibold tracking-tight text-white">My Estimated Payout</h2>
            <p className="text-[11px] text-[#888888]">
              {range
                ? fmtDdMm(range.fromIso) + ' – ' + fmtDdMm(range.toIso) + ' · ' +
                  COMPENSATION_SCOPE_LABELS[estimate.scope]
                : 'Nothing logged yet'}
            </p>
          </div>
        </div>
        <p className="text-2xl font-bold text-[#FF1493]">{fmtUsd(estimate.total)}</p>
      </div>
      <div className="mt-4 divide-y divide-white/5 border-t border-white/10">
        {estimate.periods.length === 0 ? (
          <p className="py-4 text-xs text-[#666666]">
            No compensation rules or logged activity inside this range yet — your estimate will appear once the Admin
            sets your dated pay rules and your shifts or revenue are recorded.
          </p>
        ) : (
          estimate.periods.map((period) => <RateLine key={period.rule.id + period.fromIso} period={period} />)
        )}
      </div>
      {estimate.periods.length > 1 && (
        <p className="mt-2 text-[11px] text-[#666666]">
          Split into {estimate.periods.length} rate periods — your pay rule changed during this range.
        </p>
      )}
    </div>
  );
}

function fmtDdMm(iso: string): string {
  return iso.split('-').reverse().join('/');
}

/* ---------- Shared mini table frame ---------- */

function MiniTable({
  headers, rightCols, rows, empty,
}: {
  headers: string[];
  rightCols: number[];
  rows: React.ReactNode[][];
  empty: string;
}) {
  if (rows.length === 0) {
    return <p className="py-4 text-center text-xs text-[#666666]">{empty}</p>;
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-white/10">
      <table className="w-full min-w-[560px] text-xs">
        <thead>
          <tr className="border-b border-white/10 bg-[#0A0A0A]">
            {headers.map((header, index) => (
              <th key={header} className={rightCols.includes(index) ? TH_RIGHT : TH}>{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, rowIndex) => (
            <tr key={rowIndex} className="border-b border-white/5 last:border-0">
              {cells.map((cell, cellIndex) => (
                <td key={cellIndex} className={rightCols.includes(cellIndex) ? TD_RIGHT : TD}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Kpi({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className={CARD}>
      <p className={'flex items-center gap-1.5 ' + LABEL}>
        {icon} {label}
      </p>
      <p className={VALUE}>{value}</p>
    </div>
  );
}

const dash = (value: number | null | undefined) => (value && value > 0 ? fmtNum(value) : '—');

/* ---------- Section bodies per commissionScope ---------- */

function WorkedShiftsBody({ estimate }: { estimate: EstimateResult }) {
  const modelRows = [...estimate.byModel.entries()]
    .sort((a, b) => b[1].hours - a[1].hours)
    .map(([model, entry]) => {
      const hourlyPay = Math.round(entry.hourlyPay * 100) / 100;
      const commission = Math.round(entry.commission * 100) / 100;
      return [
        <span className="font-medium text-white">{model}</span>,
        String(entry.shifts),
        fmtNum(entry.hours),
        entry.net > 0 ? fmtUsd(entry.net) : '—',
        hourlyPay > 0 ? fmtUsd(hourlyPay) : '—',
        commission > 0 ? fmtUsd(commission) : '—',
        entry.net > 0 || hourlyPay > 0 || commission > 0 ? fmtUsd(hourlyPay + commission) : '—',
      ];
    });
  const totalCsvHours =
    Math.round([...estimate.byPlatform.values()].reduce((sum, p) => sum + p.csvHours, 0) * 100) / 100;
  const platformRows = [...estimate.byPlatform.entries()]
    .sort((a, b) => b[1].tokens - a[1].tokens)
    .map(([platform, entry]) => [
      <span className="font-medium text-white">{platform}</span>,
      dash(entry.tokens),
      fmtSafeDiv(entry.tokens, entry.shifts),
      entry.net > 0 ? fmtUsd(entry.net) : '—',
      fmtSafeDiv(entry.net, entry.hours),
      entry.csvHours > 0 ? fmtNum(entry.csvHours) : '—',
    ]);
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi icon={<Coffee size={12} />} label="My Shifts Worked" value={dash(estimate.totalShifts)} />
        <Kpi icon={<Clock size={12} />} label="My Hours" value={dash(estimate.totalHours)} />
        <Kpi
          icon={<Clock size={12} />}
          label="Streamed Hours (CSV)"
          value={totalCsvHours > 0 ? fmtNum(totalCsvHours) : '—'}
        />
        <Kpi
          icon={<DollarSign size={12} />}
          label="Net on My Shifts"
          value={estimate.totalStreamNet > 0 ? fmtUsd(estimate.totalStreamNet) : '—'}
        />
      </div>
      <div>
        <p className={LABEL}>Per-Model Breakdown</p>
        <div className="mt-2">
          <MiniTable
            headers={['Model', 'Shifts', 'Hours', 'Net on My Shifts', 'Hourly Pay', 'Commission', 'Total']}
            rightCols={[1, 2, 3, 4, 5, 6]}
            rows={modelRows}
            empty="No shifts worked by you in this range yet."
          />
        </div>
      </div>
      <div>
        <p className={LABEL}>Per-Platform Breakdown</p>
        <div className="mt-2">
          <MiniTable
            headers={['Platform', 'Tokens', 'Avg Tokens/Shift', 'Net', 'EPH', 'Streamed Hours (CSV)']}
            rightCols={[1, 2, 3, 4, 5]}
            rows={platformRows}
            empty="No per-platform stream metrics in this range yet."
          />
        </div>
      </div>
    </div>
  );
}

function OffPlatformBody({ estimate }: { estimate: EstimateResult }) {
  const modelRows = [...estimate.byModel.entries()]
    .filter(([, entry]) => entry.offSales > 0)
    .sort((a, b) => b[1].offRevenue - a[1].offRevenue)
    .map(([model, entry]) => [
      <span className="font-medium text-white">{model}</span>,
      String(entry.offSales),
      entry.offRevenue > 0 ? fmtUsd(entry.offRevenue) : '—',
      fmtSafeDiv(entry.offRevenue, entry.offSales),
    ]);
  const topChannel = [...estimate.byPlatform.entries()].sort((a, b) => b[1].tokens - a[1].tokens)[0]?.[0] ?? '—';
  const topOffModel = [...estimate.byModel.entries()]
    .filter(([, entry]) => entry.offSales > 0)
    .sort((a, b) => b[1].offRevenue - a[1].offRevenue)[0];
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi icon={<Clock size={12} />} label="My Hours" value={dash(estimate.totalHours)} />
        <Kpi icon={<MessageCircle size={12} />} label="Off-Platform Sales Count" value={dash(estimate.totalOffSales)} />
        <Kpi
          icon={<DollarSign size={12} />}
          label="Revenue Generated"
          value={estimate.totalOffRevenue > 0 ? fmtUsd(estimate.totalOffRevenue) : '—'}
        />
        <Kpi icon={<Package size={12} />} label="Avg / Sale" value={fmtSafeDiv(estimate.totalOffRevenue, estimate.totalOffSales)} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Kpi icon={<Smartphone size={12} />} label="Top Channel" value={topChannel} />
        <Kpi
          icon={<Users size={12} />}
          label="Top Model (Off-Platform)"
          value={topOffModel ? topOffModel[0] : '—'}
        />
      </div>
      <div>
        <p className={LABEL}>Per-Model Off-Platform Table</p>
        <div className="mt-2">
          <MiniTable
            headers={['Model', 'Sales', 'Revenue', 'Avg / Sale']}
            rightCols={[1, 2, 3]}
            rows={modelRows}
            empty="No off-platform sales logged for your assigned models in this range."
          />
        </div>
      </div>
      <div className={CARD}>
        <p className={LABEL}>Hourly + Commission Total</p>
        <p className="mt-1.5 text-2xl font-bold text-[#FF1493]">{fmtUsd(estimate.total)}</p>
        <p className="mt-1 text-[11px] text-[#666666]">
          {estimate.periods
            .map((period) => fmtNum(period.hours) + 'h × ' + fmtUsd(period.rule.hourlyRate) + ' + ' +
              period.rule.commissionPercent + '% of ' + fmtUsd(period.gross))
            .join('  ·  ')}
        </p>
      </div>
    </div>
  );
}

function AccountManagerBody({ member, estimate }: { member: TeamOnboardingRecord; estimate: EstimateResult }) {
  const rosterRows = [...estimate.byModel.entries()]
    .sort((a, b) =>
      b[1].streamingRevenue + b[1].subscriptionRevenue + b[1].offRevenue -
      (a[1].streamingRevenue + a[1].subscriptionRevenue + a[1].offRevenue))
    .map(([model, entry]) => [
      <span className="font-medium text-white">{model}</span>,
      entry.streamingRevenue > 0 ? fmtUsd(entry.streamingRevenue) : '—',
      entry.subscriptionRevenue > 0 ? fmtUsd(entry.subscriptionRevenue) : '—',
      entry.offRevenue > 0 ? fmtUsd(entry.offRevenue) : '—',
      fmtUsd(entry.streamingRevenue + entry.subscriptionRevenue + entry.offRevenue),
    ]);
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi icon={<Users size={12} />} label="Assigned Models" value={String(estimate.assignedCount)} />
        <Kpi
          icon={<Radio size={12} />}
          label="Streaming Revenue"
          value={
            estimate.byModel.size > 0
              ? fmtUsd([...estimate.byModel.values()].reduce((sum, entry) => sum + entry.streamingRevenue, 0))
              : '—'
          }
        />
        <Kpi
          icon={<Package size={12} />}
          label="OF / Subs Revenue"
          value={
            estimate.byModel.size > 0
              ? fmtUsd([...estimate.byModel.values()].reduce((sum, entry) => sum + entry.subscriptionRevenue, 0))
              : '—'
          }
        />
        <Kpi
          icon={<Globe size={12} />}
          label="Off-Platform Revenue"
          value={
            estimate.byModel.size > 0
              ? fmtUsd([...estimate.byModel.values()].reduce((sum, entry) => sum + entry.offRevenue, 0))
              : '—'
          }
        />
      </div>
      <div>
        <p className={LABEL}>Assigned Models Roster Overview</p>
        <div className="mt-2">
          <MiniTable
            headers={['Model', 'Streaming', 'OF / Subs', 'Off-Platform', 'Total']}
            rightCols={[1, 2, 3, 4]}
            rows={rosterRows}
            empty="No assigned models or revenue entries in this range."
          />
        </div>
      </div>
      <div className={CARD}>
        <p className={LABEL}>Hourly/Base + % Override Total</p>
        <p className="mt-1.5 text-2xl font-bold text-[#FF1493]">{fmtUsd(estimate.total)}</p>
        <p className="mt-1 text-[11px] text-[#666666]">
          Base/flat + {estimate.periods.map((period) => period.rule.commissionPercent + '%').join(' / ')} override on
          all assigned-model revenue · {member.assignedModels.length} assigned model
          {member.assignedModels.length === 1 ? '' : 's'}
        </p>
      </div>
    </div>
  );
}

function NoneScopeBody({ estimate }: { estimate: EstimateResult }) {
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi icon={<Clock size={12} />} label="Logged Hours" value={dash(estimate.totalHours)} />
        <Kpi icon={<Coffee size={12} />} label="Active Days" value={dash(estimate.totalActiveDays)} />
        <Kpi icon={<Users size={12} />} label="Assigned Models" value={String(estimate.assignedCount)} />
        <Kpi icon={<ListChecks size={12} />} label="Tasks Handled" value={dash(estimate.tasksHandled)} />
      </div>
      <div className={CARD}>
        <p className={LABEL}>Hourly / Flat Fee Summary</p>
        <p className="mt-1.5 text-2xl font-bold text-[#FF1493]">{fmtUsd(estimate.total)}</p>
        <p className="mt-1 text-[11px] text-[#666666]">
          {estimate.periods
            .map((period) =>
              (period.rule.hourlyRate > 0 ? fmtNum(period.hours) + 'h × ' + fmtUsd(period.rule.hourlyRate) + '/hr' : '') +
              (period.rule.hourlyRate > 0 && period.rule.flatMonthlyOrPerTask > 0 ? ' + ' : '') +
              (period.rule.flatMonthlyOrPerTask > 0 ? fmtUsd(period.rule.flatMonthlyOrPerTask) + ' flat' : '')
            )
            .filter(Boolean)
            .join('  ·  ') || 'No hourly or flat fee components set for this range'}
        </p>
      </div>
    </div>
  );
}

/* ---------- Root: estimate card + scope-adaptive sections ---------- */

export default function TeamPayoutSections({
  member,
  filters,
}: {
  member: TeamOnboardingRecord;
  filters: TeamStatsFilters;
}) {
  const [expandAll, setExpandAll] = useState<boolean | null>(null);
  const estimate: EstimateResult = useMemo(
    () => buildEstimate(member, filters),
    [member, filters]
  );
  const scope = latestScope(member);

  const defaults = useMemo<Record<SectionKey, boolean>>(
    () => ({ estimate: true, breakdown: true, platforms: true, models: false, roster: false, summary: false }),
    []
  );
  const [sections, setSections] = useState(() => loadSectionState<SectionKey>(SECTIONS_KEY, defaults));

  const toggle = (key: SectionKey) => {
    setExpandAll(null);
    const next = { ...sections, [key]: !sections[key] };
    setSections(next);
    saveSectionState(SECTIONS_KEY, next);
  };
  const setAll = (open: boolean) => {
    setExpandAll(open);
    const next = Object.fromEntries(
      (Object.keys(sections) as SectionKey[]).map((key) => [key, open])
    ) as Record<SectionKey, boolean>;
    setSections(next);
    saveSectionState(SECTIONS_KEY, next);
  };

  const state = (key: SectionKey) => (expandAll === null ? sections[key] : expandAll);
  const summaryText =
    estimate.periods.length + ' rate period' + (estimate.periods.length === 1 ? '' : 's') +
    ' · ' + fmtUsd(estimate.total);

  return (
    <div className="mt-10 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-white">STATISTICS BREAKDOWN</h2>
          <p className="mt-1 text-xs text-[#888888]">
            Sections shown automatically for your role&apos;s commission scope:{' '}
            <span className="font-semibold text-[#FF1493]">{COMPENSATION_SCOPE_LABELS[scope]}</span>
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setAll(true)}
            className="min-h-[36px] rounded-lg border border-white/10 bg-[#111111] px-3.5 text-[11px] font-semibold text-white transition-colors hover:border-[#FF1493]/50 hover:text-[#FF1493]"
          >
            Expand All
          </button>
          <button
            type="button"
            onClick={() => setAll(false)}
            className="min-h-[36px] rounded-lg border border-white/10 bg-[#111111] px-3.5 text-[11px] font-semibold text-white transition-colors hover:border-white/25"
          >
            Collapse All
          </button>
        </div>
      </div>

      <SectionAccordion
        title="My Estimated Payout"
        subtitle={COMPENSATION_SCOPE_LABELS[scope] + ' · split by dated pay rule'}
        icon={<CalendarRange size={16} />}
        summary={summaryText}
        open={state('estimate')}
        onToggle={() => toggle('estimate')}
      >
        <EstimatedPayoutCard estimate={estimate} />
      </SectionAccordion>

      {scope === 'worked_shifts' && (
        <>
          <SectionAccordion
            title="My Shifts & Hours"
            subtitle="Only the exact shifts you personally worked"
            icon={<Coffee size={16} />}
            summary={dash(estimate.totalShifts) + ' shifts · ' + dash(estimate.totalHours) + 'h'}
            open={state('breakdown')}
            onToggle={() => toggle('breakdown')}
          >
            <WorkedShiftsBody estimate={estimate} />
          </SectionAccordion>
          <SectionAccordion
            title="Per-Model & Per-Platform Breakdown"
            subtitle="Shifts, net, tokens and EPH from your own shifts"
            icon={<Radio size={16} />}
            summary={estimate.byPlatform.size + ' platform' + (estimate.byPlatform.size === 1 ? '' : 's')}
            open={state('platforms')}
            onToggle={() => toggle('platforms')}
          >
            <WorkedShiftsBody estimate={estimate} />
          </SectionAccordion>
        </>
      )}

      {scope === 'off_platform_only' && (
        <SectionAccordion
          title="Off-Platform Performance"
          subtitle="Sales, revenue and averages from your assigned models' off-platform work"
          icon={<MessageCircle size={16} />}
          summary={dash(estimate.totalOffSales) + ' sales · ' + (estimate.totalOffRevenue > 0 ? fmtUsd(estimate.totalOffRevenue) : '—')}
          open={state('breakdown')}
          onToggle={() => toggle('breakdown')}
        >
          <OffPlatformBody estimate={estimate} />
        </SectionAccordion>
      )}

      {scope === 'assigned_models_all' && (
        <SectionAccordion
          title="Assigned Models Roster Overview"
          subtitle="Full-period streaming + OF/Subs + off-platform totals"
          icon={<Users size={16} />}
          summary={estimate.assignedCount + ' models · ' + (estimate.totalAllRevenue > 0 ? fmtUsd(estimate.totalAllRevenue) : '—')}
          open={state('roster')}
          onToggle={() => toggle('roster')}
        >
          <AccountManagerBody member={member} estimate={estimate} />
        </SectionAccordion>
      )}

      {scope === 'none' && (
        <SectionAccordion
          title="Hours, Models & Tasks Summary"
          subtitle="Logged hours, assigned models, tasks handled and flat/hourly pay"
          icon={<HandCoins size={16} />}
          summary={dash(estimate.totalHours) + 'h · ' + dash(estimate.tasksHandled) + ' tasks'}
          open={state('summary')}
          onToggle={() => toggle('summary')}
        >
          <NoneScopeBody estimate={estimate} />
        </SectionAccordion>
      )}
    </div>
  );
}
