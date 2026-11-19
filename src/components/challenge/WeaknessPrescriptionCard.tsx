import React from 'react';
import { ArrowRight, Zap } from 'lucide-react';
import { MistakePuzzleItem } from '../../types/xiangqi';
import { SkillPrescriptionReport } from '../../utils/tacticalMotifs';

interface WeaknessPrescriptionCardProps {
  profile: SkillPrescriptionReport;
  onStartMistake: (item: MistakePuzzleItem) => void;
}

export const WeaknessPrescriptionCard: React.FC<WeaknessPrescriptionCardProps> = ({
  profile,
  onStartMistake,
}) => {
  return (
    <div
      className="rounded-2xl border p-4 xq-surface flex flex-col gap-2.5"
      style={{ borderColor: 'var(--xq-accent-jade)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className="text-sm font-serif-sc font-bold flex items-center gap-1.5"
          style={{ color: 'var(--xq-accent-jade)' }}
        >
          <Zap className="w-4 h-4 shrink-0" />
          <span>棋力病历卡 · 靶向处方</span>
        </span>
        <span className="text-xs font-mono-tabular xq-text-muted">
          均损 {profile.avgLossPawns} 兵
        </span>
      </div>
      <div className="text-xs font-semibold xq-text-primary">{profile.primarySymptom}</div>
      <div className="text-[11px] xq-text-muted font-mono-tabular flex items-center flex-wrap gap-1.5">
        <span>开局失着 {profile.phaseCounts.opening}</span>
        <span aria-hidden="true">·</span>
        <span>中局漏算 {profile.phaseCounts.middlegame}</span>
        <span aria-hidden="true">·</span>
        <span>残局失精 {profile.phaseCounts.endgame}</span>
      </div>
      <p className="text-xs xq-text-secondary leading-relaxed">
        {profile.prescriptionSummary}
      </p>
      {profile.rxItems[0] && (
        <button
          type="button"
          onClick={() => onStartMistake(profile.rxItems[0])}
          className="w-full min-h-[44px] px-3.5 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <span className="truncate">一键靶向攻坚 · {profile.rxItems[0].title}</span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
        </button>
      )}
    </div>
  );
};
