/* Per-Platform Stream Earnings editor — completed streaming shifts only.
   Each shift keeps its own platformMetrics[] array with one editable row per
   platform (tokens, gross, net, hours). Numbers are never merged across
   platforms. Legacy shifts recorded before this existed show zeroed default
   rows derived from their own platforms/duration and are persisted on first
   save. 100% local via the shared snapshot store. Zero Supabase, zero network. */

import { useEffect, useMemo, useState } from 'react';
import { Coins, Plus, Save, Trash2 } from 'lucide-react';
import type { Creator } from '@/lib/supabase';
import { loadShifts, type Shift } from '@/lib/schedule';
import { isoToDdMmYyyy } from '@/lib/payouts';
import { platformsForCategory, type PlatformConfig } from '@/lib/statistics';
import { subscribe } from '@/lib/snapshotStore';
import { safeTrim } from '@/lib/strings';
import {
  metricsForShift,
  saveStreamPlatformMetrics,
  type StreamPlatformMetric,
} from '@/lib/platformMetrics';
import SectionAccordion from '@/components/statistics/SectionAccordion';

interface PlatformMetricsEditorProps {
  creators: Creator[];
  range: { start: string; end: string } | null;
  selectedModels: string[];
  selectedPlatforms: string[];
  platformConfig: PlatformConfig;
  open: boolean;
  onToggle: () => void;
}

function inRange(dateIso: string, range: { start: string; end: string } | null): boolean {
  const iso = safeTrim(dateIso);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  if (!range) return true;
  return iso >= range.start && iso <= range.end;
}

function shiftPlatformNames(platformLabel: string): string[] {
  return safeTrim(platformLabel)
    .split('·')
    .map((part) => part.trim())
    .filter(Boolean);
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

export default function PlatformMetricsEditor({
  creators,
  range,
  selectedModels,
  selectedPlatforms,
  platformConfig,
  open,
  onToggle,
}: PlatformMetricsEditorProps) {
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [edits, setEdits] = useState<Record<string, StreamPlatformMetric[]>>({});
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    const reload = async () => setShifts(await loadShifts());
    reload();
    return subscribe(reload);
  }, []);

  const modelScoped = (creatorId: string) =>
    selectedModels.length === 0 || selectedModels.includes(creatorId);

  /* A multi-platform shift is kept when ANY of its platforms is selected. */
  const platformAllowed = (shift: Shift) =>
    selectedPlatforms.length === 0 ||
    shiftPlatformNames(shift.platform).some((name) => selectedPlatforms.includes(name));

  const scopedShifts = useMemo(() => {
    return shifts.filter(
      (shift) =>
        shift.category === 'streaming' &&
        safeTrim(shift.status) === 'Completed' &&
        inRange(shift.shift_date, range) &&
        modelScoped(shift.creator_id) &&
        platformAllowed(shift)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shifts, range, selectedModels, selectedPlatforms]);

  /* Seed editable rows for every scoped shift the first time it appears. */
  useEffect(() => {
    setEdits((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const shift of scopedShifts) {
        if (!next[shift.id]) {
          next[shift.id] = metricsForShift(shift);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [scopedShifts]);

  const creatorName = (id: string) =>
    safeTrim(creators.find((c) => c.id === id)?.display_name) ||
    safeTrim(creators.find((c) => c.id === id)?.handle) ||
    'Unknown model';

  const updateRow = (shiftId: string, index: number, patch: Partial<StreamPlatformMetric>) => {
    setEdits((prev) => ({
      ...prev,
      [shiftId]: (prev[shiftId] ?? []).map((row, i) => (i === index ? { ...row, ...patch } : row)),
    }));
  };

  const addRow = (shiftId: string, platform: string) => {
    setEdits((prev) => ({
      ...prev,
      [shiftId]: [...(prev[shiftId] ?? []), { platform, tokens: 0, gross: 0, net: 0, hours: 0 }],
    }));
  };

  const removeRow = (shiftId: string, index: number) => {
    setEdits((prev) => ({
      ...prev,
      [shiftId]: (prev[shiftId] ?? []).filter((_, i) => i !== index),
    }));
  };

  const saveShift = (shiftId: string) => {
    const rows = (edits[shiftId] ?? []).filter((row) => safeTrim(row.platform) !== '');
    if (saveStreamPlatformMetrics(shiftId, rows)) {
      setSavedIds((prev) => new Set(prev).add(shiftId));
    }
  };

  const shiftTotal = (rows: StreamPlatformMetric[]) =>
    rows.reduce((sum, row) => sum + (Number(row.gross) || 0), 0);

  const totalGross = scopedShifts.reduce(
    (sum, shift) => sum + shiftTotal(edits[shift.id] ?? metricsForShift(shift)),
    0
  );

  const catalogPlatforms = platformsForCategory('streaming', platformConfig);

  return (
    <SectionAccordion
      title="Per-Platform Stream Earnings"
      subtitle="Enter tokens and earnings separately for every platform on each completed stream. Saved per shift — never merged."
      icon={<Coins size={17} />}
      summary={scopedShifts.length === 0 ? '0 streams' : scopedShifts.length + ' · ' + fmtUsd(totalGross)}
      open={open}
      onToggle={onToggle}
    >
      {scopedShifts.length === 0 ? (
        <div className="flex min-h-[140px] items-center justify-center">
          <p className="text-sm text-[#666666]">
            No completed streams in the selected filters yet — complete a booking on the Schedule to enter its earnings here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {scopedShifts.map((shift) => {
            const rows = edits[shift.id] ?? metricsForShift(shift);
            const usedPlatforms = new Set(rows.map((row) => safeTrim(row.platform)));
            const available = catalogPlatforms.filter((platform) => !usedPlatforms.has(platform));
            return (
              <div key={shift.id} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-white">
                      {creatorName(shift.creator_id)}
                      <span className="ml-2 text-xs font-normal text-[#888888]">
                        {isoToDdMmYyyy(shift.shift_date)}
                      </span>
                    </p>
                    <p className="mt-0.5 text-xs text-[#666666]">
                      {rows.length} platform{rows.length === 1 ? '' : 's'} · total {fmtUsd(shiftTotal(rows))}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {available.length > 0 && (
                      <select
                        value=""
                        onChange={(e) => {
                          if (e.target.value) addRow(shift.id, e.target.value);
                        }}
                        className="min-h-[40px] rounded-lg border border-white/10 bg-[#111111] px-3 text-xs text-[#888888] transition-colors hover:text-white"
                        aria-label="Add platform row"
                      >
                        <option value="">+ Add platform…</option>
                        {available.map((platform) => (
                          <option key={platform} value={platform}>
                            {platform}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      onClick={() => saveShift(shift.id)}
                      className={
                        'flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ' +
                        (savedIds.has(shift.id)
                          ? 'border border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                          : 'bg-[#FF1493] text-white hover:opacity-90')
                      }
                    >
                      <Save size={13} />
                      {savedIds.has(shift.id) ? 'Saved' : 'Save'}
                    </button>
                  </div>
                </div>
                <div className="mt-4 space-y-2">
                  {rows.map((row, index) => (
                    <div
                      key={row.platform + '-' + index}
                      className="grid grid-cols-2 items-end gap-3 rounded-xl border border-white/5 bg-[#111111] p-3 sm:grid-cols-5"
                    >
                      <div className="col-span-2 sm:col-span-1">
                        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#888888]">Platform</p>
                        <span className="mt-1.5 inline-block rounded-full border border-[#FF1493]/40 bg-[#FF1493]/10 px-2.5 py-1 text-[11px] font-semibold text-[#FF1493]">
                          {safeTrim(row.platform) || 'Unspecified'}
                        </span>
                      </div>
                      {(
                        [
                          { field: 'tokens' as const, label: 'Tokens' },
                          { field: 'gross' as const, label: 'Gross (USD)' },
                          { field: 'net' as const, label: 'Net (USD)' },
                          { field: 'hours' as const, label: 'Hours' },
                        ]
                      ).map((input) => (
                        <div key={input.field}>
                          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#888888]">{input.label}</p>
                          <input
                            type="number"
                            min="0"
                            step={input.field === 'tokens' ? '1' : '0.01'}
                            value={Number(row[input.field]) || 0}
                            onChange={(e) => {
                              const parsed = Number(e.target.value);
                              updateRow(shift.id, index, { [input.field]: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0 });
                            }}
                            className="mt-1.5 min-h-[40px] w-full rounded-lg border border-white/10 bg-black/40 px-3 text-sm font-semibold text-white outline-none transition-colors focus:border-[#FF1493]/60"
                          />
                        </div>
                      ))}
                      <div className="flex justify-end sm:col-span-5">
                        <button
                          onClick={() => removeRow(shift.id, index)}
                          className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-[#666666] transition-colors hover:bg-white/5 hover:text-red-400"
                        >
                          <Trash2 size={11} />
                          Remove {safeTrim(row.platform) || 'row'}
                        </button>
                      </div>
                    </div>
                  ))}
                  {rows.length === 0 && (
                    <p className="rounded-xl border border-white/5 bg-[#111111] p-4 text-xs text-[#666666]">
                      No platform rows — add one above to enter this stream's earnings.
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </SectionAccordion>
  );
}
