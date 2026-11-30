import React, { useEffect, useState } from 'react';
import {
  Download,
  RotateCcw,
  Settings,
  Volume2,
} from 'lucide-react';
import {
  FONT_SCHEMES,
  getXiangqiTheme,
  resolveFontScheme,
  resolveXiangqiThemeId,
  themeIdToLegacyCraft,
  XIANGQI_THEME_LIST,
} from '../data/xiangqiThemes';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  AppTheme,
  Piece,
  UserPreferences,
  XiangqiFontScheme,
  XiangqiThemeId,
} from '../types/xiangqi';
import { stopSpeech, testVoiceAnnouncement, unlockAudioContext } from '../utils/soundEffects';
import { DEFAULT_PREFS } from '../utils/storage';
import { BottomSheetModal, SwitchRow } from './ui';
import { XiangqiPiece } from './XiangqiPiece';

interface SettingsModalProps {
  open: boolean;
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onClose: () => void;
}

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

const FONT_PREVIEW_GLYPH_CLASS: Record<XiangqiFontScheme, string> = {
  'kaiti-serif': 'xq-font-serif font-black',
  'calligraphy-brush': 'xq-font-calligraphy font-normal',
  'seal-script': 'xq-font-cursive font-normal',
};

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

  const activeThemeId: XiangqiThemeId = resolveXiangqiThemeId(
    prefs.boardThemeId,
    prefs.boardMaterial,
    prefs.pieceCraft
  );
  const activeTheme = getXiangqiTheme(activeThemeId);
  const activeFontScheme: XiangqiFontScheme = resolveFontScheme(prefs.fontScheme);

  const handleSelectThemeSuite = (nextThemeId: XiangqiThemeId) => {
    const legacy = themeIdToLegacyCraft(nextThemeId);
    onUpdatePrefs({
      boardThemeId: nextThemeId,
      boardMaterial: legacy.boardMaterial,
      pieceCraft: legacy.pieceCraft,
    });
  };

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
      boardThemeId: DEFAULT_PREFS.boardThemeId,
      fontScheme: DEFAULT_PREFS.fontScheme,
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
        {/* 一、外观与雅集棋具 */}
        <section className="flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold xq-text-secondary">外观与雅集棋具</h3>
            <span className="text-[11px] xq-text-muted">
              {activeTheme.name} · {FONT_SCHEMES.find((f) => f.id === activeFontScheme)?.name}
            </span>
          </div>

          {/* 实时雅集棋具微缩预览（使用与主棋盘完全一致的外框、渐层、线条与字体） */}
          <div
            className={`relative rounded-xl p-2 overflow-hidden border transition-colors duration-200 ${activeTheme.board.frameClass}`}
            aria-label="当前棋具套装预览"
          >
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute top-1 left-1 w-2.5 h-2.5 border-t-2 border-l-2 ${activeTheme.board.cornerClass}`}
            />
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute top-1 right-1 w-2.5 h-2.5 border-t-2 border-r-2 ${activeTheme.board.cornerClass}`}
            />
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute bottom-1 left-1 w-2.5 h-2.5 border-b-2 border-l-2 ${activeTheme.board.cornerClass}`}
            />
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute bottom-1 right-1 w-2.5 h-2.5 border-b-2 border-r-2 ${activeTheme.board.cornerClass}`}
            />
            <div
              className="relative rounded-md h-[76px] overflow-hidden flex items-center justify-around px-5 shadow-inner"
              style={{
                background: `radial-gradient(circle at 50% 48%, ${activeTheme.board.surfaceStart} 0%, ${activeTheme.board.surfaceMid} 65%, ${activeTheme.board.surfaceEnd} 100%)`,
              }}
            >
              <svg
                className="absolute inset-0 w-full h-full pointer-events-none"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <line x1="0" y1="50%" x2="100%" y2="50%" stroke={activeTheme.board.inkLine} strokeOpacity="0.6" strokeWidth="1.2" />
                <line x1="20%" y1="0" x2="20%" y2="100%" stroke={activeTheme.board.inkLine} strokeOpacity="0.6" strokeWidth="1.2" />
                <line x1="50%" y1="0" x2="50%" y2="100%" stroke={activeTheme.board.inkLine} strokeOpacity="0.6" strokeWidth="1.2" />
                <line x1="80%" y1="0" x2="80%" y2="100%" stroke={activeTheme.board.inkLine} strokeOpacity="0.6" strokeWidth="1.2" />
              </svg>
              {PREVIEW_PIECES.map((entry) => (
                <div key={entry.id} className="relative z-10 w-12 h-12 shrink-0">
                  <XiangqiPiece
                    piece={entry.piece}
                    themeId={activeThemeId}
                    fontScheme={activeFontScheme}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* 3 套雅集套系（熟宣紫檀 / 宫廷大漆 / 宋韵汝窑） */}
          <div>
            <div className="text-xs font-medium xq-text-muted mb-2">棋具雅集</div>
            <div className="grid grid-cols-3 gap-2">
              {XIANGQI_THEME_LIST.map((suite) => {
                const active = activeThemeId === suite.id;
                return (
                  <button
                    key={suite.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSelectThemeSuite(suite.id)}
                    className={`min-h-[60px] px-2.5 py-2 rounded-xl text-left flex flex-col justify-between cursor-pointer transition-colors ${
                      active ? 'xq-option-selected' : 'xq-btn-secondary'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span className="text-[13px] font-semibold whitespace-nowrap">{suite.name}</span>
                      <span
                        className="w-4 h-4 rounded-full border shrink-0 flex items-center justify-center"
                        style={{
                          backgroundColor: suite.preview.boardSwatch,
                          borderColor: active ? 'var(--xq-selection-border)' : suite.preview.frameSwatch,
                        }}
                        aria-hidden="true"
                      >
                        <span
                          className="w-2 h-2 rounded-full border border-black/15"
                          style={{ backgroundColor: suite.preview.redPieceSwatch }}
                        />
                      </span>
                    </div>
                    <span className={`text-[10.5px] leading-tight truncate ${active ? 'opacity-85' : 'xq-text-muted'}`}>
                      {suite.pieceLabel.split(' · ')[0]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3 款离线书法字体（颜楷宋骨 / 行楷飞白 / 古印草意） */}
          <div>
            <div className="text-xs font-medium xq-text-muted mb-2">棋子书法</div>
            <div className="grid grid-cols-3 gap-2">
              {FONT_SCHEMES.map((font) => {
                const active = activeFontScheme === font.id;
                return (
                  <button
                    key={font.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdatePrefs({ fontScheme: font.id })}
                    className={`min-h-[56px] px-2.5 py-2 rounded-xl text-left flex flex-col justify-between cursor-pointer transition-colors ${
                      active ? 'xq-option-selected' : 'xq-btn-secondary'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span className="text-[13px] font-semibold whitespace-nowrap">{font.name}</span>
                      <span
                        className={`text-base leading-none ${FONT_PREVIEW_GLYPH_CLASS[font.id]}`}
                        style={{ color: active ? 'var(--xq-selection-text)' : 'var(--xq-accent-crimson)' }}
                        aria-hidden="true"
                      >
                        帥
                      </span>
                    </div>
                    <span className={`text-[10.5px] whitespace-nowrap ${active ? 'opacity-85' : 'xq-text-muted'}`}>
                      {font.desc.split(' · ')[0]}
                    </span>
                  </button>
                );
              })}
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
        </section>

        {/* 二、对弈与盘面交互 */}
        <section className="flex flex-col gap-2.5">
          <h3 className="text-xs font-semibold xq-text-secondary">对弈与盘面</h3>

          {/* 智能防误触策略：三档直选 */}
          <div className="rounded-2xl xq-card p-3.5 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold xq-text-primary">防误触策略</span>
              <span className="text-[11px] xq-text-muted">评测局自动关闭</span>
            </div>
            <div
              role="radiogroup"
              aria-label="防误触策略"
              className="grid grid-cols-3 gap-1 p-1 rounded-xl border"
              style={{
                backgroundColor: 'var(--xq-bg-surface)',
                borderColor: 'var(--xq-border-subtle)',
              }}
            >
              {(
                [
                  {
                    id: 'smart',
                    label: '智能防误触',
                    active: !prefs.confirmMove && !!prefs.blunderGuardEnabled,
                    patch: { confirmMove: false, blunderGuardEnabled: true },
                  },
                  {
                    id: 'confirm',
                    label: '两步确认',
                    active: !!prefs.confirmMove,
                    patch: { confirmMove: true, blunderGuardEnabled: false },
                  },
                  {
                    id: 'off',
                    label: '直接落子',
                    active: !prefs.confirmMove && !prefs.blunderGuardEnabled,
                    patch: { confirmMove: false, blunderGuardEnabled: false },
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={opt.active}
                  onClick={() => onUpdatePrefs(opt.patch)}
                  className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-all duration-150 ${
                    opt.active
                      ? 'xq-text-primary'
                      : 'xq-text-secondary hover:text-[var(--xq-text-primary)]'
                  }`}
                  style={
                    opt.active
                      ? {
                          backgroundColor: 'var(--xq-bg-elevated)',
                          boxShadow: 'var(--xq-shadow-segment)',
                        }
                      : undefined
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[11.5px] leading-relaxed xq-text-muted">
              {prefs.confirmMove
                ? '每步先预览落点再点一次确认，最适合极小屏严谨慢棋。'
                : prefs.blunderGuardEnabled
                ? '推荐：常规步零延迟直落；大子白送或将帅险招时在盘下弹出轻量确认并标出威胁箭头。'
                : '关闭所有落子前拦截，点击或拖拽后即刻落子。'}
            </p>
          </div>

          <div
            className="flex flex-col divide-y rounded-2xl xq-card"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <SwitchRow
              label="显示棋盘坐标"
              description="盘边标注红方九~一、黑方 1~9"
              checked={prefs.showCoordinates}
              onChange={(next) => onUpdatePrefs({ showCoordinates: next })}
            />
            <SwitchRow
              label="分析时标注威胁箭头"
              description="拆棋时虚线标出对手直接威胁"
              checked={prefs.showThreatArrow}
              onChange={(next) => onUpdatePrefs({ showThreatArrow: next })}
            />
            <SwitchRow
              label="对弈与特训战局特效"
              description="吃子朱印、将军微震与落子尘粒（复盘摆局保持轻动效）"
              checked={prefs.inkEffectsEnabled !== false}
              onChange={(next) => onUpdatePrefs({ inkEffectsEnabled: next })}
            />
          </div>
        </section>

        {/* 三、声音与触感 */}
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold xq-text-secondary">声音与触感</h3>
          <div
            className="flex flex-col divide-y rounded-2xl xq-card"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <SwitchRow
              label="立体声落子与战局音效"
              description="空间木纹声像、提子微响及金石战局和鸣"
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
