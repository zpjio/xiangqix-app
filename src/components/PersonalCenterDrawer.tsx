import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookMarked,
  Check,
  CheckCircle2,
  ChevronRight,
  Cloud,
  CloudOff,
  HardDriveDownload,
  Laptop,
  LogOut,
  Monitor,
  Pencil,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { getRankForElo } from '../data/rankSystem';
import {
  AccountSessionState,
  LinkedDevice,
  MobileTab,
  UserPreferences,
  UserProgress,
} from '../types/xiangqi';
import {
  buildLocalArchiveDigest,
  formatSyncRelativeTime,
} from '../utils/accountSession';
import { detectPlatformEnvironment } from '../utils/platformBridge';
import { analyzeMistakeWeaknessProfile } from '../utils/tacticalMotifs';
import { ToggleSwitch } from './ui/ToggleSwitch';

export type PersonalCenterSection = 'card' | 'wallet' | 'sync';

interface PersonalCenterDrawerProps {
  open: boolean;
  isOnline: boolean;
  session: AccountSessionState;
  progress: UserProgress;
  prefs?: UserPreferences;
  initialSection?: PersonalCenterSection;
  suppressEscape?: boolean;
  onClose: () => void;
  onOpenLogin: () => void;
  onUpdateProfile: (patch: { nickname: string; sealChar: string }) => void;
  onUpdatePrefs?: (patch: Partial<UserPreferences>) => void;
  onTriggerSync: () => void;
  onToggleSyncPrefs: (enabled: boolean) => void;
  onSimulateConflict: () => void;
  onResolveConflict: (strategy: 'merge' | 'cloud-override') => void;
  onRemoveDevice: (deviceId: string) => void;
  onAddSimulatedDesktop: () => void;
  onLogout: () => void;
  onOpenSettings: () => void;
  onNavigateTab: (tab: MobileTab) => void;
  onOpenChallengeShortcut?: (target: 'daily' | 'mistakes' | 'repertoire') => void;
  onOpenStudioShortcut?: (target: 'archive') => void;
  onCheckIn?: () => { awarded: number; consecutiveDays: number; alreadyCheckedIn: boolean };
}

type ActivePane = 'card' | 'sync';

export const PersonalCenterDrawer: React.FC<PersonalCenterDrawerProps> = ({
  open,
  isOnline,
  session,
  progress,
  initialSection = 'card',
  suppressEscape = false,
  onClose,
  onOpenLogin,
  onUpdateProfile,
  onTriggerSync,
  onToggleSyncPrefs,
  onResolveConflict,
  onRemoveDevice,
  onLogout,
  onOpenSettings,
  onNavigateTab,
  onOpenChallengeShortcut,
  onOpenStudioShortcut,
}) => {
  const [activePane, setActivePane] = useState<ActivePane>(
    initialSection === 'sync' ? 'sync' : 'card'
  );
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [draftNickname, setDraftNickname] = useState('');
  const [draftSeal, setDraftSeal] = useState('');
  const [profileErr, setProfileErr] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);

  const digest = useMemo(() => buildLocalArchiveDigest(progress), [progress]);
  const rankInfo = useMemo(() => getRankForElo(progress.rankProfile.elo), [progress.rankProfile.elo]);
  const weakness = useMemo(
    () => analyzeMistakeWeaknessProfile(progress.mistakeBook),
    [progress.mistakeBook]
  );
  const platformEnv = useMemo(() => detectPlatformEnvironment(), []);

  useEffect(() => {
    if (!open) {
      setIsEditingProfile(false);
      setProfileErr(null);
      setSyncNotice(null);
      setConfirmLogout(false);
      return;
    }
    setActivePane(initialSection === 'sync' ? 'sync' : 'card');
  }, [open, initialSection]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (suppressEscape) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, suppressEscape, onClose]);

  if (!open) return null;

  const profile = session.profile;

  const startEditProfile = () => {
    if (!profile) return;
    setDraftNickname(profile.nickname);
    setDraftSeal(profile.sealChar);
    setProfileErr(null);
    setIsEditingProfile(true);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNick = draftNickname.trim();
    if (!cleanNick) {
      setProfileErr('棋友昵称不能为空');
      return;
    }
    const sealChars = Array.from(draftSeal.trim());
    const nickChars = Array.from(cleanNick);
    const cleanSeal = (sealChars.slice(0, 2).join('') || nickChars[0] || '棋').toUpperCase();
    onUpdateProfile({ nickname: nickChars.slice(0, 14).join(''), sealChar: cleanSeal });
    setIsEditingProfile(false);
    setProfileErr(null);
  };

  const renderDeviceIcon = (platform: LinkedDevice['platform']) => {
    if (platform === 'mobile') return Smartphone;
    if (platform === 'desktop-mac' || platform === 'desktop-win') return Laptop;
    return Monitor;
  };

  const renderSyncSummary = () => {
    if (!session.isLoggedIn) {
      return {
        icon: CloudOff,
        color: 'var(--xq-text-muted)',
        title: '本机离线模式',
        detail: '登录后可自动同步珍藏棋谱、错题档案与棋力段位至桌面端',
        spinning: false,
      };
    }
    if (session.sync.status === 'syncing') {
      return {
        icon: RefreshCw,
        color: 'var(--xq-accent-gold)',
        title: '正在与桌面端云档案校验合并…',
        detail: '采用增量合并策略，安全对齐本地棋谱与评测记录',
        spinning: true,
      };
    }
    if (session.sync.status === 'conflict' && session.sync.conflict) {
      return {
        icon: AlertTriangle,
        color: 'var(--xq-radar-warn)',
        title: `检测到多端版本差异（来自 ${session.sync.conflict.sourceDeviceName}）`,
        detail: '远端存在新产生的复盘与对局记录，请在下方确认合并方式',
        spinning: false,
      };
    }
    if (!isOnline || session.sync.status === 'offline') {
      return {
        icon: CloudOff,
        color: 'var(--xq-accent-amber)',
        title: `离线暂存 · 待同步变更 ${Math.max(1, session.sync.pendingChangesCount)} 项`,
        detail: '所有练习与棋谱已安全保存于本机，恢复网络后自动续传',
        spinning: false,
      };
    }
    if (session.sync.status === 'synced') {
      return {
        icon: CheckCircle2,
        color: 'var(--xq-accent-jade)',
        title: `已云端备份 · ${formatSyncRelativeTime(session.sync.lastSyncedAt)}`,
        detail: `已关联 ${session.sync.devices.length} 台终端，桌面端随时可拉取最新档案`,
        spinning: false,
      };
    }
    return {
      icon: Cloud,
      color: 'var(--xq-accent-gold)',
      title: '多端云同步已就绪',
      detail: '点击下方按钮即可立即触发一次手机与桌面端增量校对',
      spinning: false,
    };
  };

  const syncSummary = renderSyncSummary();
  const SyncIcon = syncSummary.icon;

  const syncScopeItems: { label: string; count: string; detail: string }[] = [
    { label: '珍藏棋谱库', count: `${digest.savedGamesCount} 局`, detail: '实战对弈、拆棋复盘与局面编辑自存棋谱' },
    { label: '错题档案与间隔复习', count: `${digest.mistakeCount} 道`, detail: '实战失着原局、复习盒进度与修补记录' },
    { label: '棋力段位与评测战绩', count: `${digest.elo} ELO`, detail: '正式评测局等级分、历史峰值与连胜记录' },
    { label: '专项与开局训练进度', count: `${digest.solvedPuzzlesCount} 题`, detail: '杀法直觉、残局赢棋与开局变例记录' },
  ];

  const phaseLabels: Record<'opening' | 'middlegame' | 'endgame', string> = {
    opening: '开局',
    middlegame: '中局',
    endgame: '残局',
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="棋手档案"
      className="fixed inset-0 z-50 flex items-end lg:items-stretch lg:justify-end animate-backdrop-fade backdrop-blur-[2px]"
      style={{ backgroundColor: 'var(--xq-bg-backdrop)' }}
      onClick={onClose}
    >
      <div
        className="w-full lg:w-[440px] lg:max-w-[92vw] max-h-[90dvh] lg:max-h-none lg:h-full rounded-t-3xl lg:rounded-none border-t lg:border-t-0 lg:border-l shadow-2xl flex flex-col xq-elevated animate-sheet-up lg:animate-drawer-right overflow-hidden"
        style={{ borderColor: 'var(--xq-border-strong)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 移动端顶部抓取条 */}
        <div className="pt-2.5 pb-0.5 flex justify-center lg:hidden shrink-0">
          <div className="w-10 h-1 rounded-full" style={{ backgroundColor: 'var(--xq-border-strong)' }} />
        </div>

        {/* 抽屉顶部栏 */}
        <div
          className="px-4 sm:px-5 py-3 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <div className="min-w-0">
            <h2 className="text-[15.5px] font-bold font-serif-sc xq-text-primary truncate">棋手档案</h2>
            <p className="text-[11.5px] xq-text-muted mt-0.5 truncate">
              棋力段位、弱项统计与多端数据互通
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭棋手档案"
            className="min-w-[42px] min-h-[42px] -mr-1.5 rounded-xl xq-btn-secondary flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体滚动区 */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 pt-4 pb-4 flex flex-col gap-4">
          {/* 身份卡片区（本机离线态 vs 云同步账号态） */}
          {!session.isLoggedIn || !profile ? (
            <div
              className="p-3.5 rounded-2xl xq-surface border flex items-center justify-between gap-3"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-11 h-11 rounded-xl border flex items-center justify-center font-serif-sc text-base font-bold shrink-0 xq-text-secondary"
                  style={{ borderColor: 'var(--xq-border-strong)', backgroundColor: 'var(--xq-bg-elevated)' }}
                >
                  客
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold xq-text-primary truncate">本机棋手档案</div>
                  <div className="text-[11.5px] xq-text-muted mt-0.5 truncate">
                    登录账号可与桌面端同步棋谱与进度
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenLogin}
                className="min-h-[42px] px-3.5 rounded-xl xq-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                登录同步
              </button>
            </div>
          ) : (
            <div
              className="p-3.5 rounded-2xl xq-surface border flex flex-col gap-3"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-11 h-11 rounded-xl flex items-center justify-center font-serif-sc text-lg font-bold shrink-0 select-none shadow-xs"
                    style={{
                      backgroundColor: 'var(--xq-eval-red)',
                      color: 'var(--xq-text-on-accent)',
                    }}
                  >
                    {profile.sealChar}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold font-serif-sc xq-text-primary truncate">{profile.nickname}</div>
                    <div className="text-[11.5px] xq-text-muted mt-0.5 truncate font-mono-tabular">
                      {profile.identifierMask} · {session.sync.devices.length} 台设备
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={startEditProfile}
                  aria-label="编辑昵称与印章字"
                  className="min-w-[40px] min-h-[40px] rounded-xl xq-btn-secondary flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Pencil className="w-4 h-4" />
                </button>
              </div>

              {isEditingProfile && (
                <form
                  onSubmit={handleSaveProfile}
                  className="pt-3 border-t flex flex-col gap-2.5"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <div className="grid grid-cols-[1fr_76px] gap-2">
                    <input
                      type="text"
                      maxLength={14}
                      value={draftNickname}
                      onChange={(e) => setDraftNickname(e.target.value)}
                      placeholder="输入棋手昵称"
                      aria-label="棋手昵称"
                      className="min-h-[42px] px-3 rounded-xl xq-elevated border text-xs xq-text-primary focus:outline-none focus:ring-2 focus:ring-[var(--xq-accent-gold)]"
                      style={{ borderColor: 'var(--xq-border-strong)' }}
                    />
                    <input
                      type="text"
                      maxLength={2}
                      value={draftSeal}
                      onChange={(e) => setDraftSeal(e.target.value)}
                      placeholder="印字"
                      aria-label="方印汉字（1到2字）"
                      className="min-h-[42px] px-2 rounded-xl xq-elevated border text-xs text-center font-serif-sc xq-text-primary focus:outline-none focus:ring-2 focus:ring-[var(--xq-accent-gold)]"
                      style={{ borderColor: 'var(--xq-border-strong)' }}
                    />
                  </div>
                  {profileErr && (
                    <div className="text-[11.5px]" style={{ color: 'var(--xq-accent-crimson)' }}>
                      {profileErr}
                    </div>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsEditingProfile(false)}
                      className="min-h-[40px] px-3.5 rounded-xl xq-btn-secondary text-xs cursor-pointer"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      className="min-h-[40px] px-3.5 rounded-xl xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>保存资料</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* 两段清晰切换：棋力档案 | 多端同步 */}
          <div
            className="grid grid-cols-2 gap-1 p-1 rounded-xl xq-surface border shrink-0"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
            role="tablist"
            aria-label="棋手档案板块切换"
          >
            {[
              { id: 'card' as const, label: '棋力档案' },
              { id: 'sync' as const, label: '多端同步' },
            ].map((tab) => {
              const active = activePane === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActivePane(tab.id)}
                  className={`min-h-[40px] px-3 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    active ? 'xq-btn-primary font-semibold' : 'xq-text-secondary hover:text-[var(--xq-text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* 板块一：棋力档案与弱项统计 */}
          {activePane === 'card' && (
            <div className="flex flex-col gap-3.5">
              {/* 段位与 ELO 成长卡片 */}
              <div
                className="rounded-2xl xq-surface border overflow-hidden"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div className="p-4 flex flex-col gap-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <div className="text-[11px] xq-text-muted flex items-center gap-1.5">
                        <Award className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
                        <span>当前棋力段位</span>
                      </div>
                      <div className="text-xl font-bold font-serif-sc xq-text-primary mt-1">
                        {rankInfo.current.name}
                      </div>
                    </div>
                    <div className="text-right font-mono-tabular">
                      <div className="text-[11px] xq-text-muted">ELO 等级分</div>
                      <div
                        className="text-2xl font-extrabold leading-tight mt-0.5"
                        style={{ color: 'var(--xq-accent-gold)' }}
                      >
                        {digest.elo}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div
                      className="w-full h-1.5 rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--xq-bg-hover)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${rankInfo.progressPct}%`,
                          backgroundColor: 'var(--xq-accent-gold)',
                        }}
                      />
                    </div>
                    <div className="text-[11.5px] xq-text-secondary flex items-center justify-between font-mono-tabular">
                      <span>
                        {rankInfo.next
                          ? `距「${rankInfo.next.name}」还差 ${rankInfo.pointsToNext} 分`
                          : '已达最高段位'}
                      </span>
                      <span>峰值 {progress.rankProfile.peakElo}</span>
                    </div>
                  </div>
                </div>

                {/* 四项硬核对局指标 */}
                <div
                  className="grid grid-cols-2 divide-x divide-y border-t font-mono-tabular"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <div className="px-4 py-3">
                    <div className="text-[11px] xq-text-muted">正式评测局数</div>
                    <div className="text-[15px] font-bold xq-text-primary mt-0.5">{digest.rankedGames} 局</div>
                  </div>
                  <div className="px-4 py-3">
                    <div className="text-[11px] xq-text-muted">评测胜率</div>
                    <div className="text-[15px] font-bold xq-text-primary mt-0.5">
                      {digest.rankedGames > 0 ? `${digest.winRatePct}%` : '--'}
                    </div>
                  </div>
                  <div className="px-4 py-3">
                    <div className="text-[11px] xq-text-muted">当前连胜</div>
                    <div className="text-[15px] font-bold xq-text-primary mt-0.5">
                      {progress.rankProfile.winStreak} 局
                    </div>
                  </div>
                  <div className="px-4 py-3">
                    <div className="text-[11px] xq-text-muted">待修错题</div>
                    <div
                      className="text-[15px] font-bold mt-0.5"
                      style={{
                        color:
                          digest.dueMistakeCount > 0
                            ? 'var(--xq-accent-crimson)'
                            : 'var(--xq-accent-jade)',
                      }}
                    >
                      {digest.dueMistakeCount} 道
                    </div>
                  </div>
                </div>
              </div>

              {/* 开·中·残 弱项诊断摘要 */}
              <div
                className="p-4 rounded-2xl xq-surface border flex flex-col gap-3"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold xq-text-primary flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-crimson)' }} />
                    <span>开·中·残 失着分布</span>
                  </div>
                  {weakness && weakness.totalMistakes > 0 && (
                    <span className="text-[11px] font-mono-tabular xq-text-muted">
                      均损 {weakness.avgLossPawns} 兵
                    </span>
                  )}
                </div>

                {weakness && weakness.totalMistakes > 0 ? (
                  <>
                    <div className="grid grid-cols-3 gap-2 font-mono-tabular">
                      {(['opening', 'middlegame', 'endgame'] as const).map((phase) => {
                        const count = weakness.phaseCounts[phase];
                        const isWeakest = weakness.weakestPhase === phase && count > 0;
                        return (
                          <div
                            key={phase}
                            className="rounded-xl xq-elevated px-2.5 py-2 border"
                            style={{
                              borderColor: isWeakest
                                ? 'var(--xq-accent-crimson)'
                                : 'var(--xq-border-subtle)',
                            }}
                          >
                            <div className="text-[10.5px] xq-text-muted">{phaseLabels[phase]}</div>
                            <div
                              className="text-sm font-bold mt-0.5"
                              style={{
                                color: isWeakest
                                  ? 'var(--xq-accent-crimson)'
                                  : 'var(--xq-text-primary)',
                              }}
                            >
                              {count} 处
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        if (onOpenChallengeShortcut) onOpenChallengeShortcut('mistakes');
                        else onNavigateTab('challenge');
                      }}
                      className="w-full min-h-[42px] px-3 rounded-xl xq-btn-engine-on text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <span>进入 3 分钟微实战修补错题</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs xq-text-secondary leading-relaxed">
                      完成 1 次快速测评或实战评测局后，自动生成开中残失分统计。
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateTab('challenge');
                      }}
                      className="min-h-[40px] px-3 rounded-xl xq-btn-secondary text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      去评测
                    </button>
                  </div>
                )}
              </div>

              {/* 我的资产直达列表 */}
              <div
                className="rounded-2xl xq-surface border divide-y overflow-hidden"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (onOpenChallengeShortcut) onOpenChallengeShortcut('mistakes');
                    else onNavigateTab('challenge');
                  }}
                  className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--xq-bg-hover)] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ShieldAlert className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-crimson)' }} />
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium xq-text-primary">错题档案</div>
                      <div className="text-[11px] xq-text-muted font-mono-tabular">
                        累计 {digest.mistakeCount} 道 · 待复习 {digest.dueMistakeCount} 道
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 xq-text-muted shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (onOpenStudioShortcut) onOpenStudioShortcut('archive');
                    else onNavigateTab('studio');
                  }}
                  className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--xq-bg-hover)] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <BookMarked className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium xq-text-primary">珍藏棋谱库</div>
                      <div className="text-[11px] xq-text-muted font-mono-tabular">
                        已保存 {digest.savedGamesCount} 局个人复盘与残局
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 xq-text-muted shrink-0" />
                </button>
              </div>
            </div>
          )}

          {/* 板块二：多端同步与设备管理 */}
          {activePane === 'sync' && (
            <div className="flex flex-col gap-3.5">
              {/* 同步状态与触发操作 */}
              <div
                className="p-4 rounded-2xl xq-surface border flex flex-col gap-3"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div className="flex items-start gap-2.5">
                  <SyncIcon
                    className={`w-4 h-4 shrink-0 mt-0.5 ${syncSummary.spinning ? 'animate-spin' : ''}`}
                    style={{ color: syncSummary.color }}
                  />
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold xq-text-primary">{syncSummary.title}</div>
                    <div className="text-[11.5px] xq-text-secondary mt-0.5 leading-relaxed">
                      {syncSummary.detail}
                    </div>
                  </div>
                </div>

                {session.isLoggedIn ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={session.sync.status === 'syncing'}
                      onClick={() => {
                        setSyncNotice(null);
                        onTriggerSync();
                      }}
                      className="min-h-[44px] px-3 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-65"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${session.sync.status === 'syncing' ? 'animate-spin' : ''}`} />
                      <span>{session.sync.status === 'syncing' ? '同步中…' : '立即同步'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSettings();
                      }}
                      className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <HardDriveDownload className="w-3.5 h-3.5 shrink-0" />
                      <span>本地备份</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenLogin}
                    className="w-full min-h-[44px] rounded-xl xq-btn-primary text-xs font-semibold cursor-pointer"
                  >
                    登录开启手机与桌面端互通
                  </button>
                )}

                {syncNotice && (
                  <div className="text-xs flex items-center gap-1.5" style={{ color: 'var(--xq-accent-jade)' }}>
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{syncNotice}</span>
                  </div>
                )}

                {/* 多端并发冲突决策区 */}
                {session.isLoggedIn && session.sync.status === 'conflict' && session.sync.conflict && (
                  <div
                    className="p-3 rounded-xl xq-elevated border flex flex-col gap-2"
                    style={{ borderColor: 'var(--xq-radar-warn)' }}
                  >
                    <div className="text-xs font-semibold xq-text-primary">
                      远端更新摘要 · {session.sync.conflict.sourceDeviceName}
                    </div>
                    <div className="text-[11.5px] xq-text-secondary font-mono-tabular">
                      云端：{session.sync.conflict.remoteElo} ELO · 珍藏{' '}
                      {session.sync.conflict.remoteSavedGamesCount} 局 · 破关{' '}
                      {session.sync.conflict.remoteSolvedPuzzlesCount} 题
                    </div>
                    <div className="flex flex-col gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          const remoteElo = session.sync.conflict?.remoteElo ?? progress.rankProfile.elo;
                          onResolveConflict('merge');
                          setSyncNotice(
                            `已智能合并双端进度，等级分对齐至 ${Math.max(progress.rankProfile.elo, remoteElo)}`
                          );
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl xq-btn-primary text-xs font-semibold cursor-pointer"
                      >
                        智能合并双端记录（保留全部珍藏与高分）
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const remoteElo = session.sync.conflict?.remoteElo ?? progress.rankProfile.elo;
                          onResolveConflict('cloud-override');
                          setSyncNotice(`已按桌面端档案对齐，等级分同步为 ${remoteElo}`);
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer"
                      >
                        以桌面端档案为准
                      </button>
                    </div>
                  </div>
                )}

                {/* 跨端偏好同步开关 */}
                <div
                  className="pt-3 border-t flex items-center justify-between gap-3"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <button
                    type="button"
                    onClick={() => onToggleSyncPrefs(!session.sync.syncPrefsToCloud)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="text-xs font-medium xq-text-primary">跨端同步对弈与练习参数</div>
                    <div className="text-[11px] xq-text-muted mt-0.5">
                      界面主题与音量按各设备独立保存
                    </div>
                  </button>
                  <ToggleSwitch
                    checked={session.sync.syncPrefsToCloud}
                    onChange={onToggleSyncPrefs}
                    ariaLabel="跨端同步对弈与练习参数"
                  />
                </div>
              </div>

              {/* 互通数据清单 */}
              <div
                className="rounded-2xl xq-surface border overflow-hidden"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div
                  className="px-4 py-3 border-b flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <span className="text-xs font-semibold xq-text-primary">同步数据范围</span>
                  <span className="text-[11px] xq-text-muted">增量合并 · 不覆盖</span>
                </div>
                <div className="divide-y" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  {syncScopeItems.map((item) => (
                    <div key={item.label} className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-medium xq-text-primary">{item.label}</div>
                        <div className="text-[11px] xq-text-muted truncate">{item.detail}</div>
                      </div>
                      <span className="text-xs font-semibold font-mono-tabular xq-text-secondary whitespace-nowrap shrink-0">
                        {item.count}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* 已绑定终端列表 */}
              <div
                className="rounded-2xl xq-surface border overflow-hidden"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div
                  className="px-4 py-3 border-b flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <span className="text-xs font-semibold xq-text-primary">
                    已绑定终端 ({session.sync.devices.length})
                  </span>
                  <span className="text-[11px] xq-text-muted">{platformEnv.label}</span>
                </div>

                <div className="divide-y" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  {session.sync.devices.map((dev) => {
                    const DevIcon = renderDeviceIcon(dev.platform);
                    return (
                      <div key={dev.id} className="px-4 py-3 flex items-center justify-between gap-3 min-h-[56px]">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-9 h-9 rounded-xl xq-elevated border flex items-center justify-center shrink-0"
                            style={{ borderColor: 'var(--xq-border-subtle)' }}
                          >
                            <DevIcon className="w-4 h-4 xq-text-secondary" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold xq-text-primary truncate">
                              {dev.name}
                              {dev.isCurrent && (
                                <span className="font-normal ml-1.5" style={{ color: 'var(--xq-accent-jade)' }}>
                                  · 本机
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] xq-text-muted truncate font-mono-tabular">
                              {dev.appLabel} · {dev.isCurrent ? dev.locationHint : formatSyncRelativeTime(dev.lastActiveAt)}
                            </div>
                          </div>
                        </div>

                        {!dev.isCurrent && session.isLoggedIn && (
                          <button
                            type="button"
                            onClick={() => onRemoveDevice(dev.id)}
                            aria-label={`移除终端 ${dev.name}`}
                            className="min-w-[42px] min-h-[42px] -mr-1.5 rounded-xl xq-text-muted hover:text-[var(--xq-accent-crimson)] flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 底部固定动作栏 */}
        <div
          className="px-4 sm:px-5 pt-3 pb-[calc(0.9rem+env(safe-area-inset-bottom,0px))] border-t flex items-center justify-between gap-2 shrink-0"
          style={{ borderColor: 'var(--xq-border-subtle)', backgroundColor: 'var(--xq-bg-surface)' }}
        >
          {session.isLoggedIn && confirmLogout ? (
            <>
              <span className="text-xs xq-text-secondary truncate">退出后本地棋谱与段位仍保留</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmLogout(false)}
                  className="min-h-[42px] px-3 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmLogout(false);
                    onLogout();
                  }}
                  className="min-h-[42px] px-3.5 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap"
                  style={{ backgroundColor: 'var(--xq-accent-crimson)', color: 'var(--xq-text-on-accent)' }}
                >
                  确认退出
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
                className="min-h-[42px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span>系统设置</span>
              </button>

              {session.isLoggedIn ? (
                <button
                  type="button"
                  onClick={() => setConfirmLogout(true)}
                  className="min-h-[42px] px-3 rounded-xl xq-text-secondary hover:text-[var(--xq-accent-crimson)] text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span>退出登录</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="min-h-[42px] px-3.5 rounded-xl xq-btn-primary text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>账号登录</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
