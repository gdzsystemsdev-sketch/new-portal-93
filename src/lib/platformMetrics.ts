/* Shared per-platform earnings data layer (Admin Statistics).
   Every completed streaming stream keeps its own platformMetrics[] array —
   one entry per platform carrying tokens, gross, net and hours — so numbers
   from different platforms are never merged into a single generic field.
   Records written before this layer have no stored metrics: zeroed defaults
   are derived at read time from the shift's own platforms and duration and
   are persisted on the first edit. 100% local-only: shared snapshot store
   (minicookies_snapshot in localStorage, baseline projectSnapshot.json).
   Zero Supabase, zero network. */

import { readTable, writeTable } from '@/lib/snapshotStore';
import { safeArr, safeObj, safeTrim } from '@/lib/strings';
import { durationMinutes, type Shift } from '@/lib/schedule';

export interface StreamPlatformMetric {
  platform: string;
  tokens: number;
  gross: number;
  net: number;
  hours: number;
}

export interface PlatformTotals {
  platform: string;
  streams: number;
  tokens: number;
  gross: number;
  net: number;
  hours: number;
}

export function normalizeStreamPlatformMetric(raw: unknown): StreamPlatformMetric | null {
  const source = safeObj(raw);
  const platform = safeTrim(source.platform);
  if (!platform) return null;
  return {
    platform,
    tokens: Number(source.tokens) || 0,
    gross: Number(source.gross) || 0,
    net: Number(source.net) || 0,
    hours: Number(source.hours) || 0,
  };
}

export function normalizeStreamPlatformMetrics(raw: unknown): StreamPlatformMetric[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => normalizeStreamPlatformMetric(item))
    .filter((item): item is StreamPlatformMetric => item !== null);
}

/* A shift's platforms: the stored label may be a joined list ("A · B") from
   model bookings. Falls back to a single placeholder so a stream always has
   at least one editable row. */
function shiftPlatforms(shift: Shift): string[] {
  const names = safeTrim(shift.platform)
    .split('·')
    .map((part) => part.trim())
    .filter(Boolean);
  return names.length > 0 ? names : ['Unspecified'];
}

/* Metrics for one shift: stored per-platform entries when present, otherwise
   derived defaults (one zeroed row per platform, hours from the shift's own
   duration). Never merges platforms together. */
export function metricsForShift(shift: Shift): StreamPlatformMetric[] {
  const stored = normalizeStreamPlatformMetrics(
    (shift as unknown as Record<string, unknown>).platformMetrics
  );
  if (stored.length > 0) return stored;
  const defaultHours = Math.round((durationMinutes(shift) / 60) * 10) / 10;
  return shiftPlatforms(shift).map((platform) => ({
    platform,
    tokens: 0,
    gross: 0,
    net: 0,
    hours: defaultHours,
  }));
}

export function emptyStreamPlatformMetric(platform: string, hours = 0): StreamPlatformMetric {
  return { platform: safeTrim(platform), tokens: 0, gross: 0, net: 0, hours };
}

/* Persists the full per-platform metrics array onto one completed stream row
   in the shared schedule_shifts table. */
export function saveStreamPlatformMetrics(shiftId: string, metrics: StreamPlatformMetric[]): boolean {
  const id = safeTrim(shiftId);
  if (!id) return false;
  const rows = readTable<Record<string, unknown>>('schedule_shifts');
  let found = false;
  const next = rows.map((row) => {
    if (safeTrim(row.id) !== id) return row;
    found = true;
    return { ...row, platformMetrics: metrics, updated_at: new Date().toISOString() };
  });
  if (!found) return false;
  writeTable('schedule_shifts', next);
  return true;
}

/* Derived-only aggregation over per-platform entries (already scoped by the
   caller). Totals are computed per platform and never written back merged. */
export function aggregatePlatformMetrics(
  entries: { platform: string; tokens: number; gross: number; net: number; hours: number }[]
): PlatformTotals[] {
  const map = new Map<string, PlatformTotals>();
  for (const entry of entries) {
    const platform = safeTrim(entry.platform) || 'Unspecified';
    const current =
      map.get(platform) ?? { platform, streams: 0, tokens: 0, gross: 0, net: 0, hours: 0 };
    current.streams += 1;
    current.tokens += Number(entry.tokens) || 0;
    current.gross += Number(entry.gross) || 0;
    current.net += Number(entry.net) || 0;
    current.hours += Number(entry.hours) || 0;
    map.set(platform, current);
  }
  return [...map.values()].sort((a, b) => b.gross - a.gross || a.platform.localeCompare(b.platform));
}
