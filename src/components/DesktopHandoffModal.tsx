import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, FileCode2, Link2, Monitor, QrCode, Share2 } from 'lucide-react';
import QRCode from 'qrcode';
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
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<'link' | 'pgn' | 'fen' | null>(null);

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

  useEffect(() => {
    if (!open || !desktopUrl) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(desktopUrl, {
      width: 240,
      margin: 2,
      color: {
        dark: '#1C1915',
        light: '#FAF6EE',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, desktopUrl]);

  const handleCopy = async (kind: 'link' | 'pgn' | 'fen', text: string) => {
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

  return (
    <BottomSheetModal
      open={open}
      onClose={onClose}
      title="传桌面深拆"
      subtitle="无损打包当前局面、主变着法、分支变着与批注"
      titleIcon={<Monitor className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />}
      maxWidthClass="sm:max-w-lg"
    >
      <div className="space-y-4">
        {/* 打包清单 */}
        <div
          className="rounded-xl border xq-surface px-3.5 py-3"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-medium xq-text-muted">已打包分析现场</div>
              <div className="truncate text-[14px] font-bold xq-text-primary mt-0.5">{payload.title}</div>
            </div>
            <Monitor className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
          </div>
          <div
            className="mt-2 pt-2 border-t flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] xq-text-secondary font-mono-tabular"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <span>
              第 {payload.currentPly}/{payload.movesIccs.length} 手
            </span>
            <span className="opacity-40">·</span>
            <span>{payload.branchCount} 条分支变着</span>
            <span className="opacity-40">·</span>
            <span>{payload.annotationCount} 条批注</span>
          </div>
        </div>

        {/* 桌面扫码直达 */}
        <div
          className="rounded-xl border xq-elevated p-4 flex flex-col sm:flex-row items-center gap-4"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <div
            className="w-[144px] h-[144px] shrink-0 rounded-xl border bg-[#FAF6EE] flex items-center justify-center overflow-hidden"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            {qrDataUrl ? (
              <img src={qrDataUrl} alt="传桌面二维码" className="w-full h-full object-contain" />
            ) : (
              <QrCode className="w-10 h-10 text-[#6F6354] opacity-50" />
            )}
          </div>
          <div className="flex-1 min-w-0 text-center sm:text-left">
            <div className="text-[13.5px] font-bold xq-text-primary">电脑打开直链，无缝续拆</div>
            <p className="text-[12px] xq-text-muted leading-relaxed mt-1">
              兼容象棋X桌面端及网页端 <code className="font-mono text-[11px] xq-text-secondary">#share=</code> 协议，扫码或发至文件传输助手即可在电脑端强引擎继续深拆。
            </p>
            <button
              type="button"
              onClick={() => handleCopy('link', desktopUrl)}
              className="mt-3 w-full sm:w-auto min-h-[44px] px-4 rounded-xl text-[13px] font-bold xq-btn-primary transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {copiedKey === 'link' ? <Check className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
              {copiedKey === 'link' ? '已复制桌面直链' : '复制桌面直链 (#share=)'}
            </button>
          </div>
        </div>

        {/* 专业棋谱数据一键复制 */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => handleCopy('pgn', payload.pgnText)}
            className="min-h-[48px] px-3 rounded-xl xq-btn-secondary transition-colors flex items-center justify-center gap-1.5 text-[12.5px] font-semibold whitespace-nowrap cursor-pointer"
          >
            {copiedKey === 'pgn' ? (
              <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
            ) : (
              <FileCode2 className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
            )}
            <span>{copiedKey === 'pgn' ? '已复制完整 PGN' : '复制含分支 PGN'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleCopy('fen', payload.currentFen)}
            className="min-h-[48px] px-3 rounded-xl xq-btn-secondary transition-colors flex items-center justify-center gap-1.5 text-[12.5px] font-semibold whitespace-nowrap cursor-pointer"
          >
            {copiedKey === 'fen' ? (
              <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
            ) : (
              <Copy className="w-4 h-4 shrink-0 xq-text-secondary" />
            )}
            <span>{copiedKey === 'fen' ? '已复制当前 FEN' : '复制当前 FEN'}</span>
          </button>
        </div>

        {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
          <button
            type="button"
            onClick={() => {
              navigator
                .share({
                  title: `象棋X 棋谱 · ${payload.title}`,
                  text: `【象棋X】${payload.title}（${payload.movesIccs.length}手/${payload.branchCount}分支）`,
                  url: desktopUrl,
                })
                .catch(() => {});
            }}
            className="w-full min-h-[44px] rounded-xl xq-btn-secondary text-[12.5px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            调用系统分享发送给电脑 / 棋友
          </button>
        )}
      </div>
    </BottomSheetModal>
  );
};
