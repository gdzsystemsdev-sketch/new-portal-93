import { useEffect, useMemo, useState } from 'react';
import { X, Loader as Loader2, Award as AwardIcon, CircleCheck as CheckCircle2 } from 'lucide-react';
import type { Creator } from '@/lib/supabase';
import { loadTeamRecords } from '@/lib/teamOnboarding';
import {
  awardCompetitionWinner,
  loadCompetitionAwards,
  type CompetitionAward,
  type ExtendedCompetition,
} from '@/lib/competitionsAwards';

interface AwardWinnersModalProps {
  open: boolean;
  competition: ExtendedCompetition;
  creators: Creator[];
  /** Current progress value per recipient id (may be 0 / absent). */
  getProgress: (recipientId: string) => number;
  onClose: () => void;
  /** Called after awards are written so the page can refresh its ledger. */
  onIssued: () => void;
}

interface Participant {
  id: string;
  name: string;
  kind: 'model' | 'team';
}

export default function AwardWinnersModal({
  open,
  competition,
  creators,
  getProgress,
  onClose,
  onIssued,
}: AwardWinnersModalProps) {
  const isCash = competition.rewardKind === 'cash_bonus';

  const [selected, setSelected] = useState<string[]>([]);
  const [cashByRecipient, setCashByRecipient] = useState<Record<string, string>>({});
  const [costByRecipient, setCostByRecipient] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [issuedNote, setIssuedNote] = useState<string | null>(null);

  const existingAwards = useMemo(
    () => loadCompetitionAwards(competition.id),
    [competition.id, open]
  );

  const participants = useMemo<Participant[]>(() => {
    const wanted =
      competition.eligibleIds.length > 0
        ? new Set(competition.eligibleIds)
        : null;
    const models =
      competition.audience === 'models' || competition.audience === 'both'
        ? creators
            .filter((c) => !wanted || wanted.has(c.id))
            .map((c) => ({ id: c.id, name: c.display_name, kind: 'model' as const }))
        : [];
    const team =
      competition.audience === 'team' || competition.audience === 'both'
        ? loadTeamRecords()
            .filter((m) => m.status === 'approved')
            .filter((m) => !wanted || wanted.has(m.id))
            .map((m) => ({ id: m.id, name: m.fullName, kind: 'team' as const }))
        : [];
    return [...models, ...team];
  }, [competition, creators, open]);

  useEffect(() => {
    if (!open) return;
    setSelected([]);
    setCashByRecipient({});
    setCostByRecipient({});
    setIssuedNote(null);
  }, [open, competition.id]);

  if (!open) return null;

  const alreadyIssuedIds = new Set(existingAwards.map((a) => a.recipientId));

  const defaultCash = String(competition.rewardCashUsd || '');
  const defaultCost = String(competition.agencyCostUsd || '');

  const toggleRecipient = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const selectComputed = () => {
    const winners = competition.ruleMode === 'milestone_target'
      ? participants
          .filter((p) => competition.targetValue !== null && getProgress(p.id) >= (competition.targetValue ?? Infinity))
          .map((p) => p.id)
      : participants
          .filter((p) => getProgress(p.id) > 0)
          .sort((a, b) => getProgress(b.id) - getProgress(a.id))
          .slice(0, 1)
          .map((p) => p.id);
    setSelected(winners);
  };

  const handleConfirm = () => {
    if (saving || selected.length === 0) return;
    setSaving(true);
    let created = 0;
    let skipped = 0;
    for (const id of selected) {
      const cash = isCash
        ? Number(cashByRecipient[id] ?? (defaultCash || 0))
        : 0;
      const cost = Number(costByRecipient[id] ?? (defaultCost || 0));
      const result = awardCompetitionWinner(competition, id, cash, Number.isFinite(cost) ? cost : 0);
      if (result?.created) created += 1;
      else if (result) skipped += 1;
    }
    setSaving(false);
    setIssuedNote(
      created === 0 && skipped > 0
        ? 'No new records — those winners were already issued (never double-paid).'
        : 'Issued ' + created + ' award' + (created === 1 ? '' : 's') +
            (skipped > 0 ? ' · ' + skipped + ' already issued, left untouched' : '') +
            '.'
    );
    onIssued();
    setSelected([]);
  };

  const inputClass =
    'w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 text-xs text-white outline-none transition-colors focus:border-[#FF1493]/60';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Award / settle winners"
        className="relative max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/10 bg-[#0A0A0A] p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-lg font-semibold text-white">
              <AwardIcon size={18} className="text-[#FF1493]" />
              Award / Settle Winner{selected.length === 1 ? '' : 's'}
            </h3>
            <p className="mt-1 text-xs text-[#888888]">
              {competition.title} · {isCash ? 'Cash bonus' : 'Non-cash: ' + competition.rewardLabel}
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

        {participants.length === 0 ? (
          <div className="mt-6 flex min-h-[100px] items-center justify-center rounded-xl border border-white/5 bg-[#111111]">
            <p className="text-xs text-[#666666]">No participants match this competition's audience</p>
          </div>
        ) : (
          <div className="mt-5 space-y-2">
            {participants.map((p) => {
              const value = getProgress(p.id);
              const isIssued = alreadyIssuedIds.has(p.id);
              const isSelected = selected.includes(p.id);
              return (
                <div
                  key={p.kind + ':' + p.id}
                  className={
                    'rounded-xl border px-4 py-3 transition-colors ' +
                    (isSelected
                      ? 'border-[#FF1493]/60 bg-[#FF1493]/10'
                      : 'border-white/10 bg-[#111111]')
                  }
                >
                  <button
                    onClick={() => toggleRecipient(p.id)}
                    disabled={isIssued}
                    className="flex w-full items-center justify-between gap-3 text-left disabled:cursor-not-allowed"
                  >
                    <span className="flex items-center gap-2.5">
                      <span
                        className={
                          'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ' +
                          (isSelected
                            ? 'border-[#FF1493] bg-[#FF1493] text-white'
                            : 'border-white/20 bg-black/40 text-transparent')
                        }
                      >
                        <CheckCircle2 size={12} />
                      </span>
                      <span className="text-sm font-medium text-white">{p.name}</span>
                      <span className="rounded-full border border-white/10 bg-black/40 px-2 py-0.5 text-[10px] text-[#888888]">
                        {p.kind === 'team' ? 'Team' : 'Model'}
                      </span>
                      {isIssued && (
                        <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] text-emerald-300">
                          Already issued
                        </span>
                      )}
                    </span>
                    <span className="text-xs text-[#888888]">
                      Progress: <span className="text-white">{value.toLocaleString('en-US')}</span>
                    </span>
                  </button>
                  {isSelected && (
                    <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/5 pt-3">
                      {isCash && (
                        <label className="block">
                          <span className="mb-1 block text-[10px] text-[#888888]">Cash Payout (USD)</span>
                          <input
                            type="number"
                            min="0"
                            className={inputClass}
                            placeholder={defaultCash || '0'}
                            value={cashByRecipient[p.id] ?? ''}
                            onChange={(e) =>
                              setCashByRecipient((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                          />
                        </label>
                      )}
                      <label className="block">
                        <span className="mb-1 block text-[10px] text-[#888888]">Agency Cost (USD)</span>
                        <input
                          type="number"
                          min="0"
                          className={inputClass}
                          placeholder={defaultCost || '0'}
                          value={costByRecipient[p.id] ?? ''}
                          onChange={(e) =>
                            setCostByRecipient((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                        />
                      </label>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <button
            onClick={selectComputed}
            className="rounded-md border border-white/10 bg-black/40 px-2.5 py-1 text-[11px] text-[#888888] transition-colors hover:border-white/25 hover:text-white"
          >
            {competition.ruleMode === 'highest_rank'
              ? 'Select top performer'
              : 'Select everyone at target'}
          </button>
          <span className="text-[11px] text-[#666666]">
            {selected.length} selected · defaults from the competition unless edited
          </span>
        </div>

        {issuedNote && (
          <p className="mt-4 rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-xs text-emerald-300">
            {issuedNote}
          </p>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            onClick={onClose}
            className="rounded-lg px-4 py-2.5 text-sm text-[#888888] transition-colors hover:bg-white/5 hover:text-white"
          >
            Close
          </button>
          <button
            onClick={handleConfirm}
            disabled={selected.length === 0 || saving}
            className="flex items-center gap-2 rounded-lg bg-[#FF1493] px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            {saving ? 'Issuing...' : 'Confirm Award' + (selected.length === 1 ? '' : 's')}
          </button>
        </div>
      </div>
    </div>
  );
}
