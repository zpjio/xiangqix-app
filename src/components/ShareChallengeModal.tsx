import React, { useEffect, useState } from 'react';
import { Check, Copy, ImageDown, Link2, QrCode, X } from 'lucide-react';
import QRCode from 'qrcode';
import { BoardMaterial } from '../types/xiangqi';
import { shareOrDownloadDuelPoster } from '../utils/shareCardCanvas';
import { buildDuelCommandText } from '../utils/shareProtocol';
import { BoardMatrix } from '../utils/xiangqiRules';

interface ShareChallengeModalProps {
  open: boolean;
  title: string;
  subtitle: string;
  fen: string;
  movesIccs: string[];
  redName?: string;
  blackName?: string;
  board: BoardMatrix;
  flipped?: boolean;
  boardMaterial: BoardMaterial;
  rankLabel?: string;
  onClose: () => void;
}

export const ShareChallengeModal: React.FC<ShareChallengeModalProps> = ({
  open,
  title,
  subtitle,
  fen,
  movesIccs,
  redName,
  blackName,
  board,
  flipped = false,
  boardMaterial,
  rankLabel,
  onClose,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedMode, setCopiedMode] = useState<'cmd' | 'url' | null>(null);
  const [exportingPoster, setExportingPoster] = useState(false);

  const shareInfo = React.useMemo(
    () =>
      buildDuelCommandText({
        fen,
        movesIccs,
        title,
        redName,
        blackName,
      }),
    [fen, movesIccs, title, redName, blackName]
  );

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    QRCode.toDataURL(shareInfo.url, {
      width: 240,
      margin: 2,
      color: { dark: '#2D2821', light: '#FAF6EE' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, shareInfo.url]);

  if (!open) return null;

  const handleCopy = async (text: string, mode: 'cmd' | 'url') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode(null), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleExportPoster = async () => {
    if (exportingPoster) return;
    setExportingPoster(true);
    try {
      await shareOrDownloadDuelPoster({
        title,
        subtitle,
        board,
        flipped,
        boardMaterial,
        qrUrl: shareInfo.url,
        rankLabel,
      });
    } finally {
      setExportingPoster(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ backgroundColor: 'var(--xq-bg-backdrop)' }}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border p-5 shadow-2xl max-h-[88vh] overflow-y-auto xq-elevated flex flex-col gap-4"
        style={{ borderColor: 'var(--xq-border-strong)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full mx-auto sm:hidden" style={{ backgroundColor: 'var(--xq-border-strong)' }} />
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <QrCode className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
            <h3 className="text-base font-bold font-serif-sc xq-text-primary truncate">残局口令与扫码约战</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭约战窗口"
            className="min-w-[40px] min-h-[40px] rounded-xl xq-btn-secondary flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-2 p-4 rounded-2xl border xq-surface" style={{ borderColor: 'var(--xq-border-subtle)' }}>
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="约战二维码"
              className="w-44 h-44 rounded-xl border"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            />
          ) : (
            <div className="w-44 h-44 rounded-xl border flex items-center justify-center text-xs xq-text-muted">
              二维码生成中…
            </div>
          )}
          <div className="text-xs font-serif-sc font-semibold xq-text-primary text-center">{title}</div>
          <div className="text-[11px] xq-text-muted text-center">好友手机扫码即可直接载入当前局面并拆招演练</div>
        </div>

        <div className="p-3 rounded-xl border xq-surface text-xs xq-text-secondary break-all leading-relaxed" style={{ borderColor: 'var(--xq-border-subtle)' }}>
          {shareInfo.commandText}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => handleCopy(shareInfo.commandText, 'cmd')}
            className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {copiedMode === 'cmd' ? <Check className="w-4 h-4" style={{ color: 'var(--xq-accent-jade)' }} /> : <Copy className="w-4 h-4" />}
            <span>{copiedMode === 'cmd' ? '口令已复制' : '复制约战口令'}</span>
          </button>
          <button
            type="button"
            onClick={() => handleCopy(shareInfo.url, 'url')}
            className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {copiedMode === 'url' ? <Check className="w-4 h-4" style={{ color: 'var(--xq-accent-jade)' }} /> : <Link2 className="w-4 h-4" />}
            <span>{copiedMode === 'url' ? '链接已复制' : '复制直达链接'}</span>
          </button>
        </div>

        <button
          type="button"
          disabled={exportingPoster}
          onClick={handleExportPoster}
          className="w-full min-h-[46px] px-4 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <ImageDown className="w-4 h-4" />
          <span>{exportingPoster ? '正在合成约战海报…' : '生成带二维码约战海报图'}</span>
        </button>
      </div>
    </div>
  );
};
