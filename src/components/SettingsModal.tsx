import React, { useEffect, useState } from 'react';
import {
  Download,
  RotateCcw,
  Settings,
  Volume2,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { AppTheme, BoardMaterial, Piece, PieceCraftStyle, UserPreferences, UserProgress } from '../types/xiangqi';
import { stopSpeech, testVoiceAnnouncement, unlockAudioContext } from '../utils/soundEffects';
import { DEFAULT_PREFS, ParsedBackupPackage } from '../utils/storage';
import { BottomSheetModal } from './ui/BottomSheetModal';
import { SwitchRow } from './ui/ToggleSwitch';
import { XiangqiPiece } from './XiangqiPiece';

interface SettingsModalProps {
  open: boolean;
  prefs: UserPreferences;
  progress?: UserProgress;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onImportBackup?: (mode: 'merge' | 'overwrite', pkg: ParsedBackupPackage) => void;
  onOpenWorkshop?: () => void;
  onClose: () => void;
}

interface CraftSetPreset {
  id: 'xuanpaper-boxwood' | 'nanmu-ebony' | 'qinghua-jade';
  label: string;
  caption: string;
  boardMaterial: BoardMaterial;
  pieceCraft: PieceCraftStyle;
  boardBg: string;
  boardLine: string;
  swatchBoard: string;
  swatchPiece: string;
}

const CRAFT_SET_PRESETS: CraftSetPreset[] = [
  {
    id: 'xuanpaper-boxwood',
    label: '宣纸黄杨',
    caption: '熟宣盘 · 双木子',
    boardMaterial: 'xuanpaper',
    pieceCraft: 'boxwood-ebony',
    boardBg: 'linear-gradient(155deg, #E8D5B0 0%, #D9BF8F 100%)',
    boardLine: 'rgba(60, 45, 32, 0.55)',
    swatchBoard: '#DEC597',
    swatchPiece: '#B64134',
  },
  {
    id: 'nanmu-ebony',
    label: '楠木乌金',
    caption: '楠木盘 · 乌金子',
    boardMaterial: 'nanmu',
    pieceCraft: 'ebony-gilt',
    boardBg: 'linear-gradient(155deg, #D9A968 0%, #BF8644 100%)',
    boardLine: 'rgba(54, 34, 18, 0.58)',
    swatchBoard: '#CC9858',
    swatchPiece: '#2C2621',
  },
  {
    id: 'qinghua-jade',
    label: '青花玉瓷',
    caption: '素瓷盘 · 玉胎子',
    boardMaterial: 'qinghua',
    pieceCraft: 'jade-white',
    boardBg: 'linear-gradient(155deg, #DFE9E6 0%, #C7D7D4 100%)',
    boardLine: 'rgba(35, 57, 68, 0.52)',
    swatchBoard: '#D4E1DF',
    swatchPiece: '#F2EEE4',
  },
];

const PREVIEW_PIECES: { id: string; piece: Piece }[] = [
  { id: 'r-gen', piece: { id: 'p-r-g', camp: 'red', type: 'general', row: 9, col: 4 } },
  { id: 'r-can', piece: { id: 'p-r-c', camp: 'red', type: 'cannon', row: 7, col: 1 } },
  { id: 'b-roo', piece: { id: 'p-b-r', camp: 'black', type: 'rook', row: 0, col: 0 } },
];

const THEMES: { id: AppTheme; label: string; desc: string; bgChip: string; accentChip: string }[] = [
  { id: 'dark', label: '深墨夜案', desc: '深色护眼', bgChip: '#1C1A18', accentChip: '#D4A148' },
  { id: 'eyecare', label: '温润熟宣', desc: '暖纸柔和', bgChip: '#E7E0CD', accentChip: '#9A6316' },
  { id: 'light', label: '清朗素瓷', desc: '明亮清晰', bgChip: '#F8F9F6', accentChip: '#1D7858' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  prefs,
  onUpdatePrefs,
  onClose,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState<{ type: 'ok' | 'warn'; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!open) {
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
        text: '当前浏览器不支持系统语音播报',
      });
      return;
    }
    if (!res.status.hasChineseVoice && res.status.voiceCount > 0) {
      setVoiceFeedback({
        type: 'warn',
        text: '未检测到中文语音包，如无声请在系统设置安装中文语音',
      });
      return;
    }
    setVoiceFeedback({
      type: 'ok',
      text: '已试听「炮二平五，将军！」',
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
      autoMatchAiDifficulty: DEFAULT_PREFS.autoMatchAiDifficulty,
    });
    setConfirmReset(false);
    setVoiceFeedback(null);
  };

  const activeBoardMat: BoardMaterial = prefs.boardMaterial || 'xuanpaper';
  const activeCraftSet =
    CRAFT_SET_PRESETS.find((s) => s.boardMaterial === activeBoardMat && s.pieceCraft === prefs.pieceCraft) ||
    CRAFT_SET_PRESETS.find((s) => s.boardMaterial === activeBoardMat) ||
    CRAFT_SET_PRESETS[0];

  return (
    <BottomSheetModal
      open={open}
      onClose={onClose}
      title="设置"
      titleIcon={<Settings className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />}
      closeLabel="关闭设置"
      maxWidthClass="sm:max-w-lg"
    >
      <div className="flex flex-col gap-5">
        {/* 一、外观与精选棋具 */}
        <section className="flex flex-col gap-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold xq-text-secondary">外观与棋具</h3>
            <span className="text-[11px] xq-text-muted">{activeCraftSet.label}</span>
          </div>

          {/* 实时棋具微缩预览 */}
          <div
            className="relative rounded-2xl p-2.5 overflow-hidden border"
            style={{
              background: 'var(--xq-frame-zitan-bg)',
              borderColor: 'var(--xq-frame-inset-gold)',
            }}
            aria-label="当前棋具套装预览"
          >
            <div
              className="relative rounded-xl h-[74px] overflow-hidden flex items-center justify-around px-5"
              style={{ background: activeCraftSet.boardBg }}
            >
              <svg
                className="absolute inset-0 w-full h-full pointer-events-none"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <line x1="0" y1="50%" x2="100%" y2="50%" stroke={activeCraftSet.boardLine} strokeWidth="1" />
                <line x1="20%" y1="0" x2="20%" y2="100%" stroke={activeCraftSet.boardLine} strokeWidth="1" />
                <line x1="50%" y1="0" x2="50%" y2="100%" stroke={activeCraftSet.boardLine} strokeWidth="1" />
                <line x1="80%" y1="0" x2="80%" y2="100%" stroke={activeCraftSet.boardLine} strokeWidth="1" />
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

          {/* 界面主题 */}
          <div>
            <div className="text-xs font-medium xq-text-muted mb-2">界面主题</div>
            <div className="grid grid-cols-3 gap-2">
              {THEMES.map((t) => {
                const active = prefs.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdatePrefs({ theme: t.id })}
                    className={`min-h-[56px] px-2.5 py-2 rounded-xl text-left flex flex-col justify-between cursor-pointer transition-colors ${
                      active ? 'xq-option-selected' : 'xq-btn-secondary'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5 w-full">
                      <span className="text-[13px] font-semibold whitespace-nowrap">{t.label}</span>
                      <span
                        className="w-3.5 h-3.5 rounded-full border shrink-0 flex items-center justify-center"
                        style={{
                          backgroundColor: t.bgChip,
                          borderColor: active ? 'var(--xq-selection-border)' : 'var(--xq-border-strong)',
                        }}
                        aria-hidden="true"
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: t.accentChip }}
                        />
                      </span>
                    </div>
                    <span className={`text-[11px] whitespace-nowrap ${active ? 'opacity-85' : 'xq-text-muted'}`}>
                      {t.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3 套固定精选棋具 */}
          <div>
            <div className="text-xs font-medium xq-text-muted mb-2">棋具套装</div>
            <div className="grid grid-cols-3 gap-2">
              {CRAFT_SET_PRESETS.map((preset) => {
                const active = activeCraftSet.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onUpdatePrefs({
                        boardMaterial: preset.boardMaterial,
                        pieceCraft: preset.pieceCraft,
                      })
                    }
                    className={`min-h-[56px] px-2.5 py-2 rounded-xl text-left flex flex-col justify-between cursor-pointer transition-colors ${
                      active ? 'xq-option-selected' : 'xq-btn-secondary'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span className="text-[13px] font-semibold whitespace-nowrap">{preset.label}</span>
                      <span
                        className="w-4 h-4 rounded-full border shrink-0 flex items-center justify-center"
                        style={{
                          backgroundColor: preset.swatchBoard,
                          borderColor: active ? 'var(--xq-selection-border)' : 'rgba(45,40,33,0.28)',
                        }}
                        aria-hidden="true"
                      >
                        <span
                          className="w-2 h-2 rounded-full border border-black/15"
                          style={{ backgroundColor: preset.swatchPiece }}
                        />
                      </span>
                    </div>
                    <span className={`text-[11px] whitespace-nowrap ${active ? 'opacity-85' : 'xq-text-muted'}`}>
                      {preset.caption}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 二、对弈与盘面交互 */}
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold xq-text-secondary">对弈与盘面</h3>
          <div
            className="flex flex-col divide-y rounded-2xl xq-surface border"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <SwitchRow
              label="落子二次确认"
              description="先预览目标格，再确认落子防误触"
              checked={!!prefs.confirmMove}
              onChange={(next) => onUpdatePrefs({ confirmMove: next })}
            />
            <SwitchRow
              label="显示棋盘坐标"
              description="盘边标注红方九~一、黑方 1~9"
              checked={prefs.showCoordinates}
              onChange={(next) => onUpdatePrefs({ showCoordinates: next })}
            />
            <SwitchRow
              label="自由切磋防白送提醒"
              description="误送大子前提醒，评测局自动关闭"
              checked={!!prefs.blunderGuardEnabled}
              onChange={(next) => onUpdatePrefs({ blunderGuardEnabled: next })}
            />
            <SwitchRow
              label="分析时标注威胁箭头"
              description="拆棋时虚线标出对手直接威胁"
              checked={prefs.showThreatArrow}
              onChange={(next) => onUpdatePrefs({ showThreatArrow: next })}
            />
            <SwitchRow
              label="吃子与将军特效"
              description="吃子水墨笔触与将军提示"
              checked={prefs.inkEffectsEnabled !== false}
              onChange={(next) => onUpdatePrefs({ inkEffectsEnabled: next })}
            />
          </div>
        </section>

        {/* 三、声音与触感 */}
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold xq-text-secondary">声音与触感</h3>
          <div
            className="flex flex-col divide-y rounded-2xl xq-surface border"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <SwitchRow
              label="落子音效"
              description="真实木石落子声效"
              checked={prefs.soundEnabled}
              onChange={(next) => onUpdatePrefs({ soundEnabled: next })}
            />
            <SwitchRow
              label="语音唱谱"
              description="落子自动播报中文着法"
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
              label="震动反馈"
              description="走子、吃子与将军轻震提示"
              checked={prefs.hapticsEnabled}
              onChange={(next) => onUpdatePrefs({ hapticsEnabled: next })}
            />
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
                    2. 选择「添加到主屏幕」，即可全屏使用。
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 底部恢复默认设置 */}
        <div
          className="pt-3 border-t flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          {confirmReset ? (
            <>
              <span className="text-xs xq-text-secondary">仅重置界面与交互偏好</span>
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
              <span className="text-[11.5px] xq-text-muted">更改即时生效</span>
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
