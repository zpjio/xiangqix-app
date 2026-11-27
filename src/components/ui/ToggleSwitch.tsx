import React from 'react';

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
  id?: string;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  ariaLabel,
  disabled = false,
  id,
}) => {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-[26px] w-[46px] shrink-0 items-center rounded-full border transition-colors duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
      style={{
        backgroundColor: checked ? 'var(--xq-accent-primary)' : 'var(--xq-bg-hover)',
        borderColor: checked ? 'var(--xq-accent-primary)' : 'var(--xq-border-strong)',
      }}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none inline-block h-[20px] w-[20px] rounded-full shadow-xs transition-transform duration-150 ease-out"
        style={{
          backgroundColor: checked ? 'var(--xq-btn-primary-text)' : 'var(--xq-text-secondary)',
          transform: checked ? 'translateX(22px)' : 'translateX(2px)',
        }}
      />
    </button>
  );
};

interface SwitchRowProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  trailing?: React.ReactNode;
  footer?: React.ReactNode;
}

export const SwitchRow: React.FC<SwitchRowProps> = ({
  label,
  description,
  checked,
  onChange,
  disabled = false,
  trailing,
  footer,
}) => {
  return (
    <div className="px-3.5 py-3 min-h-[52px] flex flex-col justify-center">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(!checked)}
          className="min-w-0 flex-1 text-left cursor-pointer disabled:cursor-not-allowed"
        >
          <div className="text-[13.5px] font-medium xq-text-primary leading-snug">{label}</div>
          {description && (
            <div className="text-[11.5px] xq-text-muted mt-0.5 leading-snug">{description}</div>
          )}
        </button>
        <div className="flex items-center gap-2 shrink-0">
          {trailing}
          <ToggleSwitch
            checked={checked}
            onChange={onChange}
            ariaLabel={label}
            disabled={disabled}
          />
        </div>
      </div>
      {footer}
    </div>
  );
};
