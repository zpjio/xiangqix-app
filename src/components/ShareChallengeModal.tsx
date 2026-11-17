import React, { useEffect, useState } from 'react';
import { Check, Copy, ImageDown, Link2, QrCode } from 'lucide-react';
import QRCode from 'qrcode';
import { BoardMaterial } from '../types/xiangqi';
import { shareOrDownloadDuelPoster } from '../utils/shareCardCanvas';
import { buildDuelCommandText } from '../utils/shareProtocol';
import { BoardMatrix } from '../utils/xiangqiRules';
import { BottomSheetModal } from './ui/BottomSheetModal';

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
  allowMysteryToggle?: boolean;
  defaultMode?: 'duel' | 'mystery';
  hintIdea?: string;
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
  allowMysteryToggle = false,
  defaultMode = 'duel',
  hintIdea,
  onClose,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedMode, setCopiedMode] = useState<'cmd' | 'url' | 'desktop' | 'err' | null>(null);
  const [exportingPoster, setExportingPoster] = useState(false);
  const [shareMode, setShareMode] = useState<'duel' | 'mystery'>(defaultMode);
  const copyTimerRef = React.useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      setShareMode(defaultMode);
      setCopiedMode(null);
    } else if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [open, defaultMode]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const isMystery = shareMode === 'mystery';

  const shareInfo = React.useMemo(() => {
    if (!open) {
      return { commandText: '', url: '', desktopShareUrl: '', token: '' };
    }
    return buildDuelCommandText({
      fen,
      movesIccs: isMystery ? [] : movesIccs,
      flipped,
      title,
      redName,
      blackName,
      mode: shareMode,
      hintIdea: isMystery ? hintIdea : undefined,
    });
  }, [open, fen, movesIccs, flipped, title, redName, blackName, shareMode, isMystery, hintIdea]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    QRCode.toDataURL(isMystery ? shareInfo.url : shareInfo.desktopShareUrl || shareInfo.url, {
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
  }, [open, isMystery, shareInfo.url, shareInfo.desktopShareUrl]);

  const handleCopy = async (text: string, mode: 'cmd' | 'url' | 'desktop') => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedMode(null);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      setCopiedMode('err');
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedMode(null);
        copyTimerRef.current = null;
      }, 2500);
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
        qrUrl: isMystery ? shareInfo.url : shareInfo.desktopShareUrl || shareInfo.url,
        rankLabel,
        mystery: isMystery,
        hintIdea,
      });
    } finally {
      setExportingPoster(false);
    }
  };

  return (
    <BottomSheetModal
      open={open}
      onClose={onClose}
      title={isMystery ? '悬念残局自测卡' : '跨端直链与扫码分享'}
      closeLabel="关闭分享窗口"
      titleIcon={<QrCode className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />}
    >
      <div className="flex flex-col gap-4">
        {allowMysteryToggle && (
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl xq-elevated">
            <button
              type="button"
              onClick={() => setShareMode('mystery')}
              className={`min-h-[44px] px-2 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                isMystery ? 'xq-btn-primary font-semibold' : 'xq-text-secondary'
              }`}
            >
              <span className="sm:hidden">悬念卡（藏答案）</span>
              <span className="hidden sm:inline">悬念残局卡（隐藏答案）</span>
            </button>
            <button
              type="button"
              onClick={() => setShareMode('duel')}
              className={`min-h-[44px] px-2 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                !isMystery ? 'xq-btn-primary font-semibold' : 'xq-text-secondary'
              }`}
            >
              跨端拆棋分享
            </button>
          </div>
        )}

        <div className="flex flex-col items-center gap-2 p-4 rounded-2xl xq-surface">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={isMystery ? '悬念残局二维码' : '局面分享二维码'}
              className="w-40 h-40 sm:w-44 sm:h-44 rounded-xl border"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            />
          ) : (
            <div className="w-40 h-40 sm:w-44 sm:h-44 rounded-xl xq-elevated flex items-center justify-center text-xs xq-text-muted">
              二维码生成中…
            </div>
          )}
          <div className="text-xs font-serif-sc font-semibold xq-text-primary text-center">
            {isMystery ? `${title} · 红先几步能绝杀？` : title}
          </div>
          <div className="text-[11px] xq-text-muted text-center">
            {isMystery
              ? '扫码后直接进入独立残局自测，隐藏参考着法，破局后方可揭晓'
              : '兼容桌面版 #share= 协议与移动端扫码，即点即入「拆棋复盘」'}
          </div>
        </div>

        <div className="p-3 rounded-xl xq-surface text-xs xq-text-secondary break-all leading-relaxed select-all">
          {shareInfo.commandText}
        </div>

        {copiedMode === 'err' && (
          <div className="text-[11px]" style={{ color: 'var(--xq-accent-crimson)' }}>
            当前环境限制自动剪贴板写入，请长按或全选上方口令文本手动复制
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => handleCopy(shareInfo.commandText, 'cmd')}
            className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {copiedMode === 'cmd' ? <Check className="w-4 h-4" style={{ color: 'var(--xq-accent-jade)' }} /> : <Copy className="w-4 h-4" />}
            <span>{copiedMode === 'cmd' ? '口令已复制' : isMystery ? '复制自测口令' : '复制分享口令'}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              handleCopy(
                isMystery ? shareInfo.url : shareInfo.desktopShareUrl || shareInfo.url,
                'desktop'
              )
            }
            className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {copiedMode === 'desktop' ? <Check className="w-4 h-4" style={{ color: 'var(--xq-accent-jade)' }} /> : <Link2 className="w-4 h-4" />}
            <span>
              {copiedMode === 'desktop'
                ? '直链已复制'
                : isMystery
                ? '复制自测链接'
                : '复制 #share= 直链'}
            </span>
          </button>
        </div>

        <button
          type="button"
          disabled={exportingPoster}
          onClick={handleExportPoster}
          className="w-full min-h-[46px] px-4 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
        >
          <ImageDown className="w-4 h-4" />
          <span>
            {exportingPoster
              ? '正在合成海报…'
              : isMystery
              ? '生成悬念残局自测海报'
              : '生成带二维码局面海报'}
          </span>
        </button>
      </div>
    </BottomSheetModal>
  );
};
