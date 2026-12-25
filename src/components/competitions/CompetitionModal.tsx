import { useEffect, useMemo, useState } from 'react';
import { X, Loader as Loader2, Trash2 } from 'lucide-react';
import type { Creator } from '@/lib/supabase';
import { loadTeamRecords } from '@/lib/teamOnboarding';
import {
  COMPETITION_METRIC_TYPES,
  COMPETITION_CADENCES,
  COMPETITION_RULE_MODES,
  COMPETITION_AUDIENCES,
  EXTENDED_COMPETITION_STATUSES,
  COMPETITION_REWARD_KINDS,
  type CompetitionAudience,
  type CompetitionCadence,
  type CompetitionMetricType,
  type CompetitionRewardKind,
  type CompetitionRuleMode,
  type ExtendedCompetition,
  type ExtendedCompetitionInput,
  type ExtendedCompetitionStatus,
} from '@/lib/competitionsAwards';

interface CompetitionModalProps {
  open: boolean;
  creators: Creator[];
  existing: ExtendedCompetition | null;
  onClose: () => void;
  onSave: (input: ExtendedCompetitionInput, existingId: string) => Promise<boolean>;
  onDelete: (id: string) => Promise<void>;
}

const METRIC_LABELS: Record<CompetitionMetricType, string> = {
  tokens: 'Total Tokens',
  revenue_usd: 'Gross Revenue (USD)',
  stream_hours: 'Streaming Hours',
  consistent_shifts: 'Consistent Shifts',
};

const CADENCE_LABELS: Record<CompetitionCadence, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  custom: 'Custom',
};

const RULE_MODE_LABELS: Record<CompetitionRuleMode, string> = {
  highest_rank: 'Highest Rank Wins',
  milestone_target: 'Milestone Target',
};

const AUDIENCE_LABELS: Record<CompetitionAudience, string> = {
  models: 'Models',
  team: 'Team',
  both: 'Models + Team',
};

const KIND_LABELS: Record<CompetitionRewardKind, string> = {
  cash_bonus: 'Cash Bonus',
  giveback: 'Giveback',
  giveaway: 'Giveaway',
  spa_day: 'Spa Day',
  hotel_getaway: 'Hotel Getaway',
  luxury_item: 'Luxury Item',
  custom: 'Custom',
};

const DEFAULT_REWARD_LABELS: Record<CompetitionRewardKind, string> = {
  cash_bonus: 'Cash Bonus',
  giveback: 'Giveback',
  giveaway: 'Giveaway',
  spa_day: 'Sponsored Spa Day',
  hotel_getaway: 'Luxury Weekend Hotel Getaway',
  luxury_item: 'Luxury Item',
  custom: 'Custom Reward',
};

export default function CompetitionModal({
  open,
  creators,
  existing,
  onClose,
  onSave,
  onDelete,
}: CompetitionModalProps) {
  const [title, setTitle] = useState('');
  const [metricType, setMetricType] = useState<CompetitionMetricType>(COMPETITION_METRIC_TYPES[0]);
  const [cadence, setCadence] = useState<CompetitionCadence>('monthly');
  const [ruleMode, setRuleMode] = useState<CompetitionRuleMode>('milestone_target');
  const [targetValue, setTargetValue] = useState('');
  const [audience, setAudience] = useState<CompetitionAudience>('models');
  const [eligibleIds, setEligibleIds] = useState<string[]>([]);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [status, setStatus] = useState<ExtendedCompetitionStatus>('active');
  const [rewardKind, setRewardKind] = useState<CompetitionRewardKind>('cash_bonus');
  const [rewardLabel, setRewardLabel] = useState(DEFAULT_REWARD_LABELS.cash_bonus);
  const [rewardCash, setRewardCash] = useState('');
  const [agencyCost, setAgencyCost] = useState('');
  const [announceToDiscord, setAnnounceToDiscord] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (existing) {
      setTitle(existing.title);
      setMetricType(existing.metricType);
      setCadence(existing.cadence);
      setRuleMode(existing.ruleMode);
      setTargetValue(existing.targetValue === null ? '' : String(existing.targetValue));
      setAudience(existing.audience);
      setEligibleIds(existing.eligibleIds);
      setStartDate(existing.startDateIso.slice(0, 10));
      setEndDate(existing.endDateIso.slice(0, 10));
      setStatus(existing.status);
      setRewardKind(existing.rewardKind);
      setRewardLabel(existing.rewardLabel);
      setRewardCash(existing.rewardCashUsd > 0 ? String(existing.rewardCashUsd) : '');
      setAgencyCost(existing.agencyCostUsd > 0 ? String(existing.agencyCostUsd) : '');
      setAnnounceToDiscord(existing.announceToDiscord);
    } else {
      setTitle('');
      setMetricType(COMPETITION_METRIC_TYPES[0]);
      setCadence('monthly');
      setRuleMode('milestone_target');
      setTargetValue('');
      setAudience('models');
      setEligibleIds([]);
      setStartDate('');
      setEndDate('');
      setStatus('active');
      setRewardKind('cash_bonus');
      setRewardLabel(DEFAULT_REWARD_LABELS.cash_bonus);
      setRewardCash('');
      setAgencyCost('');
      setAnnounceToDiscord(false);
    }
    setError(null);
  }, [open, existing]);

  /* Team members become selectable participants whenever the audience
     includes them — auto-enrollment means there is no accept/join step. */
  const teamMembers = useMemo(
    () => loadTeamRecords().filter((m) => m.status === 'approved'),
    // Recompute on open so brand-new team members appear without a reload.
    [open]
  );

  if (!open) return null;

  const includeTeam = audience === 'team' || audience === 'both';
  const participantOptions = [
    ...(audience === 'models' || audience === 'both'
      ? creators.map((c) => ({ id: c.id, name: c.display_name, kind: 'model' as const }))
      : []),
    ...(includeTeam
      ? teamMembers.map((m) => ({ id: m.id, name: m.fullName, kind: 'team' as const }))
      : []),
  ];

  const selectAllParticipants = () =>
    setEligibleIds(participantOptions.map((option) => option.id));

  const clearParticipants = () => setEligibleIds([]);

  const fieldClass =
    'w-full rounded-lg border border-white/10 bg-black/50 px-3 py-2.5 text-sm text-white placeholder:text-[#555555] outline-none transition-colors focus:border-[#FF1493]/60';

  const pillClass = (active: boolean) =>
    'rounded-lg border px-3 py-2 text-xs transition-colors ' +
    (active
      ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
      : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white');

  const chipClass = (active: boolean) =>
    'rounded-full border px-3 py-1.5 text-xs transition-colors ' +
    (active
      ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
      : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white');

  const toggleCreator = (id: string) =>
    setEligibleIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const pickRewardKind = (kind: CompetitionRewardKind) => {
    setRewardKind(kind);
    setRewardLabel(DEFAULT_REWARD_LABELS[kind]);
    if (kind !== 'cash_bonus') setRewardCash('');
  };

  const targetNum = Number(targetValue);
  const cashNum = Number(rewardCash || 0);
  const costNum = Number(agencyCost || 0);

  const valid =
    title.trim() !== '' &&
    startDate !== '' &&
    endDate !== '' &&
    startDate <= endDate &&
    (ruleMode !== 'milestone_target' || (targetValue !== '' && Number.isFinite(targetNum) && targetNum > 0)) &&
    rewardLabel.trim() !== '' &&
    (rewardKind !== 'cash_bonus' || (Number.isFinite(cashNum) && cashNum > 0)) &&
    Number.isFinite(costNum) &&
    costNum >= 0;

  const handleSave = async () => {
    if (saving || !valid) return;
    setSaving(true);
    setError(null);
    const payload: ExtendedCompetitionInput = {
      title: title.trim(),
      metricType,
      cadence,
      ruleMode,
      targetValue: ruleMode === 'milestone_target' ? targetNum : null,
      audience,
      eligibleIds,
      startDateIso: startDate,
      endDateIso: endDate,
      status,
      rewardKind,
      rewardLabel: rewardLabel.trim(),
      rewardCashUsd: rewardKind === 'cash_bonus' ? cashNum : 0,
      agencyCostUsd: costNum,
      announceToDiscord,
    };
    const ok = await onSave(payload, existing?.id ?? '');
    setSaving(false);
    if (ok) {
      onClose();
    } else {
      setError('Could not save the competition. Please try again.');
    }
  };

  const handleDelete = async () => {
    if (!existing || deleting) return;
    setDeleting(true);
    await onDelete(existing.id);
    setDeleting(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={existing ? 'Edit competition' : 'Create competition'}
        className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/10 bg-[#0A0A0A] p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-lg font-semibold text-white">
              {existing ? 'Edit Competition' : 'Create Competition'}
            </h3>
            <p className="mt-1 text-xs text-[#888888]">
              {existing
                ? 'Update the rules, reward, or eligible roster.'
                : 'Launch a performance challenge — everyone eligible is enrolled automatically.'}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-2 text-[#888888] transition-colors hover:bg-white/5 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-6 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs text-[#888888]">Title</label>
            <input
              className={fieldClass}
              placeholder="e.g. October Token Sprint"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs text-[#888888]">Metric</label>
            <div className="grid grid-cols-2 gap-2">
              {COMPETITION_METRIC_TYPES.map((m) => (
                <button key={m} onClick={() => setMetricType(m)} className={pillClass(metricType === m)}>
                  {METRIC_LABELS[m]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs text-[#888888]">Cadence</label>
            <div className="grid grid-cols-4 gap-2">
              {COMPETITION_CADENCES.map((c) => (
                <button key={c} onClick={() => setCadence(c)} className={pillClass(cadence === c)}>
                  {CADENCE_LABELS[c]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs text-[#888888]">Rule</label>
            <div className="grid grid-cols-2 gap-2">
              {COMPETITION_RULE_MODES.map((r) => (
                <button key={r} onClick={() => setRuleMode(r)} className={pillClass(ruleMode === r)}>
                  {RULE_MODE_LABELS[r]}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            {ruleMode === 'milestone_target' && (
              <div>
                <label className="mb-1.5 block text-xs text-[#888888]">Target Milestone</label>
                <input
                  type="number"
                  min="1"
                  className={fieldClass}
                  placeholder="e.g. 500000"
                  value={targetValue}
                  onChange={(e) => setTargetValue(e.target.value)}
                />
              </div>
            )}
            <div>
              <label className="mb-1.5 block text-xs text-[#888888]">Start Date</label>
              <input
                type="date"
                className={fieldClass}
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs text-[#888888]">End Date</label>
              <input
                type="date"
                className={fieldClass}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs text-[#888888]">Audience</label>
            <div className="grid grid-cols-3 gap-2">
              {COMPETITION_AUDIENCES.map((a) => (
                <button
                  key={a}
                  onClick={() => {
                    setAudience(a);
                    /* Reset the selection so cleared-out participants never
                       linger in eligibleIds after an audience switch. */
                    setEligibleIds([]);
                  }}
                  className={pillClass(audience === a)}
                >
                  {AUDIENCE_LABELS[a]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label className="text-xs text-[#888888]">
                Eligible Participants{' '}
                <span className="text-[#555555]">(empty = everyone in the audience)</span>
              </label>
              {participantOptions.length > 0 && (
                <span className="flex items-center gap-2">
                  <button
                    onClick={selectAllParticipants}
                    className="rounded-md border border-[#FF1493]/50 bg-[#FF1493]/10 px-2.5 py-1 text-[11px] text-[#FF1493] transition-colors hover:bg-[#FF1493]/20"
                  >
                    Select All
                  </button>
                  <button
                    onClick={clearParticipants}
                    className="rounded-md border border-white/10 bg-black/40 px-2.5 py-1 text-[11px] text-[#888888] transition-colors hover:border-white/25 hover:text-white"
                  >
                    Clear
                  </button>
                </span>
              )}
            </div>
            {participantOptions.length === 0 ? (
              <div className="flex min-h-[64px] items-center justify-center rounded-xl border border-white/5 bg-[#111111]">
                <p className="text-xs text-[#666666]">
                  {audience === 'models'
                    ? 'Add creators on the Dashboard first'
                    : 'No approved team members available for this audience'}
                </p>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {participantOptions.map((option) => (
                  <button
                    key={option.kind + ':' + option.id}
                    onClick={() => toggleCreator(option.id)}
                    className={chipClass(eligibleIds.includes(option.id))}
                  >
                    {option.name}
                    <span className="ml-1.5 text-[10px] text-[#666666]">
                      {option.kind === 'team' ? 'Team' : 'Model'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs text-[#888888]">Reward Type</label>
            <div className="grid grid-cols-4 gap-2">
              {COMPETITION_REWARD_KINDS.map((k) => (
                <button key={k} onClick={() => pickRewardKind(k)} className={pillClass(rewardKind === k)}>
                  {KIND_LABELS[k]}
                </button>
              ))}
            </div>
            <input
              className={fieldClass + ' mt-2'}
              placeholder="Reward label shown to winners..."
              value={rewardLabel}
              onChange={(e) => setRewardLabel(e.target.value)}
            />
            <div className="mt-2 grid grid-cols-2 gap-3">
              {rewardKind === 'cash_bonus' && (
                <div>
                  <label className="mb-1.5 block text-xs text-[#888888]">Cash Reward (USD)</label>
                  <input
                    type="number"
                    min="0"
                    className={fieldClass}
                    placeholder="e.g. 500"
                    value={rewardCash}
                    onChange={(e) => setRewardCash(e.target.value)}
                  />
                </div>
              )}
              <div>
                <label className="mb-1.5 block text-xs text-[#888888]">Agency Cost (USD)</label>
                <input
                  type="number"
                  min="0"
                  className={fieldClass}
                  placeholder="e.g. 350"
                  value={agencyCost}
                  onChange={(e) => setAgencyCost(e.target.value)}
                />
              </div>
            </div>
          </div>

          <button
            onClick={() => setAnnounceToDiscord((prev) => !prev)}
            className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-black/40 px-4 py-3 transition-colors hover:border-white/25"
          >
            <span className="text-left">
              <span className="block text-sm text-white">Flag for Discord announcement</span>
              <span className="mt-0.5 block text-xs text-[#666666]">
                Local note only — nothing is sent anywhere
              </span>
            </span>
            <span
              className={
                'relative h-6 w-11 shrink-0 rounded-full transition-colors ' +
                (announceToDiscord ? 'bg-[#FF1493]' : 'bg-white/10')
              }
            >
              <span
                className={
                  'absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ' +
                  (announceToDiscord ? 'left-[22px]' : 'left-0.5')
                }
              />
            </span>
          </button>

          {existing && (
            <div>
              <label className="mb-1.5 block text-xs text-[#888888]">Status</label>
              <div className="grid grid-cols-3 gap-2">
                {EXTENDED_COMPETITION_STATUSES.map((s) => (
                  <button key={s} onClick={() => setStatus(s)} className={pillClass(status === s)}>
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {error && <p className="mt-4 text-xs text-red-400">{error}</p>}

        <div className="mt-6 flex items-center justify-between gap-3">
          {existing ? (
            <button
              onClick={handleDelete}
              disabled={deleting || saving}
              className="flex items-center gap-1.5 rounded-lg border border-red-400/30 bg-red-400/10 px-3 py-2.5 text-sm text-red-300 transition-colors hover:border-red-400/60 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 size={14} />
              {deleting ? 'Removing...' : 'Remove Competition'}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-3">
            <button
              onClick={onClose}
              className="rounded-lg px-4 py-2.5 text-sm text-[#888888] transition-colors hover:bg-white/5 hover:text-white"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={!valid || saving}
              className="flex items-center gap-2 rounded-lg bg-[#FF1493] px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {saving ? 'Saving...' : existing ? 'Save Changes' : 'Create Competition'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
