/* OF & Subscriptions KPIs — derived-only admin section for Statistics.
   Everything is computed on the fly from subscription revenue entries inside
   the active dd/mm/yyyy range and model filter. No duplicate storage, zero
   Supabase, zero network. PPV / Tips are shown only when actually logged as
   their own entries on a subscription platform; otherwise an em dash. */

import { useMemo } from 'react';
import { Heart } from 'lucide-react';
import type { Creator } from '@/lib/supabase';
import { modelDisplayName, type RevenueEntry } from '@/lib/statistics';
import { safeTrim } from '@/lib/strings';
import SectionAccordion from '@/components/statistics/SectionAccordion';

export interface SubscriptionSectionState {
  kpis: boolean;
}

interface SubscriptionKpisProps {
  entries: RevenueEntry[];
  creators: Creator[];
  range: { start: string; end: string } | null;
  selectedModels: string[];
  open: SubscriptionSectionState;
  onToggle: () => void;
}

function fmtUsd(value: number): string {
  return (
    '$' +
    (Number.isFinite(value) ? value : 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

function fmtNum(value: number | null, suffix = ''): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return (Math.round(value * 10) / 10).toLocaleString('en-US') + suffix;
}

function inRange(dateIso: string, range: { start: string; end: string } | null): boolean {
  const iso = safeTrim(dateIso);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  if (!range) return true;
  return iso >= range.start && iso <= range.end;
}

/* Whole calendar days covered by the active range (1 when no range). */
function rangeDayCount(range: { start: string; end: string } | null): number {
  if (!range) return 1;
  const [ys, ms, ds] = range.start.split('-').map(Number);
  const [ye, me, de] = range.end.split('-').map(Number);
  const start = new Date(ys || 1970, (ms || 1) - 1, ds || 1).getTime();
  const end = new Date(ye || 1970, (me || 1) - 1, de || 1).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 1;
  return Math.round((end - start) / 86400000) + 1;
}

/* Entry types inside the subscription category. "Subscription" rows are the
   recurring page memberships; any other subscription-category entry (PPV,
   tips, etc.) is surfaced in its own KPI only when present. */
const SUBSCRIPTION_KINDS = ['subscription', 'ppv', 'tip', 'tips'] as const;

function entryKind(entry: RevenueEntry): string {
  const platform = safeTrim(entry.platform).toLowerCase();
  for (const kind of SUBSCRIPTION_KINDS) {
    if (platform.includes(kind)) return kind === 'tips' ? 'tip' : kind;
  }
  return 'subscription';
}

export default function SubscriptionKpis({ entries, creators, range, selectedModels, open, onToggle }: SubscriptionKpisProps) {
  const scoped = useMemo(() => {
    const selectedCreators = creators.filter((c) => selectedModels.includes(c.id));
    const matchNames = new Set(
      selectedCreators.flatMap((c) =>
        [
          safeTrim(c.display_name).toLowerCase(),
          safeTrim(c.handle).toLowerCase().replace(/^@+/, ''),
        ].filter(Boolean)
      )
    );
    return entries.filter((entry) => {
      if (entry.source !== 'subscription') return false;
      if (!inRange(entry.entry_date, range)) return false;
      if (selectedModels.length === 0) return true;
      const id = safeTrim(entry.creator_id);
      if (id) return selectedModels.includes(id);
      const name = safeTrim(modelDisplayName(entry, creators)).toLowerCase().replace(/^@+/, '');
      return name === 'unassigned' ? false : matchNames.has(name);
    });
  }, [entries, range, selectedModels, creators]);

  const stats = useMemo(() => {
    let gross = 0;
    let net = 0;
    let subGross = 0;
    let ppvTipsGross = 0;
    let newSubs = 0;
    let ppvTipsCount = 0;
    const days = new Set<string>();
    const modelKeys = new Set<string>();
    for (const entry of scoped) {
      const g = Number(entry.gross_usd) || 0;
      const pct = Number(entry.agency_pct) || 0;
      gross += g;
      net += g * (1 - pct / 100);
      days.add(safeTrim(entry.entry_date));
      const key = safeTrim(entry.creator_id) || 'unassigned:' + safeTrim(entry.model_name);
      modelKeys.add(key);
      const kind = entryKind(entry);
      if (kind === 'subscription') {
        subGross += g;
        newSubs += 1;
      } else {
        ppvTipsGross += g;
        ppvTipsCount += 1;
      }
    }
    return {
      gross,
      net,
      subGross,
      newSubs,
      ppvTipsGross,
      ppvTipsCount,
      activeModels: modelKeys.size,
      avgDay: gross / rangeDayCount(range),
      avgModel: modelKeys.size > 0 ? gross / modelKeys.size : null,
      avgNetDay: net / rangeDayCount(range),
    };
  }, [scoped, range]);

  const hasPpvTips = stats.ppvTipsCount > 0;

  const kpiCards = [
    { label: 'GROSS REVENUE', value: fmtUsd(stats.gross), note: 'All subscription-category entries in range' },
    { label: 'NET REVENUE', value: fmtUsd(stats.net), note: 'Gross after each entry\u2019s agency split' },
    {
      label: 'ACTIVE / NEW SUBS',
      value: stats.newSubs > 0 ? stats.activeModels + ' / ' + stats.newSubs : stats.activeModels + ' / 0',
      note: 'Models with activity · logged subscriptions',
    },
    {
      label: 'PPV / TIPS',
      value: hasPpvTips ? fmtUsd(stats.ppvTipsGross) : '\u2014',
      note: hasPpvTips ? stats.ppvTipsCount + ' logged PPV / tip entries' : 'No PPV or tips logged in range',
    },
    { label: 'AVG / DAY', value: fmtUsd(stats.avgDay), note: 'Gross \u00f7 days in the selected range' },
    { label: 'AVG / ACTIVE MODEL', value: stats.avgModel === null ? '\u2014' : fmtUsd(stats.avgModel), note: 'Gross \u00f7 models with subscription activity' },
  ];

  return (
    <div className="mt-6 space-y-4">
      <SectionAccordion
        title="OF & Subscriptions (KPIs & Averages)"
        subtitle="Computed live from logged subscription entries in the selected range."
        icon={<Heart size={17} />}
        iconClass="bg-rose-400/15 text-rose-300"
        summary={stats.gross > 0 ? fmtUsd(stats.gross) : '\u2014'}
        open={open.kpis}
        onToggle={onToggle}
      >
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {kpiCards.map((kpi) => (
            <div key={kpi.label} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
              <p className="text-[11px] tracking-wide text-[#888888]">{kpi.label}</p>
              <p className="mt-3 text-2xl font-semibold text-white">{kpi.value}</p>
              <p className="mt-2 text-xs text-[#666666]">{kpi.note}</p>
            </div>
          ))}
        </div>
      </SectionAccordion>
    </div>
  );
}
