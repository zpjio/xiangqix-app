import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { AppTheme, BoardMaterial, CoachPersona, PieceCraftStyle, UserPreferences } from '../types/xiangqi';

interface SettingsModalProps {
  open: boolean;
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, prefs, onUpdatePrefs, onClose }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (!open) return null;

  const themes: { id: AppTheme; label: string; desc: string }[] = [
    { id: 'eyecare', label: '温润护眼', desc: '熟宣低蓝光' },
    { id: 'light', label: '清朗浅色', desc: '日光高对比' },
    { id: 'dark', label: '深色夜案', desc: '紫檀暗夜' },
  ];

  const materials: { id: BoardMaterial; label: string; swatch: string }[] = [
    { id: 'xuanpaper', label: '温润宣纸', swatch: '#DEC79E' },
    { id: 'nanmu', label: '金丝楠木', swatch: '#D09B59' },
    { id: 'qinghua', label: '青花素笺', swatch: '#D2DFDC' },
  ];

  const crafts: { id: PieceCraftStyle; label: string }[] = [
    { id: 'boxwood-ebony', label: '黄杨木 · 乌木' },
    { id: 'ebony-gilt', label: '乌木 · 泥金' },
    { id: 'jade-white', label: '羊脂白玉' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ backgroundColor: 'var(--xq-bg-backdrop)' }}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border p-5 shadow-2xl max-h-[85vh] overflow-y-auto xq-elevated"
        style={{ borderColor: 'var(--xq-border-strong)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full mx-auto mb-3 sm:hidden" style={{ backgroundColor: 'var(--xq-border-strong)' }} />
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold font-serif-sc xq-text-primary">棋具外观与系统设置</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center xq-btn-secondary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col gap-5">
          <div>
            <div className="text-xs font-semibold xq-text-secondary mb-2">三态护眼主题</div>
            <div className="grid grid-cols-3 gap-2">
              {themes.map((t) => {
                const active = prefs.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onUpdatePrefs({ theme: t.id })}
                    className={`py-2.5 px-2 rounded-xl border text-center cursor-pointer transition-colors ${
                      active ? 'xq-btn-primary' : 'xq-btn-secondary'
                    }`}
                  >
                    <div className="text-xs font-semibold">{t.label}</div>
                    <div className={`text-[10px] mt-0.5 ${active ? 'opacity-90' : 'xq-text-muted'}`}>{t.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold xq-text-secondary mb-2">棋盘盘面材质</div>
            <div className="grid grid-cols-3 gap-2">
              {materials.map((m) => {
                const active = (prefs.boardMaterial || 'xuanpaper') === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onUpdatePrefs({ boardMaterial: m.id })}
                    className={`py-2.5 px-2 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                      active ? 'xq-btn-primary' : 'xq-btn-secondary'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full border shrink-0"
                      style={{ backgroundColor: m.swatch, borderColor: 'rgba(45,40,33,0.3)' }}
                      aria-hidden="true"
                    />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold xq-text-secondary mb-2">棋子胎骨工艺</div>
            <div className="grid grid-cols-3 gap-2">
              {crafts.map((c) => {
                const active = prefs.pieceCraft === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onUpdatePrefs({ pieceCraft: c.id })}
                    className={`py-2.5 px-2 rounded-xl border text-xs font-medium whitespace-nowrap cursor-pointer ${
                      active ? 'xq-btn-primary' : 'xq-btn-secondary'
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col divide-y rounded-xl border" style={{ borderColor: 'var(--xq-border-subtle)' }}>
            <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px] gap-3">
              <div>
                <div className="text-sm xq-text-primary">落子二次确认（防误触）</div>
                <div className="text-[11px] xq-text-muted">点选目标格先亮起金环预览，再点一次确认落子</div>
              </div>
              <input
                type="checkbox"
                checked={!!prefs.confirmMove}
                onChange={(e) => onUpdatePrefs({ confirmMove: e.target.checked })}
                className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0"
              />
            </label>
            <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px] gap-3">
              <div>
                <div className="text-sm xq-text-primary">中文着法语音播报</div>
                <div className="text-[11px] xq-text-muted">每步落子自动语音唱谱（如“炮二平五，将军”）</div>
              </div>
              <input
                type="checkbox"
                checked={prefs.voiceEnabled !== false}
                onChange={(e) => onUpdatePrefs({ voiceEnabled: e.target.checked })}
                className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0"
              />
            </label>
            <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px] gap-3">
              <div>
                <div className="text-sm xq-text-primary">水墨飞白与将军震颤特效</div>
                <div className="text-[11px] xq-text-muted">开启吃子水墨扩散、红框震颤与书法呼号演出</div>
              </div>
              <input
                type="checkbox"
                checked={prefs.inkEffectsEnabled !== false}
                onChange={(e) => onUpdatePrefs({ inkEffectsEnabled: e.target.checked })}
                className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0"
              />
            </label>
            <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px]">
              <span className="text-sm xq-text-primary">空间木纹落子音效</span>
              <input
                type="checkbox"
                checked={prefs.soundEnabled}
                onChange={(e) => onUpdatePrefs({ soundEnabled: e.target.checked })}
                className="w-5 h-5 accent-[var(--xq-accent-primary)]"
              />
            </label>
            <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px]">
              <span className="text-sm xq-text-primary">落子触感震动反馈（移动端）</span>
              <input
                type="checkbox"
                checked={prefs.hapticsEnabled}
                onChange={(e) => onUpdatePrefs({ hapticsEnabled: e.target.checked })}
                className="w-5 h-5 accent-[var(--xq-accent-primary)]"
              />
            </label>
            <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px]">
              <span className="text-sm xq-text-primary">显示棋盘纵线坐标（九~一 / 1~9）</span>
              <input
                type="checkbox"
                checked={prefs.showCoordinates}
                onChange={(e) => onUpdatePrefs({ showCoordinates: e.target.checked })}
                className="w-5 h-5 accent-[var(--xq-accent-primary)]"
              />
            </label>
            <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px] gap-3">
              <div>
                <div className="text-sm xq-text-primary">危险雷达与防送子预警</div>
                <div className="text-[11px] xq-text-muted">高亮白送警告、可白吃目标与高危落点「险」提示</div>
              </div>
              <input
                type="checkbox"
                checked={prefs.radarEnabled !== false}
                onChange={(e) => onUpdatePrefs({ radarEnabled: e.target.checked })}
                className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0"
              />
            </label>
            <div className="px-3.5 py-3 flex flex-col gap-2">
              <div className="text-sm xq-text-primary">白话教练点评语态</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['sharp', '毒舌锐评'],
                    ['classic', '国风温雅'],
                    ['off', '关闭点评'],
                  ] as [CoachPersona, string][]
                ).map(([pid, plabel]) => {
                  const active = (prefs.coachPersona || 'sharp') === pid;
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => onUpdatePrefs({ coachPersona: pid })}
                      className={`py-2 px-2 rounded-lg text-xs font-medium cursor-pointer ${
                        active ? 'xq-btn-primary font-semibold' : 'xq-btn-secondary'
                      }`}
                    >
                      {plabel}
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px]">
              <span className="text-sm xq-text-primary">盘面绘制威胁着法虚线箭头</span>
              <input
                type="checkbox"
                checked={prefs.showThreatArrow}
                onChange={(e) => onUpdatePrefs({ showThreatArrow: e.target.checked })}
                className="w-5 h-5 accent-[var(--xq-accent-primary)]"
              />
            </label>
          </div>

          {!isInstalled && (isInstallable || isIOS) && (
            <div className="pt-1">
              {isInstallable ? (
                <button
                  type="button"
                  onClick={install}
                  className="w-full py-3 rounded-xl xq-btn-engine-on text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>安装「象棋X」至手机桌面</span>
                </button>
              ) : (
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide((v) => !v)}
                    className="w-full py-3 rounded-xl xq-btn-secondary text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>添加到 iPhone / iPad 主屏幕</span>
                  </button>
                  {showIOSGuide && (
                    <div className="p-3 rounded-xl border text-xs xq-text-secondary xq-surface leading-relaxed">
                      1. 点击 Safari 底部工具栏的「分享」按钮。<br />
                      2. 向上滑动并选择「添加到主屏幕」，即可离线全屏畅玩。
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
