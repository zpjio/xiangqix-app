import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileUp,
  HardDriveDownload,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { AppTheme, BoardMaterial, Piece, UserPreferences, UserProgress } from '../types/xiangqi';
import { CRAFT_BOARD_OPTIONS, CRAFT_PIECE_OPTIONS } from '../utils/craftWorkshop';
import { stopSpeech, testVoiceAnnouncement, unlockAudioContext } from '../utils/soundEffects';
import {
  DEFAULT_PREFS,
  exportBackupPayload,
  parseBackupPayload,
  ParsedBackupPackage,
} from '../utils/storage';
import { BottomSheetModal } from './ui/BottomSheetModal';
import { SwitchRow } from './ui/ToggleSwitch';
import { XiangqiPiece } from './XiangqiPiece';

interface SettingsModalProps {
  open: boolean;
  prefs: UserPreferences;
  progress: UserProgress;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onImportBackup: (mode: 'merge' | 'overwrite', pkg: ParsedBackupPackage) => void;
  onOpenWorkshop?: () => void;
  onClose: () => void;
}

const PREVIEW_PIECES: { id: string; piece: Piece }[] = [
  { id: 'r-gen', piece: { id: 'p-r-g', camp: 'red', type: 'general', row: 9, col: 4 } },
  { id: 'r-can', piece: { id: 'p-r-c', camp: 'red', type: 'cannon', row: 7, col: 1 } },
  { id: 'b-roo', piece: { id: 'p-b-r', camp: 'black', type: 'rook', row: 0, col: 0 } },
];

const BOARD_PREVIEW_STYLE: Record<BoardMaterial, { bg: string; line: string; caption: string }> = {
  xuanpaper: {
    bg: 'linear-gradient(155deg, #E8D5B0 0%, #D9BF8F 100%)',
    line: 'rgba(60, 45, 32, 0.55)',
    caption: '熟宣肌理',
  },
  nanmu: {
    bg: 'linear-gradient(155deg, #D9A968 0%, #BF8644 100%)',
    line: 'rgba(54, 34, 18, 0.58)',
    caption: '水波木纹',
  },
  qinghua: {
    bg: 'linear-gradient(155deg, #DFE9E6 0%, #C7D7D4 100%)',
    line: 'rgba(35, 57, 68, 0.52)',
    caption: '青白瓷韵',
  },
};

const PIECE_CAPTIONS: Record<string, string> = {
  'boxwood-ebony': '温润双木',
  'ebony-gilt': '乌木泥金',
  'jade-white': '凝脂玉胎',
};

const THEMES: { id: AppTheme; label: string; desc: string; bgChip: string; accentChip: string }[] = [
  { id: 'dark', label: '深墨夜案', desc: '沉静高对比', bgChip: '#1C1A18', accentChip: '#D4A148' },
  { id: 'eyecare', label: '温润熟宣', desc: '低蓝光护眼', bgChip: '#E7E0CD', accentChip: '#9A6316' },
  { id: 'light', label: '清朗素瓷', desc: '日光清晰', bgChip: '#F8F9F6', accentChip: '#1D7858' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  prefs,
  progress,
  onUpdatePrefs,
  onImportBackup,
  onClose,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingBackup, setPendingBackup] = useState<ParsedBackupPackage | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [voiceFeedback, setVoiceFeedback] = useState<{ type: 'ok' | 'warn'; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!open) {
      setPendingBackup(null);
      setBackupFeedback(null);
      setVoiceFeedback(null);
      setShowIOSGuide(false);
      setConfirmReset(false);
    }
  }, [open]);

  const handleTestVoice = () => {
    const res = testVoiceAnnouncement();
    if (!res.status.supported) {
      setVoiceFeedback({
        type: 'warn',
        text: '当前浏览器不支持系统语音合成，建议使用 Chrome / Edge / Safari 体验唱谱',
      });
      return;
    }
    if (!res.status.hasChineseVoice && res.status.voiceCount > 0) {
      setVoiceFeedback({
        type: 'warn',
        text: '已尝试播报，但未检测到中文语音包，如无声请在系统设置安装中文朗读语音',
      });
      return;
    }
    setVoiceFeedback({
      type: 'ok',
      text: res.status.voiceName
        ? `已试听「炮二平五，将军！」（${res.status.voiceName}）`
        : '已试听「炮二平五，将军！」',
    });
  };

  const handleExportBackup = () => {
    try {
      const json = exportBackupPayload(prefs, progress);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `xiangqix-backup-${new Date().toISOString().slice(0, 10)}.xqxbackup`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setBackupFeedback({
        type: 'ok',
        text: `已导出全量档案（珍藏 ${progress.savedGames.length} 局 · 错题 ${progress.mistakeBook.length} 道）`,
      });
    } catch {
      setBackupFeedback({ type: 'err', text: '当前环境暂不支持文件导出' });
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setPendingBackup(null);
      setBackupFeedback({ type: 'err', text: '文件体积超出 5MB，请确认选择的是 .xqxbackup 存档' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const pkg = parseBackupPayload(String(reader.result || ''));
        setPendingBackup(pkg);
        setBackupFeedback(null);
      } catch (err) {
        setPendingBackup(null);
        setBackupFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : '备份文件解析失败，请确认文件完整',
        });
      }
    };
    reader.onerror = () => {
      setBackupFeedback({ type: 'err', text: '读取文件失败，请重试' });
    };
    reader.readAsText(file);
  };

  const handleApplyBackup = (mode: 'merge' | 'overwrite') => {
    if (!pendingBackup) return;
    onImportBackup(mode, pendingBackup);
    setPendingBackup(null);
    setBackupFeedback({
      type: 'ok',
      text: mode === 'merge' ? '已合并保留本地档案与备份进度' : '已按备份档案完整恢复全部记录',
    });
  };

  const handleResetDefaults = () => {
    onUpdatePrefs({
      theme: DEFAULT_PREFS.theme,
      boardMaterial: DEFAULT_PREFS.boardMaterial,
      pieceCraft: DEFAULT_PREFS.pieceCraft,
      confirmMove: DEFAULT_PREFS.confirmMove,
      soundEnabled: DEFAULT_PREFS.soundEnabled,
      voiceEnabled: DEFAULT_PREFS.voiceEnabled,
      hapticsEnabled: DEFAULT_PREFS.hapticsEnabled,
      inkEffectsEnabled: DEFAULT_PREFS.inkEffectsEnabled,
      showCoordinates: DEFAULT_PREFS.showCoordinates,
      showThreatArrow: DEFAULT_PREFS.showThreatArrow,
      blunderGuardEnabled: DEFAULT_PREFS.blunderGuardEnabled,
    });
    setConfirmReset(false);
    setVoiceFeedback(null);
  };

  const activeBoardMat: BoardMaterial = prefs.boardMaterial || 'xuanpaper';
  const boardPreview = BOARD_PREVIEW_STYLE[activeBoardMat] || BOARD_PREVIEW_STYLE.xuanpaper;
  const activeBoardLabel =
    CRAFT_BOARD_OPTIONS.find((item) => item.id === activeBoardMat)?.label || '温润宣纸';
  const activePieceLabel =
    CRAFT_PIECE_OPTIONS.find((item) => item.id === prefs.pieceCraft)?.label || '黄杨木雕';

  return (
    <BottomSheetModal
      open={open}
      onClose={onClose}
      title="系统设置"
      subtitle="棋具外观、声音交互与离线档案备份"
      titleIcon={<SlidersHorizontal className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />}
      closeLabel="关闭设置"
      maxWidthClass="sm:max-w-lg"
    >
      <div className="flex flex-col gap-5">
        {/* 一、外观与棋具（含实时棋盘与棋子微缩预览） */}
        <section className="flex flex-col gap-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold xq-text-secondary">外观与棋具</h3>
            <span className="text-[11px] xq-text-muted">
              {activeBoardLabel} · {activePieceLabel}
            </span>
          </div>

          {/* 实时材质与工艺微缩预览舞台 */}
          <div
            className="relative rounded-2xl p-2.5 overflow-hidden border"
            style={{
              background: 'var(--xq-frame-zitan-bg)',
              borderColor: 'var(--xq-frame-inset-gold)',
            }}
            aria-label="当前棋盘材质与棋子工艺实时预览"
          >
            <div
              className="relative rounded-xl h-[76px] overflow-hidden flex items-center justify-around px-5"
              style={{ background: boardPreview.bg }}
            >
              {/* 细腻十字星位网格线 */}
              <svg
                className="absolute inset-0 w-full h-full pointer-events-none"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <line x1="0" y1="50%" x2="100%" y2="50%" stroke={boardPreview.line} strokeWidth="1" />
                <line x1="20%" y1="0" x2="20%" y2="100%" stroke={boardPreview.line} strokeWidth="1" />
                <line x1="50%" y1="0" x2="50%" y2="100%" stroke={boardPreview.line} strokeWidth="1" />
                <line x1="80%" y1="0" x2="80%" y2="100%" stroke={boardPreview.line} strokeWidth="1" />
              </svg>
              {PREVIEW_PIECES.map((entry) => (
                <div key={entry.id} className="relative z-10 w-12 h-12 xq-piece-shell shrink-0">
                  <XiangqiPiece
                    piece={entry.piece}
                    craftStyle={prefs.pieceCraft}
                    useSharedSymbol={false}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* 视觉主题 */}
          <div>
            <div className="text-[11.5px] font-medium xq-text-muted mb-1.5">界面主题</div>
            <div className="grid grid-cols-3 gap-2">
              {THEMES.map((t) => {
                const active = prefs.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdatePrefs({ theme: t.id })}
                    className={`min-h-[54px] px-2.5 py-2 rounded-xl text-left flex flex-col justify-between cursor-pointer transition-colors ${
                      active ? 'xq-btn-primary' : 'xq-btn-secondary'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5 w-full">
                      <span className="text-xs font-semibold whitespace-nowrap">{t.label}</span>
                      <span
                        className="w-3.5 h-3.5 rounded-full border shrink-0 flex items-center justify-center"
                        style={{
                          backgroundColor: t.bgChip,
                          borderColor: active ? 'rgba(255,255,255,0.45)' : 'var(--xq-border-strong)',
                        }}
                        aria-hidden="true"
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: t.accentChip }}
                        />
                      </span>
                    </div>
                    <span className={`text-[10.5px] whitespace-nowrap ${active ? 'opacity-85' : 'xq-text-muted'}`}>
                      {t.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 棋盘材质 */}
          <div>
            <div className="text-[11.5px] font-medium xq-text-muted mb-1.5">棋盘盘面</div>
            <div className="grid grid-cols-3 gap-2">
              {CRAFT_BOARD_OPTIONS.map((m) => {
                const active = activeBoardMat === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdatePrefs({ boardMaterial: m.id })}
                    className={`min-h-[50px] px-2.5 py-2 rounded-xl text-left flex flex-col justify-center gap-0.5 cursor-pointer transition-colors ${
                      active ? 'xq-btn-primary' : 'xq-btn-secondary'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full border shrink-0"
                        style={{ backgroundColor: m.swatch, borderColor: 'rgba(45,40,33,0.32)' }}
                        aria-hidden="true"
                      />
                      <span className="text-xs font-semibold whitespace-nowrap">{m.label}</span>
                    </div>
                    <span className={`text-[10.5px] whitespace-nowrap ${active ? 'opacity-85' : 'xq-text-muted'}`}>
                      {BOARD_PREVIEW_STYLE[m.id]?.caption}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 棋子工艺 */}
          <div>
            <div className="text-[11.5px] font-medium xq-text-muted mb-1.5">棋子胎骨</div>
            <div className="grid grid-cols-3 gap-2">
              {CRAFT_PIECE_OPTIONS.map((c) => {
                const active = prefs.pieceCraft === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdatePrefs({ pieceCraft: c.id })}
                    className={`min-h-[50px] px-2.5 py-2 rounded-xl text-left flex flex-col justify-center gap-0.5 cursor-pointer transition-colors ${
                      active ? 'xq-btn-primary' : 'xq-btn-secondary'
                    }`}
                  >
                    <span className="text-xs font-semibold whitespace-nowrap">{c.label}</span>
                    <span className={`text-[10.5px] whitespace-nowrap ${active ? 'opacity-85' : 'xq-text-muted'}`}>
                      {PIECE_CAPTIONS[c.id] || '手工篆刻'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 二、对弈与交互偏好 */}
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold xq-text-secondary">对弈与交互</h3>
          <div
            className="flex flex-col divide-y rounded-2xl xq-surface border"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <SwitchRow
              label="落子二次确认（防误触）"
              description="先点选目标格亮起金环预览，再次点击确认落子"
              checked={!!prefs.confirmMove}
              onChange={(next) => onUpdatePrefs({ confirmMove: next })}
            />
            <SwitchRow
              label="显示棋盘纵线坐标"
              description="盘边标注红方九~一、黑方 1~9 记谱路数"
              checked={prefs.showCoordinates}
              onChange={(next) => onUpdatePrefs({ showCoordinates: next })}
            />
            <SwitchRow
              label="自由切磋防白送大子提醒"
              description="仅在自由切磋生效，正式评测局自动禁用"
              checked={!!prefs.blunderGuardEnabled}
              onChange={(next) => onUpdatePrefs({ blunderGuardEnabled: next })}
            />
            <SwitchRow
              label="盘面绘制威胁着法虚线箭头"
              description="分析与复盘时标注对手下一步直接威胁路线"
              checked={prefs.showThreatArrow}
              onChange={(next) => onUpdatePrefs({ showThreatArrow: next })}
            />
            <SwitchRow
              label="水墨飞白与将军震颤特效"
              description="吃子水墨扩散与将军视觉强调"
              checked={prefs.inkEffectsEnabled !== false}
              onChange={(next) => onUpdatePrefs({ inkEffectsEnabled: next })}
            />
          </div>
        </section>

        {/* 三、声音、唱谱与触感 */}
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold xq-text-secondary">声音与语音唱谱</h3>
          <div
            className="flex flex-col divide-y rounded-2xl xq-surface border"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <SwitchRow
              label="空间木石落子声效"
              description="按落点位置模拟盘心空腔与边廓实木音色"
              checked={prefs.soundEnabled}
              onChange={(next) => onUpdatePrefs({ soundEnabled: next })}
            />
            <SwitchRow
              label="中文着法语音播报"
              description="落子后自动唱谱（如「炮二平五，将军」）"
              checked={prefs.voiceEnabled !== false}
              onChange={(next) => {
                onUpdatePrefs({ voiceEnabled: next });
                if (next) {
                  unlockAudioContext();
                } else {
                  stopSpeech();
                  setVoiceFeedback(null);
                }
              }}
              trailing={
                <button
                  type="button"
                  onClick={handleTestVoice}
                  className="inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-lg text-xs font-medium whitespace-nowrap xq-btn-secondary cursor-pointer"
                  title="试听中文着法语音"
                >
                  <Volume2 className="w-3.5 h-3.5 shrink-0" />
                  <span>试听</span>
                </button>
              }
              footer={
                voiceFeedback ? (
                  <div
                    className="mt-2 text-[11.5px] leading-snug"
                    style={{
                      color:
                        voiceFeedback.type === 'warn'
                          ? 'var(--xq-accent-amber)'
                          : 'var(--xq-accent-jade)',
                    }}
                  >
                    {voiceFeedback.text}
                  </div>
                ) : null
              }
            />
            <SwitchRow
              label="移动端落子触感震动"
              description="走子、吃子与将军时提供轻量化震动回馈"
              checked={prefs.hapticsEnabled}
              onChange={(next) => onUpdatePrefs({ hapticsEnabled: next })}
            />
          </div>
        </section>

        {/* 四、离线备份与恢复 (.xqxbackup) */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold xq-text-secondary">离线档案备份</h3>
            <span className="text-[11px] font-mono-tabular xq-text-muted">
              珍藏 {progress.savedGames.length} 局 · 错题 {progress.mistakeBook.length} 道
            </span>
          </div>
          <div
            className="p-3.5 rounded-2xl xq-surface border flex flex-col gap-3"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <div className="text-[11.5px] xq-text-secondary leading-relaxed">
              导出为 <span className="font-mono-tabular font-semibold">.xqxbackup</span> 文件，完整保存段位等级分、错题复习进度与珍藏棋谱，换机或清缓存前建议备份。
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xqxbackup,.json,application/json"
              className="hidden"
              onChange={handleFileChange}
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleExportBackup}
                className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <HardDriveDownload className="w-4 h-4 shrink-0" />
                <span>导出档案</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <FileUp className="w-4 h-4 shrink-0" />
                <span>导入恢复</span>
              </button>
            </div>

            {pendingBackup && (
              <div
                className="p-3 rounded-xl xq-elevated flex flex-col gap-2 border"
                style={{ borderColor: 'var(--xq-accent-gold)' }}
              >
                <div className="text-xs font-semibold xq-text-primary">
                  备份预览 · {new Date(pendingBackup.summary.exportedAt).toLocaleDateString()}
                </div>
                <div className="text-[11.5px] xq-text-secondary font-mono-tabular">
                  {pendingBackup.summary.rankName} · {pendingBackup.summary.elo} ELO · 珍藏{' '}
                  {pendingBackup.summary.savedGamesCount} 局 · 错题 {pendingBackup.summary.mistakeCount} 道
                </div>
                <div className="flex flex-wrap gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => handleApplyBackup('merge')}
                    className="flex-1 min-h-[42px] px-3 rounded-xl xq-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    合并保留现有记录
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyBackup('overwrite')}
                    className="min-h-[42px] px-3 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
                  >
                    覆盖恢复
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingBackup(null)}
                    className="min-h-[42px] px-2.5 rounded-xl xq-text-muted text-xs cursor-pointer"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            {backupFeedback && (
              <div
                className="text-xs flex items-center gap-1.5"
                style={{
                  color: backupFeedback.type === 'ok' ? 'var(--xq-accent-jade)' : 'var(--xq-accent-crimson)',
                }}
              >
                {backupFeedback.type === 'ok' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{backupFeedback.text}</span>
              </div>
            )}
          </div>
        </section>

        {/* PWA 安装引导 */}
        {!isInstalled && (isInstallable || isIOS) && (
          <div>
            {isInstallable ? (
              <button
                type="button"
                onClick={install}
                className="w-full min-h-[46px] rounded-xl xq-btn-engine-on text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>安装「象棋X」至手机桌面</span>
              </button>
            ) : (
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => setShowIOSGuide((v) => !v)}
                  className="w-full min-h-[46px] rounded-xl xq-btn-secondary text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>添加到 iPhone / iPad 主屏幕</span>
                </button>
                {showIOSGuide && (
                  <div className="p-3 rounded-xl text-xs xq-text-secondary xq-surface leading-relaxed">
                    1. 点击 Safari 底部工具栏的「分享」按钮。<br />
                    2. 向上滑动并选择「添加到主屏幕」，即可全屏离线使用。
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 底部重置偏好安全区 */}
        <div
          className="pt-3 border-t flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          {confirmReset ? (
            <>
              <span className="text-xs xq-text-secondary">仅重置界面与声音偏好，不影响棋谱与段位</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="min-h-[38px] px-3 rounded-lg xq-btn-secondary text-xs cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  className="min-h-[38px] px-3 rounded-lg xq-btn-primary text-xs font-semibold cursor-pointer"
                >
                  确认恢复
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="text-[11.5px] xq-text-muted">全部偏好均实时生效并自动保存</span>
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="min-h-[38px] px-2.5 rounded-lg text-xs font-medium xq-text-secondary hover:text-[var(--xq-text-primary)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>恢复默认设置</span>
              </button>
            </>
          )}
        </div>
      </div>
    </BottomSheetModal>
  );
};
