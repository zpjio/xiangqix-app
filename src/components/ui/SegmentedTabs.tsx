import React from 'react';

export interface SegmentedTabItem<T extends string> {
  id: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
}

interface SegmentedTabsProps<T extends string> {
  items: SegmentedTabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  fullWidth?: boolean;
  size?: 'sm' | 'md';
}

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  fullWidth = false,
  size = 'md',
}: SegmentedTabsProps<T>) {
  const btnHeight =
    size === 'sm'
      ? `min-h-[40px] sm:min-h-[34px] ${fullWidth ? 'px-1.5 sm:px-2.5' : 'px-2.5'} text-xs`
      : `min-h-[44px] sm:min-h-[38px] ${fullWidth ? 'px-2 sm:px-3' : 'px-3'} text-[13px]`;

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`${
        fullWidth
          ? 'grid w-full min-w-0'
          : 'inline-flex min-w-0 max-w-full overflow-x-auto no-scrollbar'
      } p-1 rounded-xl border gap-1`}
      style={{
        backgroundColor: 'var(--xq-bg-canvas)',
        borderColor: 'var(--xq-border-subtle)',
        gridTemplateColumns: fullWidth ? `repeat(${items.length}, minmax(0, 1fr))` : undefined,
      }}
    >
      {items.map((item) => {
        const active = value === item.id;
        return (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`${btnHeight} rounded-[8px] font-medium whitespace-nowrap ${
              fullWidth ? 'min-w-0' : 'shrink-0'
            } flex items-center justify-center gap-1 sm:gap-1.5 cursor-pointer transition-[background-color,color,transform,box-shadow] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] ${
              active
                ? 'xq-elevated font-semibold xq-text-primary'
                : 'xq-text-muted hover:text-[var(--xq-text-primary)]'
            }`}
            style={active ? { boxShadow: 'var(--xq-shadow-segment)' } : undefined}
          >
            {item.icon}
            <span className={fullWidth ? 'truncate' : ''}>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
