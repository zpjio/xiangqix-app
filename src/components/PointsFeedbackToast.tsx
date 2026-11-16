import React from 'react';
import { Coins, Sparkles } from 'lucide-react';

export interface PointsToastPayload {
  id: number;
  kind: 'earn' | 'spend' | 'quota';
  title: string;
  deltaText: string;
}

interface PointsFeedbackToastProps {
  toast: PointsToastPayload | null;
}

export const PointsFeedbackToast: React.FC<PointsFeedbackToastProps> = ({ toast }) => {
  if (!toast) return null;

  const accentColor =
    toast.kind === 'earn'
      ? 'var(--xq-accent-jade)'
      : toast.kind === 'spend'
      ? 'var(--xq-eval-red)'
      : 'var(--xq-accent-gold)';

  return (
    <div
      aria-live="polite"
      className="fixed inset-x-0 top-[calc(3.2rem+env(safe-area-inset-top,0px))] z-50 flex justify-center px-3 pointer-events-none"
    >
      <div
        key={toast.id}
        className="max-w-[92vw] px-3.5 py-2 rounded-xl border shadow-lg backdrop-blur-md xq-elevated flex items-center gap-2 text-xs animate-toast-in"
        style={{ borderColor: accentColor }}
      >
        {toast.kind === 'earn' ? (
          <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: accentColor }} />
        ) : (
          <Coins className="w-3.5 h-3.5 shrink-0" style={{ color: accentColor }} />
        )}
        <span className="font-medium xq-text-primary truncate">{toast.title}</span>
        <span className="font-mono-tabular font-bold shrink-0 whitespace-nowrap" style={{ color: accentColor }}>
          {toast.deltaText}
        </span>
      </div>
    </div>
  );
};
