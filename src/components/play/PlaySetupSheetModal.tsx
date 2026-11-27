import React from 'react';
import { Award, Trophy } from 'lucide-react';
import { AI_DIFFICULTY_PROFILES } from '../../data/rankSystem';
import {
  Camp,
  ClockPresetId,
  DifficultyLevel,
  HandicapMode,
  PlayOpponentMode,
  RankProfile,
  RankTier,
} from '../../types/xiangqi';
import { BottomSheetModal } from '../ui/BottomSheetModal';
import { ToggleSwitch } from '../ui/ToggleSwitch';

export interface PlayRankInfo {
  current: RankTier;
  next: RankTier | null;
  progressPct: number;
  pointsToNext: number;
}

interface PlaySetupSheetModalProps {
  open: boolean;
  onClose: () => void;
  opponentMode: PlayOpponentMode;
  humanCamp: Camp;
  handicap: HandicapMode;
  difficulty: DifficultyLevel;
  autoMatchDifficulty: boolean;
  clockPreset: ClockPresetId;
  clockPresetLabels: Record<ClockPresetId, { label: string }>;
  rankProfile: RankProfile;
  currentRankInfo: PlayRankInfo;
  onSelectHumanCamp: (camp: Camp) => void;
  onSelectDifficulty: (diff: DifficultyLevel) => void;
  onToggleAutoMatchDifficulty: (enabled: boolean) => void;
  onSelectHandicap: (handicap: HandicapMode) => void;
  onSelectClockPreset: (preset: ClockPresetId) => void;
  onStartPromotionTrial: (nextTier: RankTier) => void;
  onApplyAndStart: () => void;
}

export const PlaySetupSheetModal: React.FC<PlaySetupSheetModalProps> = ({
  open,
  onClose,
  opponentMode,
  humanCamp,
  handicap,
  difficulty,
  autoMatchDifficulty,
  clockPreset,
  clockPresetLabels,
  rankProfile,
  currentRankInfo,
  onSelectHumanCamp,
  onSelectDifficulty,
  onToggleAutoMatchDifficulty,
  onSelectHandicap,
  onSelectClockPreset,
  onStartPromotionTrial,
  onApplyAndStart,
}) => {
  return (
    <BottomSheetModal
      open={open}
      onClose={onClose}
      title="对局设定"
      closeLabel="关闭对局设定"
    >
      <div className="flex flex-col gap-4">
        {/* 当前棋力段位卡 */}
        <div className="p-3.5 rounded-2xl xq-surface flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
              <span className="font-serif-sc font-bold text-sm xq-text-primary">
                {currentRankInfo.current.name}
              </span>
              <span className="font-mono-tabular text-xs font-semibold" style={{ color: 'var(--xq-accent-gold)' }}>
                {rankProfile.elo} 分
              </span>
            </div>
            <span className="text-xs font-mono-tabular xq-text-muted">
              {rankProfile.wins}胜 {rankProfile.losses}负 {rankProfile.draws}和
            </span>
          </div>

          {currentRankInfo.next && (
            <div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--xq-bg-hover)' }}>
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${currentRankInfo.progressPct}%`, backgroundColor: 'var(--xq-accent-gold)' }}
                />
              </div>
              <div className="flex items-center justify-between text-xs xq-text-muted mt-1.5">
                <span>下一级：{currentRankInfo.next.name}</span>
                <span className="font-mono-tabular">
                  {rankProfile.promotionReadyTierId ? '可开启晋级赛' : `差 ${currentRankInfo.pointsToNext} 分`}
                </span>
              </div>
            </div>
          )}

          {rankProfile.promotionReadyTierId && currentRankInfo.next && (
            <button
              type="button"
              onClick={() => onStartPromotionTrial(currentRankInfo.next!)}
              className="w-full min-h-[44px] rounded-xl xq-btn-accent text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer mt-1 whitespace-nowrap"
            >
              <Award className="w-4 h-4 shrink-0" />
              <span>开启「{currentRankInfo.next.name}」晋级赛</span>
            </button>
          )}
        </div>

        {opponentMode === 'ai' && (
          <>
            <div>
              <div className="text-xs font-semibold xq-text-secondary mb-2">执子</div>
              <div className="grid grid-cols-2 gap-2">
                {(['red', 'black'] as Camp[]).map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={humanCamp === c}
                    onClick={() => onSelectHumanCamp(c)}
                    className={`min-h-[44px] rounded-xl text-[13px] cursor-pointer whitespace-nowrap ${
                      humanCamp === c ? 'xq-option-selected font-semibold' : 'xq-btn-secondary font-medium'
                    }`}
                  >
                    {c === 'red' ? '执红（先手）' : '执黑（后手）'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold xq-text-secondary">电脑棋力</div>
                <div className="flex items-center gap-2">
                  <span className="text-xs xq-text-muted whitespace-nowrap">自动匹配同级</span>
                  <ToggleSwitch
                    checked={autoMatchDifficulty}
                    onChange={onToggleAutoMatchDifficulty}
                    ariaLabel="自动匹配当前棋力"
                  />
                </div>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {AI_DIFFICULTY_PROFILES.map((profile) => {
                  const active = difficulty === profile.id;
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onSelectDifficulty(profile.id)}
                      className={`min-h-[50px] py-2 px-1 rounded-xl text-center cursor-pointer transition-colors ${
                        active ? 'xq-option-selected font-semibold' : 'xq-btn-secondary'
                      }`}
                    >
                      <div className="text-[13px] leading-tight whitespace-nowrap">{profile.name}</div>
                      <div
                        className={`text-[11px] mt-0.5 tabular-nums whitespace-nowrap ${
                          active ? 'opacity-90' : 'xq-text-muted'
                        }`}
                      >
                        {profile.rankHint}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        <div>
          <div className="text-xs font-semibold xq-text-secondary mb-2">让子</div>
          <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
            {(
              [
                ['none', '分先'],
                ['yield-first', '让先'],
                ['left-horse', '让左马'],
                ['double-horse', '让双马'],
              ] as [HandicapMode, string][]
            ).map(([id, lbl]) => (
              <button
                key={id}
                type="button"
                aria-pressed={handicap === id}
                onClick={() => onSelectHandicap(id)}
                className={`min-h-[44px] rounded-xl text-[13px] whitespace-nowrap cursor-pointer ${
                  handicap === id ? 'xq-option-selected font-semibold' : 'xq-btn-secondary font-medium'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-xs font-semibold xq-text-secondary mb-2">棋钟</div>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(clockPresetLabels) as ClockPresetId[]).map((cid) => (
              <button
                key={cid}
                type="button"
                aria-pressed={clockPreset === cid}
                onClick={() => onSelectClockPreset(cid)}
                className={`min-h-[44px] rounded-xl text-[13px] whitespace-nowrap cursor-pointer ${
                  clockPreset === cid ? 'xq-option-selected font-semibold' : 'xq-btn-secondary font-medium'
                }`}
              >
                {clockPresetLabels[cid].label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={onApplyAndStart}
          className="w-full min-h-[46px] rounded-xl xq-btn-primary text-sm font-semibold cursor-pointer mt-1 whitespace-nowrap"
        >
          开始新局
        </button>
      </div>
    </BottomSheetModal>
  );
};
