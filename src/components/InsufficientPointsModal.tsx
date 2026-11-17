import React from 'react';
import { ArrowRight, BookMarked, CalendarCheck2, Coins, Trophy, Wallet } from 'lucide-react';
import { MobileTab, PointsWalletState } from '../types/xiangqi';
import { FEATURE_DISPLAY_META, getNextCheckInReward, QuotaFeatureId } from '../utils/pointsLedger';
import { BottomSheetModal } from './ui/BottomSheetModal';

interface InsufficientPointsModalProps {
  open: boolean;
  feature: QuotaFeatureId | null;
  wallet: PointsWalletState;
  onClose: () => void;
  onQuickCheckIn: () => { awarded: number; consecutiveDays: number; alreadyCheckedIn: boolean };
  onNavigateTab: (tab: MobileTab) => void;
  onOpenChallengeShortcut?: (target: 'daily' | 'mistakes') => void;
  onOpenWallet: () => void;
}

export const InsufficientPointsModal: React.FC<InsufficientPointsModalProps> = ({
  open,
  feature,
  wallet,
  onClose,
  onQuickCheckIn,
  onNavigateTab,
  onOpenChallengeShortcut,
  onOpenWallet,
}) => {
  if (!open || !feature) return null;

  const meta = FEATURE_DISPLAY_META[feature];
  const checkInPreview = getNextCheckInReward(wallet);
  const gap = Math.max(0, meta.cost - wallet.balance);

  return (
    <BottomSheetModal
      open={open}
      onClose={onClose}
      title="今日免费额度已用尽"
      titleIcon={<Coins className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />}
      closeLabel="关闭积分补给引导"
      maxWidthClass="sm:max-w-md"
    >
      <div className="flex flex-col gap-3.5">
        <div
          className="p-3.5 rounded-2xl xq-surface border flex items-center justify-between gap-3"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <div className="min-w-0">
            <div className="text-xs font-semibold xq-text-primary">
              使用「{meta.name}」需 <span className="font-mono-tabular">{meta.cost}</span> 积分
            </div>
            <div className="text-[11px] xq-text-secondary mt-0.5">
              还差 <span className="font-mono-tabular font-semibold" style={{ color: 'var(--xq-eval-red)' }}>{gap}</span> 积分 · 明日 00:00 将自动重置今日 {meta.dailyFree} {meta.unitLabel}免费额度
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[10px] xq-text-muted">当前余额</div>
            <div className="text-lg font-bold font-mono-tabular" style={{ color: 'var(--xq-accent-gold)' }}>
              {wallet.balance}
            </div>
          </div>
        </div>

        <div className="text-xs xq-text-secondary leading-relaxed px-0.5">
          正常走棋对弈、丢子预警、新手微课与棋社作业仍可畅玩。您可通过以下方式快速补领积分：
        </div>

        <div
          className="rounded-2xl xq-surface border divide-y overflow-hidden"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          {/* 1. 每日签到快捷通道 */}
          <button
            type="button"
            disabled={checkInPreview.alreadyCheckedIn}
            onClick={() => {
              const res = onQuickCheckIn();
              if (res.awarded > 0 && wallet.balance + res.awarded >= meta.cost) {
                onClose();
              }
            }}
            className="w-full px-3.5 py-3 text-left flex items-center justify-between gap-3 min-h-[56px] cursor-pointer hover:bg-[var(--xq-bg-hover)] transition-colors disabled:opacity-55 disabled:cursor-default"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--xq-bg-elevated)', color: 'var(--xq-accent-jade)' }}
              >
                <CalendarCheck2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold xq-text-primary">
                  {checkInPreview.alreadyCheckedIn ? '今日已完成签到' : `立即每日签到（第 ${checkInPreview.nextCycleDay} 天）`}
                </div>
                <div className="text-[11px] xq-text-muted mt-0.5">
                  {checkInPreview.alreadyCheckedIn ? '明日签到可继续累计连签台阶' : '一键即刻入账，连签第 7 天得 +40 分'}
                </div>
              </div>
            </div>
            <span
              className="text-xs font-mono-tabular font-bold shrink-0 whitespace-nowrap"
              style={{ color: checkInPreview.alreadyCheckedIn ? 'var(--xq-text-muted)' : 'var(--xq-accent-jade)' }}
            >
              {checkInPreview.alreadyCheckedIn ? '已领' : `+${checkInPreview.rewardAmount}`}
            </span>
          </button>

          {/* 2. 每日一局 / 古谱闯关 */}
          <button
            type="button"
            onClick={() => {
              onClose();
              if (onOpenChallengeShortcut) onOpenChallengeShortcut('daily');
              else onNavigateTab('challenge');
            }}
            className="w-full px-3.5 py-3 text-left flex items-center justify-between gap-3 min-h-[56px] cursor-pointer hover:bg-[var(--xq-bg-hover)] transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--xq-bg-elevated)', color: 'var(--xq-accent-gold)' }}
              >
                <Trophy className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold xq-text-primary">攻克「每日一局」或特训闯关</div>
                <div className="text-[11px] xq-text-muted mt-0.5">每日一局 +25 · 首破古谱/杀法/残局 +15~30</div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 shrink-0 xq-text-muted" />
          </button>

          {/* 3. 错题本巩固 / 对弈完赛 */}
          <button
            type="button"
            onClick={() => {
              onClose();
              if (onOpenChallengeShortcut) onOpenChallengeShortcut('mistakes');
              else onNavigateTab('challenge');
            }}
            className="w-full px-3.5 py-3 text-left flex items-center justify-between gap-3 min-h-[56px] cursor-pointer hover:bg-[var(--xq-bg-hover)] transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--xq-bg-elevated)', color: 'var(--xq-eval-red)' }}
              >
                <BookMarked className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold xq-text-primary">错题本巩固（永久免费）或下满 10 手完赛</div>
                <div className="text-[11px] xq-text-muted mt-0.5">错题巩固 +10 · 每日完赛 +15</div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 shrink-0 xq-text-muted" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenWallet();
            }}
            className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Wallet className="w-3.5 h-3.5 shrink-0" />
            <span>打开积分钱包</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-3 rounded-xl xq-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            继续正常下棋
          </button>
        </div>
      </div>
    </BottomSheetModal>
  );
};
