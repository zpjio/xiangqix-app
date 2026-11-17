import React from 'react';
import { ChevronLeft } from 'lucide-react';

export interface BoardStageHeaderProps {
  backLabel: string;
  onBack: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  leftExtra?: React.ReactNode;
  rightSlot?: React.ReactNode;
  className?: string;
}

/**
 * 统一棋盘舞台 Layer 1 顶栏（44px 触控区 · 左返回/辅动作 · 右纯文本标题或模式切换）
 */
export const BoardStageHeader: React.FC<BoardStageHeaderProps> = ({
  backLabel,
  onBack,
  title,
  subtitle,
  leftExtra,
  rightSlot,
  className = '',
}) => {
  return (
    <div className={`xq-board-stage flex items-center justify-between gap-2 ${className}`}>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          <ChevronLeft className="w-4 h-4 shrink-0" />
          <span>{backLabel}</span>
        </button>
        {leftExtra}
      </div>

      {rightSlot ? (
        <div className="min-w-0 flex-1 flex justify-end overflow-x-auto no-scrollbar">{rightSlot}</div>
      ) : (
        (title || subtitle) && (
          <div className="text-right min-w-0 flex-1">
            {title && (
              <div className="font-serif-sc font-bold text-sm xq-text-primary truncate">{title}</div>
            )}
            {subtitle && (
              <div className="text-[11px] xq-text-muted font-mono-tabular truncate">{subtitle}</div>
            )}
          </div>
        )
      )}
    </div>
  );
};

export interface BoardActionItem {
  key: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  variant?: 'secondary' | 'primary' | 'accent' | 'engine';
  ariaLabel?: string;
  title?: string;
  colSpan?: 1 | 2;
}

interface BoardActionDockProps {
  items: BoardActionItem[];
  columns?: 2 | 3 | 4;
  className?: string;
}

/**
 * 统一棋盘舞台 Layer 4 拇指操作坞（44px 触控区 · 左→右固定心智顺序：撤回 → 重置 → 辅助 → 主推进）
 */
export const BoardActionDock: React.FC<BoardActionDockProps> = ({
  items,
  columns,
  className = '',
}) => {
  const effectiveCols = columns ?? (items.length <= 2 ? 2 : items.length === 3 ? 3 : 4);
  const gridClass =
    effectiveCols === 2
      ? 'grid-cols-2'
      : effectiveCols === 3
      ? 'grid-cols-3'
      : 'grid-cols-4';

  const variantClass = (variant: BoardActionItem['variant']) => {
    if (variant === 'primary') return 'xq-btn-primary font-semibold';
    if (variant === 'accent') return 'xq-btn-accent font-semibold';
    if (variant === 'engine') return 'xq-btn-engine-on font-semibold';
    return 'xq-btn-secondary font-medium';
  };

  return (
    <div className={`xq-board-stage grid ${gridClass} gap-1.5 sm:gap-2 ${className}`}>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          disabled={item.disabled}
          onClick={item.onClick}
          aria-label={item.ariaLabel}
          title={item.title}
          className={`min-h-[44px] px-1.5 sm:px-2.5 rounded-xl text-[11px] sm:text-xs flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap ${variantClass(
            item.variant
          )} ${item.colSpan === 2 ? 'col-span-2' : ''}`}
        >
          {item.icon}
          <span className="truncate">{item.label}</span>
        </button>
      ))}
    </div>
  );
};
