import { useEffect, useMemo, useState } from 'react';
import { Award as AwardIcon, BadgeCheck, Coins, Loader as Loader2, Package, PencilLine, Plus, Sparkles, Trophy } from 'lucide-react';
import { supabase, type Creator } from '@/lib/supabase';
import {
  fmtDate,
  fmtMetricValue,
  loadCompetitionProgress,
  METRIC_PILL_CLASS,
  upsertProgress,
  type CompetitionProgress,
} from '@/lib/competitions';
import {
  EXTENDED_COMPETITION_STATUSES,
  deleteExtendedCompetition,
  issueCompetitionAwards,

  loadCompetitionAwards,
  loadCompetitionAwardsSummary,
  loadExtendedCompetitions,
  markCompetitionAwardFulfilled,
  markCompetitionAwardPaid,
  saveExtendedCompetition,
  type CompetitionAward,
  type ExtendedCompetition,
  type ExtendedCompetitionInput,
} from '@/lib/competitionsAwards';
import CompetitionModal from '@/components/competitions/CompetitionModal';
import AwardWinnersModal from '@/components/competitions/AwardWinnersModal';

type Filter = 'all' | (typeof EXTENDED_COMPETITION_STATUSES)[number];

const STATUS_PILL_CLASS: Record<string, string> = {
  active: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  upcoming: 'border-amber-400/30 bg-amber-400/10 text-amber-300',
  completed: 'border-white/15 bg-white/5 text-[#888888]',
};

const AWARD_STATUS_PILL_CLASS: Record<string, string> = {
  pending: 'border-amber-400/30 bg-amber-400/10 text-amber-300',
  paid: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  fulfilled: 'border-[#FF1493]/30 bg-[#FF1493]/10 text-[#FF1493]',
};

const CADENCE_PILL_CLASS: Record<string, string> = {
  daily: 'border-sky-400/30 bg-sky-400/10 text-sky-300',
  weekly: 'border-violet-400/30 bg-violet-400/10 text-violet-300',
  monthly: 'border-amber-400/30 bg-amber-400/10 text-amber-300',
  custom: 'border-white/15 bg-white/5 text-[#888888]',
};

const RULE_LABELS: Record<string, string> = {
  highest_rank: 'Highest Rank Wins',
  milestone_target: 'Milestone Target',
};

const AUDIENCE_LABELS: Record<string, string> = {
  models: 'Models',
  team: 'Team',
  both: 'Models + Team',
};

const METRIC_DISPLAY: Record<string, string> = {
  tokens: 'Tokens',
  revenue_usd: 'Revenue (USD)',
  stream_hours: 'Stream Hours',
  consistent_shifts: 'Consistent Shifts',
};

/* fmtMetricValue in competitions.ts speaks the legacy metric labels. */
const LEGACY_METRIC_LABEL: Record<string, string> = {
  tokens: 'Total Tokens',
  revenue_usd: 'Gross Revenue (USD)',
  stream_hours: 'Streaming Hours',
  consistent_shifts: 'Consistent Shifts',
};

function fmtUsd(value: number): string {
  return '$' + Math.round(value).toLocaleString('en-US');
}

function legacyMetric(metricType: string): string {
  return LEGACY_METRIC_LABEL[metricType] ?? 'Total Tokens';
}

export default function Competitions() {
  const [creators, setCreators] = useState<Creator[]>([]);
  const [competitions, setCompetitions] = useState<ExtendedCompetition[]>([]);
  const [progressRows, setProgressRows] = useState<CompetitionProgress[]>([]);
  const [awards, setAwards] = useState<CompetitionAward[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [filter, setFilter] = useState<Filter>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<ExtendedCompetition | null>(null);
  const [issuingKey, setIssuingKey] = useState<string | null>(null);
  const [awardActionKey, setAwardActionKey] = useState<string | null>(null);
  const [awardTarget, setAwardTarget] = useState<ExtendedCompetition | null>(null);

  // Per-creator inline progress editing: "competitionId:creatorId"
  const [draftKey, setDraftKey] = useState<string | null>(null);
  const [draftValue, setDraftValue] = useState('');
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const refreshAwards = () => setAwards(loadCompetitionAwards());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [creatorsRes, progressRes] = await Promise.all([
        supabase.from('creators').select('*').order('created_at', { ascending: true }),
        loadCompetitionProgress(),
      ]);
      if (cancelled) return;
      setCreators(creatorsRes.data ?? []);
      setCompetitions(loadExtendedCompetitions());
      setProgressRows(progressRes);
      setAwards(loadCompetitionAwards());
      setLoadError(false);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const creatorName = (id: string) => creators.find((c) => c.id === id)?.display_name ?? 'Unknown';

  const progressFor = (competitionId: string, creatorId: string) =>
    progressRows.find((p) => p.competition_id === competitionId && p.creator_id === creatorId);

  const awardsFor = (competitionId: string) => awards.filter((a) => a.competitionId === competitionId);

  const filtered = useMemo(
    () => (filter === 'all' ? competitions : competitions.filter((c) => c.status === filter)),
    [competitions, filter]
  );

  const activeCount = competitions.filter((c) => c.status === 'active').length;
  const upcomingCount = competitions.filter((c) => c.status === 'upcoming').length;
  const completedCount = competitions.filter((c) => c.status === 'completed').length;

  const participatingModels = useMemo(
    () =>
      new Set(
        competitions
          .filter((c) => c.status === 'active')
          .flatMap((c) => c.eligibleIds)
      ).size,
    [competitions]
  );

  const rewardsUnlocked = useMemo(
    () =>
      progressRows.filter((p) => {
        const comp = competitions.find((c) => c.id === p.competition_id);
        return comp && comp.targetValue !== null ? p.progress_value >= comp.targetValue : false;
      }).length,
    [progressRows, competitions]
  );

  const awardSummary = useMemo(() => loadCompetitionAwardsSummary(), [awards]);

  const openCreate = () => {
    setEditTarget(null);
    setModalOpen(true);
  };

  const openEdit = (comp: ExtendedCompetition) => {
    setEditTarget(comp);
    setModalOpen(true);
  };

  const handleSave = async (input: ExtendedCompetitionInput, existingId: string) => {
    const saved = saveExtendedCompetition(input, existingId);
    if (!saved) return false;
    setCompetitions(loadExtendedCompetitions());
    return true;
  };

  const handleDelete = async (id: string) => {
    deleteExtendedCompetition(id);
    setCompetitions(loadExtendedCompetitions());
  };

  const startEdit = (competitionId: string, creatorId: string, current: number) => {
    setDraftKey(competitionId + ':' + creatorId);
    setDraftValue(String(current));
  };

  const saveProgress = async (competitionId: string, creatorId: string) => {
    const key = competitionId + ':' + creatorId;
    const value = Number(draftValue);
    if (Number.isNaN(value) || value < 0) {
      setDraftKey(null);
      return;
    }
    setSavingKey(key);
    const existingRow = progressFor(competitionId, creatorId);
    const claimed = existingRow?.reward_claimed ?? false;
    const saved = await upsertProgress(competitionId, creatorId, value, claimed);
    if (saved) {
      setProgressRows((prev) => {
        const rest = prev.filter((p) => !(p.competition_id === competitionId && p.creator_id === creatorId));
        return [...rest, saved];
      });
    }
    setSavingKey(null);
    setDraftKey(null);
  };

  const toggleClaimed = async (competitionId: string, creatorId: string) => {
    const key = competitionId + ':' + creatorId;
    const existingRow = progressFor(competitionId, creatorId);
    if (!existingRow) return;
    setSavingKey(key);
    const saved = await upsertProgress(
      competitionId,
      creatorId,
      existingRow.progress_value,
      !existingRow.reward_claimed
    );
    if (saved) {
      setProgressRows((prev) =>
        prev.map((p) => (p.competition_id === competitionId && p.creator_id === creatorId ? saved : p))
      );
    }
    setSavingKey(null);
  };

  const handleIssueAwards = async (competitionId: string) => {
    setIssuingKey(competitionId);
    issueCompetitionAwards(competitionId);
    refreshAwards();
    setIssuingKey(null);
  };

  const progressValueFor = (competitionId: string, recipientId: string) =>
    progressRows.find(
      (p) => p.competition_id === competitionId && p.creator_id === recipientId
    )?.progress_value ?? 0;

  const handleAwardAction = async (award: CompetitionAward, action: 'paid' | 'fulfilled') => {
    setAwardActionKey(award.id);
    if (action === 'paid') {
      markCompetitionAwardPaid(award.id);
    } else {
      markCompetitionAwardFulfilled(award.id);
    }
    refreshAwards();
    setAwardActionKey(null);
  };

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <Loader2 size={20} className="animate-spin text-[#888888]" />
      </div>
    );
  }

  const kpis = [
    { label: 'ACTIVE CHALLENGES', value: String(activeCount), subtitle: 'Currently running' },
    { label: 'PARTICIPATING MODELS', value: String(participatingModels), subtitle: 'Competing on roster' },
    { label: 'REWARDS UNLOCKED', value: String(rewardsUnlocked), subtitle: 'Milestones reached' },
  ];

  const awardKpis = [
    { label: 'AWARDS PENDING', value: String(awardSummary.pendingCount), subtitle: fmtUsd(awardSummary.pendingCashUsd) + ' cash awaiting payout' },
    { label: 'AWARDS SETTLED', value: String(awardSummary.settledCount), subtitle: fmtUsd(awardSummary.paidCashUsd) + ' cash paid out' },
    { label: 'TOTAL AGENCY COST', value: fmtUsd(awardSummary.totalAgencyCostUsd), subtitle: 'All issued awards combined' },
  ];

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-white">Incentive Competitions</h1>
          <p className="mt-2 text-sm text-[#888888]">
            Performance challenges, milestones, and luxury creator rewards.
          </p>
        </div>
        <button
          onClick={openCreate}
          className="flex items-center gap-2 rounded-lg bg-[#FF1493] px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
        >
          <Plus size={15} />
          Create Competition
        </button>
      </div>

      {loadError && (
        <div className="mb-6 rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-300">
          Could not load competition data. Please refresh the page.
        </div>
      )}

      <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="mr-1 text-xs font-medium uppercase tracking-wide text-[#888888]">Status</h3>
          {(['all', ...EXTENDED_COMPETITION_STATUSES] as const).map((s) => {
            const count =
              s === 'all'
                ? competitions.length
                : s === 'active'
                  ? activeCount
                  : s === 'upcoming'
                    ? upcomingCount
                    : completedCount;
            return (
              <button
                key={s}
                onClick={() => setFilter(s)}
                className={
                  'rounded-full border px-4 py-1.5 text-xs capitalize transition-colors ' +
                  (filter === s
                    ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                    : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
                }
              >
                {s === 'all' ? 'All Competitions' : s} ({count})
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
            <p className="text-[11px] tracking-wide text-[#888888]">{kpi.label}</p>
            <p className="mt-3 text-3xl font-semibold text-white">{kpi.value}</p>
            <p className="mt-2 text-xs text-[#666666]">{kpi.subtitle}</p>
          </div>
        ))}
      </div>

      <div className="mt-10 rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <div className="border-b border-white/10 px-6 py-4">
          <h2 className="text-lg font-semibold tracking-tight text-white">
            ACTIVE CHALLENGES &amp; LIVE LEADERBOARD
          </h2>
          <p className="mt-1 text-xs text-[#888888]">
            Ranked progress toward each milestone, synced with the creator roster
          </p>
        </div>

        {competitions.length === 0 ? (
          <div className="flex min-h-[160px] items-center justify-center">
            <p className="text-sm text-[#666666]">
              No active competitions yet — click + Create Competition to launch a challenge
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex min-h-[160px] items-center justify-center">
            <p className="text-sm text-[#666666]">No competitions match the selected filter</p>
          </div>
        ) : (
          <div className="space-y-6 p-6">
            {filtered.map((comp) => {
              const compAwards = awardsFor(comp.id);
              const rows = comp.eligibleIds
                .map((creatorId) => {
                  const progress = progressFor(comp.id, creatorId);
                  return { creatorId, value: progress?.progress_value ?? 0, claimed: progress?.reward_claimed ?? false };
                })
                .sort((a, b) => b.value - a.value);

              return (
                <div key={comp.id} className="rounded-xl border border-white/10 bg-[#111111] p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-white">{comp.title}</h3>
                        <span
                          className={
                            'inline-block rounded-full border px-3 py-0.5 text-[10px] capitalize ' +
                            (STATUS_PILL_CLASS[comp.status] ?? STATUS_PILL_CLASS.completed)
                          }
                        >
                          {comp.status}
                        </span>
                        {comp.announceToDiscord && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-[10px] text-[#888888]">
                            <Sparkles size={10} />
                            Flagged for Discord
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs text-[#888888]">
                        {fmtDate(comp.startDateIso)} – {fmtDate(comp.endDateIso)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={
                          'inline-block rounded-full border px-3 py-1 text-[10px] ' +
                          (METRIC_PILL_CLASS[legacyMetric(comp.metricType)] ?? METRIC_PILL_CLASS['Consistent Shifts'])
                        }
                      >
                        {METRIC_DISPLAY[comp.metricType] ?? comp.metricType}
                      </span>
                      <span
                        className={
                          'inline-block rounded-full border px-3 py-1 text-[10px] capitalize ' +
                          (CADENCE_PILL_CLASS[comp.cadence] ?? CADENCE_PILL_CLASS.custom)
                        }
                      >
                        {comp.cadence}
                      </span>
                      <span className="inline-block rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[10px] text-[#888888]">
                        {RULE_LABELS[comp.ruleMode] ?? comp.ruleMode}
                        {comp.targetValue !== null
                          ? ' · ' + fmtMetricValue(comp.targetValue, legacyMetric(comp.metricType))
                          : ''}
                      </span>
                      <span className="inline-block rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[10px] text-[#888888]">
                        {AUDIENCE_LABELS[comp.audience] ?? comp.audience}
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FF1493]/40 bg-[#FF1493]/10 px-3 py-1 text-[10px] text-[#FF1493]">
                        <Trophy size={11} />
                        {comp.rewardLabel}
                        {comp.rewardKind === 'cash_bonus' && comp.rewardCashUsd > 0
                          ? ' · ' + fmtUsd(comp.rewardCashUsd)
                          : ''}
                        {comp.agencyCostUsd > 0 ? ' (cost ' + fmtUsd(comp.agencyCostUsd) + ')' : ''}
                      </span>
                      <button
                        onClick={() => openEdit(comp)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-[#888888] transition-colors hover:border-[#FF1493]/50 hover:text-white"
                      >
                        <PencilLine size={12} />
                        Edit
                      </button>
                    </div>
                  </div>

                  <div className="mt-5">
                    {rows.length === 0 ? (
                      <p className="py-3 text-xs text-[#666666]">No eligible creators selected for this challenge</p>
                    ) : (
                      <div className="space-y-3">
                        {rows.map((row, idx) => {
                          const pct =
                            comp.targetValue !== null && comp.targetValue > 0
                              ? Math.min(100, (row.value / comp.targetValue) * 100)
                              : 0;
                          const key = comp.id + ':' + row.creatorId;
                          const editing = draftKey === key;
                          return (
                            <div
                              key={row.creatorId}
                              className="rounded-lg border border-white/5 bg-black/40 px-4 py-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-3">
                                  <span
                                    className={
                                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold ' +
                                      (idx === 0 && row.value > 0
                                        ? 'bg-[#FF1493]/15 text-[#FF1493]'
                                        : 'bg-white/5 text-[#888888]')
                                    }
                                  >
                                    {idx + 1}
                                  </span>
                                  <span className="text-sm font-medium text-white">
                                    {creatorName(row.creatorId)}
                                  </span>
                                  {row.claimed && (
                                    <span className="inline-block rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 text-[10px] text-emerald-300">
                                      Claimed / Fulfilled
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-3">
                                  <span className="text-xs text-[#888888]">
                                    <span className="text-white">
                                      {fmtMetricValue(row.value, legacyMetric(comp.metricType))}
                                    </span>
                                    {comp.targetValue !== null && (
                                      <>
                                        {' / '}
                                        {fmtMetricValue(comp.targetValue, legacyMetric(comp.metricType))}
                                      </>
                                    )}
                                  </span>
                                  {editing ? (
                                    <span className="flex items-center gap-1.5">
                                      <input
                                        type="number"
                                        min="0"
                                        autoFocus
                                        className="w-28 rounded-lg border border-[#FF1493]/60 bg-black/50 px-2.5 py-1.5 text-xs text-white outline-none"
                                        value={draftValue}
                                        onChange={(e) => setDraftValue(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') saveProgress(comp.id, row.creatorId);
                                          if (e.key === 'Escape') setDraftKey(null);
                                        }}
                                      />
                                      <button
                                        onClick={() => saveProgress(comp.id, row.creatorId)}
                                        disabled={savingKey === key}
                                        className="rounded-lg bg-[#FF1493] px-2.5 py-1.5 text-xs text-white transition-opacity hover:opacity-90 disabled:opacity-40"
                                      >
                                        {savingKey === key ? '...' : 'Save'}
                                      </button>
                                    </span>
                                  ) : (
                                    <span className="flex items-center gap-1.5">
                                      <button
                                        onClick={() => startEdit(comp.id, row.creatorId, row.value)}
                                        className="rounded-lg border border-white/10 bg-[#111111] px-2.5 py-1.5 text-xs text-[#888888] transition-colors hover:border-[#FF1493]/50 hover:text-white"
                                      >
                                        Update Progress
                                      </button>
                                      <button
                                        onClick={() => toggleClaimed(comp.id, row.creatorId)}
                                        disabled={savingKey === key}
                                        className="rounded-lg border border-white/10 bg-[#111111] px-2.5 py-1.5 text-xs text-[#888888] transition-colors hover:border-emerald-400/50 hover:text-emerald-300 disabled:opacity-40"
                                      >
                                        {row.claimed ? 'Unmark Claim' : 'Mark Claimed'}
                                      </button>
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/5">
                                <div
                                  className="h-full rounded-full bg-[#FF1493] transition-all duration-500"
                                  style={{ width: pct + '%' }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-white/5 pt-4">
                    {(comp.status === 'active' || comp.status === 'completed') && (
                      <button
                        onClick={() => setAwardTarget(comp)}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#FF1493] px-3.5 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90"
                      >
                        <AwardIcon size={13} />
                        Award / Settle Winner{compAwards.length === 1 ? '' : 's'}
                      </button>
                    )}
                    <button
                      onClick={() => handleIssueAwards(comp.id)}
                      disabled={issuingKey === comp.id}
                      className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-black/40 px-3.5 py-2 text-xs text-[#888888] transition-colors hover:border-[#FF1493]/50 hover:text-white disabled:opacity-40"
                    >
                      {issuingKey === comp.id ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Sparkles size={13} />
                      )}
                      {issuingKey === comp.id ? 'Resolving winners...' : 'Auto-Issue by Rule'}
                    </button>
                    <p className="text-xs text-[#666666]">
                      {comp.ruleMode === 'highest_rank'
                        ? 'Rule awards the single top performer.'
                        : 'Rule awards everyone at or above the target.'}{' '}
                      Winners already issued are never duplicated or re-paid.
                    </p>
                    {compAwards.length > 0 && (
                      <span className="ml-auto text-xs text-[#888888]">
                        {compAwards.length} award{compAwards.length === 1 ? '' : 's'} issued
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-10 rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <div className="border-b border-white/10 px-6 py-4">
          <h2 className="text-lg font-semibold tracking-tight text-white">AWARDS LEDGER</h2>
          <p className="mt-1 text-xs text-[#888888]">
            Every issued award, keyed by competition and recipient — one record per winner, never re-paid
          </p>
        </div>

        <div className="grid gap-4 border-b border-white/10 p-6 sm:grid-cols-3">
          {awardKpis.map((kpi) => (
            <div key={kpi.label} className="rounded-xl border border-white/10 bg-[#111111] p-5">
              <p className="text-[11px] tracking-wide text-[#888888]">{kpi.label}</p>
              <p className="mt-2.5 text-2xl font-semibold text-white">{kpi.value}</p>
              <p className="mt-1.5 text-xs text-[#666666]">{kpi.subtitle}</p>
            </div>
          ))}
        </div>

        {awards.length === 0 ? (
          <div className="flex min-h-[120px] items-center justify-center">
            <p className="text-sm text-[#666666]">
              No awards issued yet — resolve winners on a competition card above
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/5">
            {awards.map((award) => (
              <div key={award.id} className="flex flex-wrap items-center gap-3 px-6 py-4">
                <span
                  className={
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ' +
                    (award.payoutKind === 'cash_payout'
                      ? 'bg-emerald-400/10 text-emerald-300'
                      : 'bg-[#FF1493]/10 text-[#FF1493]')
                  }
                >
                  {award.payoutKind === 'cash_payout' ? <Coins size={16} /> : <Package size={16} />}
                </span>
                <div className="min-w-[180px] flex-1">
                  <p className="text-sm font-medium text-white">
                    {award.recipientName}
                    <span className="ml-2 text-xs font-normal text-[#666666]">
                      {award.recipientType === 'team' ? 'Team' : 'Model'}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-[#888888]">
                    {award.competitionTitle} · {award.rewardLabel}
                  </p>
                </div>
                <span className="text-xs text-[#888888]">
                  {award.payoutKind === 'cash_payout' ? (
                    <span className="text-white">{fmtUsd(award.cashPayoutUsd)} cash</span>
                  ) : (
                    'Non-cash prize'
                  )}
                  {award.agencyCostUsd > 0 ? ' · cost ' + fmtUsd(award.agencyCostUsd) : ''}
                </span>
                <span
                  className={
                    'inline-block rounded-full border px-3 py-0.5 text-[10px] capitalize ' +
                    (AWARD_STATUS_PILL_CLASS[award.status] ?? AWARD_STATUS_PILL_CLASS.pending)
                  }
                >
                  {award.status}
                </span>
                {award.status === 'pending' && (
                  <div className="flex gap-2">
                    {award.payoutKind === 'cash_payout' ? (
                      <button
                        onClick={() => handleAwardAction(award, 'paid')}
                        disabled={awardActionKey === award.id}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF1493] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-40"
                      >
                        <BadgeCheck size={12} />
                        Mark Paid
                      </button>
                    ) : (
                      <button
                        onClick={() => handleAwardAction(award, 'fulfilled')}
                        disabled={awardActionKey === award.id}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF1493] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-40"
                      >
                        <BadgeCheck size={12} />
                        Mark Fulfilled
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {modalOpen && (
        <CompetitionModal
          open
          creators={creators}
          existing={editTarget}
          onClose={() => setModalOpen(false)}
          onSave={handleSave}
          onDelete={handleDelete}
        />
      )}

      {awardTarget && (
        <AwardWinnersModal
          open
          competition={awardTarget}
          creators={creators}
          getProgress={(recipientId) => progressValueFor(awardTarget.id, recipientId)}
          onClose={() => setAwardTarget(null)}
          onIssued={refreshAwards}
        />
      )}
    </div>
  );
}
