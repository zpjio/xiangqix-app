import React, { useMemo, useState } from 'react';
import { Check, FileText, Link2, Monitor, Share2 } from 'lucide-react';
import { buildDesktopShareUrl, DuelSharePayload } from '../utils/shareProtocol';
import { BottomSheetModal } from './ui/BottomSheetModal';

export interface DesktopHandoffPayload {
  title: string;
  baseFen: string;
  currentFen: string;
  movesIccs: string[];
  currentPly: number;
  flipped?: boolean;
  redName?: string;
  blackName?: string;
  branchCount: number;
  annotationCount: number;
  pgnText: string;
}

interface DesktopHandoffModalProps {
  open: boolean;
  payload: DesktopHandoffPayload | null;
  onClose: () => void;
}

export const DesktopHandoffModal: React.FC<DesktopHandoffModalProps> = ({
  open,
  payload,
  onClose,
}) => {
  const [copiedKey, setCopiedKey] = useState<'link' | 'pgn' | null>(null);

  const desktopUrl = useMemo(() => {
    if (!payload) return '';
    const sharePayload: DuelSharePayload = {
      fen: payload.baseFen,
      movesIccs: payload.movesIccs,
      currentPly: payload.currentPly,
      flipped: payload.flipped,
      title: payload.title,
      redName: payload.redName || '红方',
      blackName: payload.blackName || '黑方',
      mode: 'duel',
    };
    return buildDesktopShareUrl(sharePayload);
  }, [payload]);

  const handleCopy = async (kind: 'link' | 'pgn', text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedKey(kind);
    window.setTimeout(() => setCopiedKey((prev) => (prev === kind ? null : prev)), 2200);
  };

  if (!payload) return null;

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <BottomSheetModal
      open={open}
      onClose={onClose}
      title="电脑续拆"
      titleIcon={<Monitor className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />}
      maxWidthClass="sm:max-w-md"
    >
      <div className="space-y-3.5">
        {/* 当前棋局单行摘要 */}
        <div
          className="rounded-xl border xq-surface px-3.5 py-3"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <div className="truncate text-sm font-semibold xq-text-primary">{payload.title}</div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs xq-text-secondary font-mono-tabular">
            <span>
              第 {payload.currentPly}/{payload.movesIccs.length} 手
            </span>
            {payload.branchCount > 0 && (
              <>
                <span className="opacity-40" aria-hidden="true">·</span>
                <span>{payload.branchCount} 条分支</span>
              </>
            )}
            {payload.annotationCount > 0 && (
              <>
                <span className="opacity-40" aria-hidden="true">·</span>
                <span>{payload.annotationCount} 条批注</span>
              </>
            )}
          </div>
        </div>

        {/* 核心双操作：复制续拆链接（主） + 复制棋谱（副） */}
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => handleCopy('link', desktopUrl)}
            className="w-full min-h-[46px] px-4 rounded-xl text-sm font-semibold xq-btn-primary transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
          >
            {copiedKey === 'link' ? <Check className="w-4 h-4 shrink-0" /> : <Link2 className="w-4 h-4 shrink-0" />}
            <span>{copiedKey === 'link' ? '已复制，在电脑浏览器打开即可' : '复制续拆链接'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleCopy('pgn', payload.pgnText)}
            className="w-full min-h-[44px] px-4 rounded-xl xq-btn-secondary transition-colors inline-flex items-center justify-center gap-2 text-[13px] font-medium whitespace-nowrap cursor-pointer"
          >
            {copiedKey === 'pgn' ? (
              <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
            ) : (
              <FileText className="w-4 h-4 shrink-0 xq-text-secondary" />
            )}
            <span>{copiedKey === 'pgn' ? '已复制棋谱' : '复制棋谱'}</span>
          </button>

          {canNativeShare && (
            <button
              type="button"
              onClick={() => {
                navigator
                  .share({
                    title: payload.title,
                    text: `${payload.title}（第 ${payload.currentPly}/${payload.movesIccs.length} 手）`,
                    url: desktopUrl,
                  })
                  .catch(() => {});
              }}
              className="w-full min-h-[40px] rounded-xl text-xs font-medium xq-text-secondary hover:text-[var(--xq-text-primary)] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0" />
              <span>系统分享</span>
            </button>
          )}
        </div>
      </div>
    </BottomSheetModal>
  );
};
