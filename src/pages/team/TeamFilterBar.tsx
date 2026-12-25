/* Pinned read-only filter bar for the Team Statistics & Earnings page.
   Always visible at the top of /team/payouts: From-To calendar (dd/mm/yyyy)
   with quick presets, a multi-select model filter and multi-select platform
   pills scoped to the member's active commissionScope. Strictly read-only —
   no member-editable rates/shifts/earnings here. */

import { useEffect, useMemo, useState } from 'react';
import { Layers, Users } from 'lucide-react';
import DateRangeFilter, { type PayoutDateRange } from '@/components/payouts/DateRangeFilter';
import { activeCompensationRuleForMember, todayDdMmYyyy } from '@/lib/compensation';
import { platformRosterForModel } from '@/lib/platformStore';
import { loadTeamShifts } from '@/lib/teamShifts';
import { loadCreators } from '@/lib/creatorStore';
import type { Creator } from '@/lib/supabase';
import type { TeamOnboardingRecord } from '@/lib/teamOnboarding';

export interface TeamStatsFilters {
  /** ISO yyyy-mm-dd bounds, inclusive. Null = All Time. */
  range: PayoutDateRange | null;
  /** Creator ids (assigned) or model names (worked only). Empty = all. */
  modelIds: string[];
  /** Platform names. Empty = all shown platforms. */
  platforms: string[];
}

export const EMPTY_TEAM_STATS_FILTERS: TeamStatsFilters = {
  range: null,
  modelIds: [],
  platforms: [],
};

export function isoInRange(dateIso: string, range: PayoutDateRange | null): boolean {
  if (!range || (!range.start && !range.end)) return true;
  if (!dateIso) return false;
  if (range.start && dateIso < range.start) return false;
  if (range.end && dateIso > range.end) return false;
  return true;
}

const PRESET_BUTTON =
  'rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ';

function MultiSelectPills({
  icon: Icon,
  label,
  options,
  selected,
  onToggle,
  onAll,
}: {
  icon: typeof Users;
  label: string;
  options: { key: string; label: string }[];
  selected: string[];
  onToggle: (key: string) => void;
  onAll: () => void;
}) {
  if (options.length === 0) return null;
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#666666]">
        <Icon size={11} /> {label}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onAll}
          className={
            PRESET_BUTTON +
            (selected.length === 0
              ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
              : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
          }
        >
          All
        </button>
        {options.map((option) => {
          const isActive = selected.includes(option.key);
          return (
            <button
              key={option.key}
              type="button"
              onClick={() => onToggle(option.key)}
              className={
                PRESET_BUTTON +
                (isActive
                  ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                  : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
              }
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function TeamFilterBar({
  member,
  filters,
  onChange,
}: {
  member: TeamOnboardingRecord;
  filters: TeamStatsFilters;
  onChange: (next: TeamStatsFilters) => void;
}) {
  const [creators, setCreators] = useState<Creator[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { creators: rows } = await loadCreators();
      if (!cancelled) setCreators(rows);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const shifts = useMemo(() => loadTeamShifts(member), [member]);

  const activeScope = useMemo(() => {
    return activeCompensationRuleForMember(member.id, todayDdMmYyyy())?.commissionScope ?? null;
  }, [member.id]);

  const rangeShifts = useMemo(
    () => shifts.filter((shift) => isoInRange(shift.date, filters.range)),
    [shifts, filters.range]
  );

  /* Models: assigned ones plus any model this member worked within From-To. */
  const modelOptions = useMemo(() => {
    const options = new Map<string, string>();
    for (const id of member.assignedModels) {
      options.set(id, creators.find((c) => c.id === id)?.display_name ?? id);
    }
    for (const shift of rangeShifts) {
      const assigned = member.assignedModels.some(
        (id) => (creators.find((c) => c.id === id)?.display_name ?? '') === shift.modelName
      );
      if (!assigned && shift.modelName) options.set(shift.modelName, shift.modelName);
    }
    return [...options.entries()].map(([key, label]) => ({ key, label }));
  }, [member.assignedModels, creators, rangeShifts]);

  /* Platform pills only when relevant to the active commissionScope. */
  const platformOptions = useMemo(() => {
    if (!activeScope) return [];
    const names = new Set<string>();
    if (activeScope === 'worked_shifts') {
      for (const shift of rangeShifts) {
        for (const platform of shift.platforms) names.add(platform);
      }
    } else {
      const modelIds =
        filters.modelIds.length > 0
          ? creators.filter((c) => filters.modelIds.includes(c.id)).map((c) => c.id)
          : member.assignedModels;
      for (const modelId of modelIds) {
        if (activeScope === 'off_platform_only') {
          for (const platform of platformRosterForModel(modelId, 'off_platform')) names.add(platform);
        } else if (activeScope === 'assigned_models_all') {
          for (const category of ['streaming', 'off_platform', 'subscription'] as const) {
            for (const platform of platformRosterForModel(modelId, category)) names.add(platform);
          }
        }
      }
    }
    return [...names].sort().map((name) => ({ key: name, label: name }));
  }, [activeScope, rangeShifts, member.assignedModels, filters.modelIds, creators]);

  const toggleModel = (key: string) => {
    const next = filters.modelIds.includes(key)
      ? filters.modelIds.filter((entry) => entry !== key)
      : [...filters.modelIds, key];
    onChange({ ...filters, modelIds: next });
  };

  const togglePlatform = (key: string) => {
    const next = filters.platforms.includes(key)
      ? filters.platforms.filter((entry) => entry !== key)
      : [...filters.platforms, key];
    onChange({ ...filters, platforms: next });
  };

  return (
    <div className="sticky top-0 z-20 -mx-2 rounded-2xl border border-white/10 bg-[#0A0A0A]/95 px-4 py-4 backdrop-blur">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#666666]">
          <Layers size={11} /> Filters
        </span>
        <DateRangeFilter
          range={filters.range}
          onRangeChange={(range) => onChange({ ...filters, range })}
        />
        <span className="text-[11px] text-[#666666]">
          {filters.range ? 'Custom range' : 'All Time'} · read-only statistics
        </span>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <MultiSelectPills
          icon={Users}
          label="Models"
          options={modelOptions}
          selected={filters.modelIds}
          onToggle={toggleModel}
          onAll={() => onChange({ ...filters, modelIds: [] })}
        />
        {platformOptions.length > 0 && (
          <MultiSelectPills
            icon={Layers}
            label="Platforms"
            options={platformOptions}
            selected={filters.platforms}
            onToggle={togglePlatform}
            onAll={() => onChange({ ...filters, platforms: [] })}
          />
        )}
      </div>
    </div>
  );
}
