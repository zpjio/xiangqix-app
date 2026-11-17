import React from 'react';
import { ArrowRight, Compass, GraduationCap, ShieldCheck, Swords } from 'lucide-react';
import { BottomSheetModal } from './ui/BottomSheetModal';

export type NewcomerTriageChoice = 'zero-base' | 'escort-play' | 'veteran';

interface NewcomerTriageModalProps {
  open: boolean;
  onSelect: (choice: NewcomerTriageChoice) => void;
  onClose: () => void;
}

export const NewcomerTriageModal: React.FC<NewcomerTriageModalProps> = ({ open, onSelect, onClose }) => {
  return (
    <BottomSheetModal
      open={open}
      onClose={onClose}
      title="欢迎来到象棋X · 请问您目前的棋力是？"
      titleIcon={<Compass className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />}
      closeLabel="先随便看看"
      maxWidthClass="sm:max-w-lg"
    >
      <div className="flex flex-col gap-3">
        <p className="text-xs xq-text-secondary leading-relaxed">
          选一档最符合您的状态，立刻为您匹配最舒服的起步棋局，之后可随时自由切换。
        </p>

        <div className="flex flex-col divide-y rounded-2xl xq-surface overflow-hidden" style={{ borderColor: 'var(--xq-border-subtle)' }}>
          <button
            type="button"
            onClick={() => onSelect('zero-base')}
            className="w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--xq-bg-hover)] transition-colors min-h-[64px]"
          >
            <div className="flex items-start gap-3 min-w-0">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                style={{ backgroundColor: 'var(--xq-btn-primary-bg)', color: 'var(--xq-btn-primary-text)' }}
              >
                <GraduationCap className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold font-serif-sc xq-text-primary flex items-center flex-wrap gap-x-2 gap-y-0.5">
                  <span>完全零基础 · 没下过象棋</span>
                  <span className="text-[11px] font-sans font-semibold" style={{ color: 'var(--xq-accent-gold)' }}>
                    推荐入门
                  </span>
                </div>
                <div className="text-xs xq-text-secondary mt-0.5 leading-relaxed">
                  3 分钟通关 12 节互动微课，直接掌握走法、绝杀与实战救命术
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 shrink-0 xq-text-muted" />
          </button>

          <button
            type="button"
            onClick={() => onSelect('escort-play')}
            className="w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--xq-bg-hover)] transition-colors min-h-[64px]"
          >
            <div className="flex items-start gap-3 min-w-0">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                style={{ backgroundColor: 'var(--xq-btn-engine-bg)', color: 'var(--xq-btn-engine-text)' }}
              >
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold font-serif-sc xq-text-primary">
                  会走子 · 但常莫名丢大子
                </div>
                <div className="text-xs xq-text-secondary mt-0.5 leading-relaxed">
                  开启护航首战（电脑让双马 + 丢子预警 + 大子防白送弹窗拦截）
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 shrink-0 xq-text-muted" />
          </button>

          <button
            type="button"
            onClick={() => onSelect('veteran')}
            className="w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--xq-bg-hover)] transition-colors min-h-[64px]"
          >
            <div className="flex items-start gap-3 min-w-0">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 xq-btn-secondary"
              >
                <Swords className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold font-serif-sc xq-text-primary">
                  老棋手 · 直接开始自由对弈
                </div>
                <div className="text-xs xq-text-secondary mt-0.5 leading-relaxed">
                  标准分先直面多档本地 AI、拆解古谱残局或自由摆盘分析
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 shrink-0 xq-text-muted" />
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] rounded-xl text-xs font-medium xq-text-muted hover:text-[var(--xq-text-primary)] cursor-pointer"
        >
          先随便看看，暂不选择
        </button>
      </div>
    </BottomSheetModal>
  );
};
