import React, { useEffect, useRef, useState } from 'react';
import { Download, FileUp, HardDriveDownload, CheckCircle2, AlertTriangle } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  AppTheme,
  BoardMaterial,
  CoachPersona,
  PieceCraftStyle,
  UserPreferences,
  UserProgress,
} from '../types/xiangqi';
import { exportBackupPayload, parseBackupPayload, ParsedBackupPackage } from '../utils/storage';
import { BottomSheetModal } from './ui/BottomSheetModal';

interface SettingsModalProps {
  open: boolean;
  prefs: UserPreferences;
  progress: UserProgress;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onImportBackup: (mode: 'merge' | 'overwrite', pkg: ParsedBackupPackage) => void;
  onClose: () => void;
}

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

  useEffect(() => {
    if (!open) {
      setPendingBackup(null);
      setBackupFeedback(null);
      setShowIOSGuide(false);
    }
  }, [open]);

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
    { id: 'boxwood-ebony', label: '黄杨 · 乌木' },
    { id: 'ebony-gilt', label: '乌木 · 泥金' },
    { id: 'jade-white', label: '羊脂白玉' },
  ];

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
        text: `已导出全量档案（珍藏 ${progress.savedGames.length} 局 · 破关 ${Object.keys(progress.solvedPuzzles).length} 题）`,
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

  return (
    <BottomSheetModal open={open} onClose={onClose} title="棋具外观与系统设置" closeLabel="关闭设置">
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
                  className={`py-2.5 px-2 rounded-xl text-center cursor-pointer ${
                    active ? 'xq-btn-primary' : 'xq-btn-secondary'
                  }`}
                >
                  <div className="text-xs font-semibold whitespace-nowrap">{t.label}</div>
                  <div className={`text-[10px] mt-0.5 whitespace-nowrap ${active ? 'opacity-90' : 'xq-text-muted'}`}>
                    {t.desc}
                  </div>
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
                  className={`min-h-[44px] px-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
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
                  className={`min-h-[44px] px-2 rounded-xl text-xs font-medium whitespace-nowrap cursor-pointer ${
                    active ? 'xq-btn-primary' : 'xq-btn-secondary'
                  }`}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 采用去边框极细分割线列表，避免卡片套卡片 */}
        <div className="flex flex-col divide-y rounded-xl xq-surface" style={{ borderColor: 'var(--xq-border-subtle)' }}>
          <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px] gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm xq-text-primary">落子二次确认（防误触）</div>
              <div className="text-[11px] xq-text-muted">点选目标格先亮起金环预览，再点一次确认落子</div>
            </div>
            <input
              type="checkbox"
              checked={!!prefs.confirmMove}
              onChange={(e) => onUpdatePrefs({ confirmMove: e.target.checked })}
              className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px] gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm xq-text-primary">中文着法语音播报</div>
              <div className="text-[11px] xq-text-muted">每步落子自动语音唱谱（如“炮二平五，将军”）</div>
            </div>
            <input
              type="checkbox"
              checked={prefs.voiceEnabled !== false}
              onChange={(e) => onUpdatePrefs({ voiceEnabled: e.target.checked })}
              className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px] gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm xq-text-primary">水墨飞白与将军震颤特效</div>
              <div className="text-[11px] xq-text-muted">开启吃子水墨扩散、红框震颤与书法呼号演出</div>
            </div>
            <input
              type="checkbox"
              checked={prefs.inkEffectsEnabled !== false}
              onChange={(e) => onUpdatePrefs({ inkEffectsEnabled: e.target.checked })}
              className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px] gap-3">
            <span className="text-sm xq-text-primary min-w-0 flex-1">空间木石声效与连击鸣响</span>
            <input
              type="checkbox"
              checked={prefs.soundEnabled}
              onChange={(e) => onUpdatePrefs({ soundEnabled: e.target.checked })}
              className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px] gap-3">
            <span className="text-sm xq-text-primary min-w-0 flex-1">落子触感震动反馈（移动端）</span>
            <input
              type="checkbox"
              checked={prefs.hapticsEnabled}
              onChange={(e) => onUpdatePrefs({ hapticsEnabled: e.target.checked })}
              className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px] gap-3">
            <span className="text-sm xq-text-primary min-w-0 flex-1">显示棋盘纵线坐标（九~一 / 1~9）</span>
            <input
              type="checkbox"
              checked={prefs.showCoordinates}
              onChange={(e) => onUpdatePrefs({ showCoordinates: e.target.checked })}
              className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px] gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm xq-text-primary">危险雷达与防送子预警</div>
              <div className="text-[11px] xq-text-muted">高亮白送警告、可白吃目标与高危落点「险」提示</div>
            </div>
            <input
              type="checkbox"
              checked={prefs.radarEnabled !== false}
              onChange={(e) => onUpdatePrefs({ radarEnabled: e.target.checked })}
              className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px] gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm xq-text-primary">大子防白送弹窗拦截</div>
              <div className="text-[11px] xq-text-muted">车/马/炮即将净亏白送时弹窗拉住提醒并推荐安全走法</div>
            </div>
            <input
              type="checkbox"
              checked={!!prefs.blunderGuardEnabled}
              onChange={(e) => onUpdatePrefs({ blunderGuardEnabled: e.target.checked })}
              className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px] gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm xq-text-primary">AI 棋风拟人短语互动</div>
              <div className="text-[11px] xq-text-muted">对手入谱落子、吃大子或将击时呈现自然拟人短评</div>
            </div>
            <input
              type="checkbox"
              checked={prefs.aiBanterEnabled !== false}
              onChange={(e) => onUpdatePrefs({ aiBanterEnabled: e.target.checked })}
              className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0 cursor-pointer"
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
                    className={`min-h-[44px] px-2 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                      active ? 'xq-btn-primary font-semibold' : 'xq-btn-secondary'
                    }`}
                  >
                    {plabel}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="flex items-center justify-between px-3.5 py-3 cursor-pointer min-h-[48px] gap-3">
            <span className="text-sm xq-text-primary min-w-0 flex-1">盘面绘制威胁着法虚线箭头</span>
            <input
              type="checkbox"
              checked={prefs.showThreatArrow}
              onChange={(e) => onUpdatePrefs({ showThreatArrow: e.target.checked })}
              className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0 cursor-pointer"
            />
          </label>
        </div>

        {/* P1-C 全量进度备份与恢复 (.xqxbackup) */}
        <div className="p-3.5 rounded-xl xq-surface flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold xq-text-primary">进度备份与跨设备迁移（.xqxbackup）</div>
              <div className="text-[11px] xq-text-muted">
                离线存档包含段位、错题复习盒、棋风画像、珍藏棋谱与连击记录
              </div>
            </div>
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
              className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <HardDriveDownload className="w-4 h-4 shrink-0" />
              <span>导出 .xqxbackup</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileUp className="w-4 h-4 shrink-0" />
              <span>导入档案恢复</span>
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
              <div className="text-[11px] xq-text-secondary font-mono-tabular">
                {pendingBackup.summary.rankName} · {pendingBackup.summary.elo} ELO · 珍藏{' '}
                {pendingBackup.summary.savedGamesCount} 局 · 破关 {pendingBackup.summary.solvedPuzzlesCount} 题 · 连击最高{' '}
                {pendingBackup.summary.puzzleStreakBest}
              </div>
              <div className="flex flex-wrap gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => handleApplyBackup('merge')}
                  className="flex-1 min-h-[44px] px-3 rounded-xl xq-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  合并保留现有记录
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyBackup('overwrite')}
                  className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  完整覆盖恢复
                </button>
                <button
                  type="button"
                  onClick={() => setPendingBackup(null)}
                  className="min-h-[44px] px-2.5 rounded-xl xq-text-muted text-xs cursor-pointer"
                >
                  取消
                </button>
              </div>
            </div>
          )}

          {backupFeedback && (
            <div
              className="text-xs flex items-center gap-1.5 pt-0.5"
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

        {!isInstalled && (isInstallable || isIOS) && (
          <div className="pt-1">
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
                    2. 向上滑动并选择「添加到主屏幕」，即可离线全屏畅玩。
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </BottomSheetModal>
  );
};
