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
      ? 'min-h-[40px] sm:min-h-[34px] px-2.5 text-xs'
      : 'min-h-[44px] sm:min-h-[38px] px-3 text-xs';

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`${fullWidth ? 'grid' : 'inline-flex max-w-full overflow-x-auto no-scrollbar'} p-0.5 sm:p-1 rounded-xl border gap-0.5`}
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
            className={`${btnHeight} rounded-lg font-medium whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 cursor-pointer transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] ${
              active ? 'xq-elevated font-semibold shadow-xs xq-text-primary' : 'xq-text-secondary hover:text-[var(--xq-text-primary)]'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
