import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  Coins,
  Laptop,
  LogOut,
  Monitor,
  Pencil,
  RefreshCw,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { getChessMbtiArchetype } from '../data/chessMbti';
import { getLocalDateKey } from '../data/dailyPuzzles';
import { getRankForElo } from '../data/rankSystem';
import { normalizeHabitState, SKILL_PATH_CHAPTERS } from '../data/skillPath';
import {
  AccountSessionState,
  BoardMaterial,
  LinkedDevice,
  MobileTab,
  PieceCraftStyle,
  UserPreferences,
  UserProgress,
} from '../types/xiangqi';
import {
  buildLocalArchiveDigest,
  formatSyncRelativeTime,
} from '../utils/accountSession';
import {
  getEffectiveConsecutiveDays,
  getNextCheckInReward,
  isCheckedInToday,
  normalizePointsWallet,
  POINTS_CONFIG,
} from '../utils/pointsLedger';
import {
  DESKTOP_BACKEND_CONTRACT_ENDPOINTS,
  getBackendConnectionInfo,
} from '../services/backendApi';
import { detectPlatformEnvironment } from '../utils/platformBridge';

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
  onCheckIn: () => { awarded: number; consecutiveDays: number; alreadyCheckedIn: boolean };
}

export const PersonalCenterDrawer: React.FC<PersonalCenterDrawerProps> = ({
  open,
  isOnline,
  session,
  progress,
  prefs,
  initialSection = 'card',
  suppressEscape = false,
  onClose,
  onOpenLogin,
  onUpdateProfile,
  onUpdatePrefs,
  onTriggerSync,
  onToggleSyncPrefs,
  onResolveConflict,
  onRemoveDevice,
  onLogout,
  onOpenSettings,
  onNavigateTab,
  onOpenChallengeShortcut,
  onOpenStudioShortcut,
  onCheckIn,
}) => {
  const [activeSection, setActiveSection] = useState<PersonalCenterSection>(initialSection);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [draftNickname, setDraftNickname] = useState('');
  const [draftSeal, setDraftSeal] = useState('');
  const [profileErr, setProfileErr] = useState<string | null>(null);

  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);

  const digest = useMemo(() => buildLocalArchiveDigest(progress), [progress]);
  const habit = useMemo(() => normalizeHabitState(progress.habitState, progress), [progress]);
  const wallet = useMemo(() => normalizePointsWallet(progress.pointsWallet), [progress.pointsWallet]);
  const todayKey = getLocalDateKey();
  const checkedInToday = useMemo(() => isCheckedInToday(wallet, todayKey), [wallet, todayKey]);
  const consecutiveDays = useMemo(() => getEffectiveConsecutiveDays(wallet, todayKey), [wallet, todayKey]);
  const nextCheckIn = useMemo(() => getNextCheckInReward(wallet, todayKey), [wallet, todayKey]);

  const rankInfo = useMemo(() => getRankForElo(progress.rankProfile.elo), [progress.rankProfile.elo]);
  const archetype = useMemo(() => getChessMbtiArchetype(progress.styleProfile), [progress.styleProfile]);
  const hasStyleData = progress.styleProfile.quizCompleted || progress.styleProfile.gamesSampled > 0;
  const connInfo = useMemo(() => getBackendConnectionInfo(), []);
  const platformEnv = useMemo(() => detectPlatformEnvironment(), []);

  // 今日智能提分处方（基于到期错题、开局背谱、定级实战自动生成下一步最高效训练动作）
  const trainingPrescription = useMemo(() => {
    if (digest.dueMistakeCount > 0) {
      return {
        title: `优先消灭 ${digest.dueMistakeCount} 道到期实战错题`,
        detail: '走对正着后支持继续与 AI 推演 5 回合，把残局胜势转化为真正赢棋',
        cta: '去练错题',
        onAction: () => {
          onClose();
          if (onOpenChallengeShortcut) onOpenChallengeShortcut('mistakes');
          else onNavigateTab('challenge');
        },
      };
    }
    if (digest.openingDrillsCount < 3) {
      return {
        title: '建立主修开局背谱树（防前 12 手吃亏）',
        detail: '前往「专项特训 · 开局背谱」，盲练通关后支持一键续盘实战',
        cta: '去练开局谱',
        onAction: () => {
          onClose();
          if (onOpenChallengeShortcut) onOpenChallengeShortcut('repertoire');
          else onNavigateTab('challenge');
        },
      };
    }
    return {
      title: '挑战今日「每日一局」与定级升段赛',
      detail: '保持中残局算杀敏锐度，对弈复盘自动检测开局脱谱点',
      cta: '去破今日局',
      onAction: () => {
        onClose();
        if (onOpenChallengeShortcut) onOpenChallengeShortcut('daily');
        else onNavigateTab('challenge');
      },
    };
  }, [digest.dueMistakeCount, digest.openingDrillsCount, onClose, onNavigateTab, onOpenChallengeShortcut]);

  useEffect(() => {
    if (!open) {
      setIsEditingProfile(false);
      setProfileErr(null);
      setSyncNotice(null);
      setConfirmLogout(false);
      return;
    }
    setActiveSection(initialSection);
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
      setProfileErr('雅号不能为空');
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
        title: '尚未登录云端账号',
        detail: '登录后可自动将珍藏棋谱、错题本与训练进度与桌面客户端实时互通',
      };
    }
    if (session.sync.status === 'syncing') {
      return {
        icon: RefreshCw,
        color: 'var(--xq-accent-gold)',
        title: '正在与桌面端云档案校验合并...',
        detail: '采用增量合并规则，确保本地棋谱与错题记录安全对齐',
        spinning: true,
      };
    }
    if (session.sync.status === 'conflict' && session.sync.conflict) {
      return {
        icon: AlertTriangle,
        color: 'var(--xq-radar-warn)',
        title: `检测到多端版本冲突（来自 ${session.sync.conflict.sourceDeviceName}）`,
        detail: '桌面端存在新产生的复盘与残局记录，请在下方选择合并策略',
      };
    }
    if (!isOnline || session.sync.status === 'offline') {
      return {
        icon: CloudOff,
        color: 'var(--xq-accent-amber)',
        title: `离线模式 · 待传变更 ${Math.max(1, session.sync.pendingChangesCount)} 项`,
        detail: '所有练习与摆盘已安全保存本机，联网后将自动续传至桌面端',
      };
    }
    if (session.sync.status === 'synced') {
      return {
        icon: CheckCircle2,
        color: 'var(--xq-accent-jade)',
        title: `已云端备份 · ${formatSyncRelativeTime(session.sync.lastSyncedAt)}`,
        detail: `已关联 ${session.sync.devices.length} 台设备 · 桌面版可随时拉取最新书房档案`,
      };
    }
    return {
      icon: Cloud,
      color: 'var(--xq-accent-gold)',
      title: '本地与云端书房就绪',
      detail: '点击下方按钮可立即触发一次 Web 与桌面端双向增量校对',
    };
  };

  const syncSummary = renderSyncSummary();
  const SyncIcon = syncSummary.icon;

  const sectionTabs: { id: PersonalCenterSection; label: string }[] = [
    { id: 'card', label: '学习档案' },
    { id: 'wallet', label: '荣誉工坊' },
    { id: 'sync', label: '统一账号与备份' },
  ];

  const dailyTasks = [
    {
      id: 'daily_play',
      title: '完成 1 局对弈（≥10 手）',
      reward: POINTS_CONFIG.DAILY_TASK_REWARDS.daily_play,
      done: Boolean(wallet.dailyTasksClaimed[`${todayKey}:daily_play`]),
      tab: 'play' as MobileTab,
      shortcut: undefined,
      cta: '去对弈',
    },
    {
      id: 'daily_puzzle',
      title: '攻克今日「每日一局」',
      reward: POINTS_CONFIG.DAILY_TASK_REWARDS.daily_puzzle,
      done: Boolean(wallet.dailyTasksClaimed[`${todayKey}:daily_puzzle`]),
      tab: 'challenge' as MobileTab,
      shortcut: 'daily' as const,
      cta: '去破关',
    },
    {
      id: 'daily_mistake',
      title: '错题本巩固练对 1 题',
      reward: POINTS_CONFIG.DAILY_TASK_REWARDS.daily_mistake,
      done: Boolean(wallet.dailyTasksClaimed[`${todayKey}:daily_mistake`]),
      tab: 'challenge' as MobileTab,
      shortcut: 'mistakes' as const,
      cta: '去复习',
    },
  ];

  const formatTxTime = (ts: number) => {
    const d = new Date(ts);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${mi}`;
  };

  const syncScopeItems: { label: string; count: string; detail: string }[] = [
    { label: '珍藏棋谱库', count: `${digest.savedGamesCount} 局`, detail: '实战对弈、拆棋复盘与局面编辑自存棋谱' },
    { label: '错题复习盒', count: `${digest.mistakeCount} 道`, detail: '间隔记忆盒子状态与复盘记录' },
    { label: '专项特训（残局与背谱）', count: `${digest.solvedPuzzlesCount} 题 · ${digest.openingDrillsCount} 套`, detail: '破关步数、杀法连击与多分支开局掌握度' },
    { label: '棋力档案与棋风', count: `${digest.elo} 分`, detail: '实战自测段位成长与四维棋风画像' },
    { label: '荣誉积分账本', count: `${wallet.balance} 分`, detail: `乐观锁版本 v${wallet.syncMeta.version} · 收支与连签状态` },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="个人中心"
      className="fixed inset-0 z-50 flex items-end lg:items-stretch lg:justify-end animate-backdrop-fade backdrop-blur-[2px]"
      style={{ backgroundColor: 'var(--xq-bg-backdrop)' }}
      onClick={onClose}
    >
      <div
        className="w-full lg:w-[448px] lg:max-w-[92vw] max-h-[89dvh] lg:max-h-none lg:h-full rounded-t-3xl lg:rounded-none border-t lg:border-t-0 lg:border-l shadow-2xl flex flex-col xq-elevated animate-sheet-up lg:animate-drawer-right overflow-hidden"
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
            <h2 className="text-base font-bold font-serif-sc xq-text-primary truncate">个人书房 · 积分与云同步</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭个人中心"
            className="min-w-[44px] min-h-[44px] -mr-1.5 rounded-xl xq-btn-secondary flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体滚动区 */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 pt-4 pb-4 flex flex-col gap-4">
          {/* 身份卡片区（游客态 vs 已登录态） */}
          {!session.isLoggedIn || !profile ? (
            <div
              className="p-3.5 rounded-2xl xq-surface border flex items-center justify-between gap-3"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-12 h-12 rounded-xl border border-dashed flex items-center justify-center font-serif-sc text-lg font-bold shrink-0 xq-text-secondary"
                  style={{ borderColor: 'var(--xq-border-strong)', backgroundColor: 'var(--xq-bg-elevated)' }}
                >
                  客
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold xq-text-primary truncate">本机离线档案</div>
                  <div className="text-[11px] xq-text-secondary mt-0.5 truncate">
                    登录即可与桌面端自动云互通棋谱与进度
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenLogin}
                className="min-h-[44px] px-3.5 rounded-xl xq-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                立即登录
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
                    className="w-12 h-12 rounded-xl flex items-center justify-center font-serif-sc text-xl font-bold shrink-0 select-none shadow-xs"
                    style={{
                      backgroundColor: 'var(--xq-eval-red)',
                      color: 'var(--xq-text-on-accent)',
                    }}
                  >
                    {profile.sealChar}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold font-serif-sc xq-text-primary truncate">{profile.nickname}</div>
                    <div className="text-[11px] xq-text-secondary mt-0.5 truncate">
                      <span>云同步账号</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono-tabular">{profile.identifierMask}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono-tabular">{session.sync.devices.length} 台设备</span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={startEditProfile}
                  aria-label="编辑雅号与印章字"
                  className="min-w-[44px] min-h-[44px] rounded-xl xq-btn-secondary flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Pencil className="w-4 h-4" />
                </button>
              </div>

              {isEditingProfile && (
                <form
                  onSubmit={handleSaveProfile}
                  className="pt-2.5 border-t flex flex-col gap-2"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <div className="grid grid-cols-[1fr_76px] gap-2">
                    <input
                      type="text"
                      maxLength={14}
                      value={draftNickname}
                      onChange={(e) => setDraftNickname(e.target.value)}
                      placeholder="输入棋友雅号"
                      aria-label="棋友雅号"
                      className="min-h-[42px] px-2.5 rounded-lg xq-elevated border text-xs xq-text-primary focus:outline-none focus:ring-2 focus:ring-[var(--xq-accent-gold)]"
                      style={{ borderColor: 'var(--xq-border-strong)' }}
                    />
                    <input
                      type="text"
                      maxLength={2}
                      value={draftSeal}
                      onChange={(e) => setDraftSeal(e.target.value)}
                      placeholder="印字"
                      aria-label="方印汉字（1到2字）"
                      className="min-h-[42px] px-2 rounded-lg xq-elevated border text-xs text-center font-serif-sc xq-text-primary focus:outline-none focus:ring-2 focus:ring-[var(--xq-accent-gold)]"
                      style={{ borderColor: 'var(--xq-border-strong)' }}
                    />
                  </div>
                  {profileErr && (
                    <div className="text-[11px]" style={{ color: 'var(--xq-accent-crimson)' }}>
                      {profileErr}
                    </div>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsEditingProfile(false)}
                      className="min-h-[42px] px-3.5 rounded-lg xq-btn-secondary text-xs cursor-pointer"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      className="min-h-[42px] px-3.5 rounded-lg xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>保存名片</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* 三段工具导航 */}
          <div
            className="grid grid-cols-3 gap-1 p-1 rounded-xl xq-surface border shrink-0"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
            role="tablist"
            aria-label="个人中心板块切换"
          >
            {sectionTabs.map((tab) => {
              const active = activeSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveSection(tab.id)}
                  className={`min-h-[42px] px-1.5 sm:px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active ? 'xq-btn-primary font-semibold' : 'xq-text-secondary hover:text-[var(--xq-text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* 板块一：学习档案名片 */}
          {activeSection === 'card' && (
            <div className="flex flex-col divide-y rounded-2xl xq-surface border" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              {/* 自测棋力与进度 */}
              <div className="p-4 flex flex-col gap-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <div className="text-[11px] xq-text-muted">实战练棋自测段位</div>
                    <div className="text-lg font-bold font-serif-sc xq-text-primary mt-0.5">
                      {rankInfo.current.name}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-bold font-mono-tabular" style={{ color: 'var(--xq-accent-gold)' }}>
                      {digest.elo}
                    </div>
                    <div className="text-[11px] xq-text-muted font-mono-tabular">
                      历史峰值 {progress.rankProfile.peakElo} 分
                    </div>
                  </div>
                </div>
                <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--xq-bg-hover)' }}>
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${rankInfo.progressPct}%`,
                      backgroundColor: 'var(--xq-accent-gold)',
                    }}
                  />
                </div>
                <div className="text-[11px] xq-text-secondary flex items-center justify-between font-mono-tabular">
                  <span>{rankInfo.next ? `距「${rankInfo.next.name}」还差 ${rankInfo.pointsToNext} 分` : '已达最高宗师段位'}</span>
                  <span>{rankInfo.progressPct}%</span>
                </div>
              </div>

              {/* 棋风画像 */}
              <div className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] xq-text-muted">象棋风格画像</div>
                  {hasStyleData ? (
                    <>
                      <div className="text-sm font-bold font-serif-sc xq-text-primary mt-0.5 truncate">
                        {archetype.code} · {archetype.title}
                      </div>
                      <div className="text-[11px] xq-text-secondary mt-0.5 truncate">{archetype.tagline}</div>
                    </>
                  ) : (
                    <div className="text-xs xq-text-secondary mt-0.5">完成几盘对弈或 4 题评测后自动生成</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateTab('play');
                  }}
                  className="min-h-[44px] px-3 rounded-lg xq-btn-secondary text-xs font-medium whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer"
                >
                  <span>{hasStyleData ? '对弈页详情' : '去测棋风'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* 四项训练核心指标 */}
              <div className="grid grid-cols-2 divide-x divide-y" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                <div className="p-3.5">
                  <div className="text-[11px] xq-text-muted">实战定级局数</div>
                  <div className="text-base font-bold font-mono-tabular xq-text-primary mt-0.5">
                    {digest.rankedGames} 局
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] xq-text-muted">实战胜率</div>
                  <div className="text-base font-bold font-mono-tabular xq-text-primary mt-0.5">
                    {digest.rankedGames > 0 ? `${digest.winRatePct}%` : '--'}
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] xq-text-muted">杀法连击纪录</div>
                  <div className="text-base font-bold font-mono-tabular xq-text-primary mt-0.5">
                    {digest.puzzleStreakBest} 关
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] xq-text-muted">修业连胜火苗</div>
                  <div className="text-base font-bold font-mono-tabular xq-text-primary mt-0.5">
                    {Math.max(habit.streakDays, digest.dailyBestStreak)} 天
                  </div>
                </div>
              </div>

              {/* 五卷朱砂方印藏品架 */}
              <div className="p-4 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] xq-text-muted">专项闯关 · 朱砂印谱藏品</span>
                  <span className="text-[11px] font-mono-tabular xq-text-secondary">
                    已钤印 {habit.collectedSeals.length}/{SKILL_PATH_CHAPTERS.length} 枚
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {SKILL_PATH_CHAPTERS.map((ch) => {
                    const unlocked = habit.collectedSeals.includes(ch.seal.id);
                    return (
                      <div
                        key={ch.seal.id}
                        title={unlocked ? `${ch.seal.name}：${ch.seal.description}` : `通关${ch.volumeLabel}解锁「${ch.seal.name}」`}
                        className="py-2 px-1 rounded-xl border-2 flex flex-col items-center justify-center gap-0.5 select-none"
                        style={{
                          borderColor: unlocked ? 'var(--xq-eval-red)' : 'var(--xq-border-subtle)',
                          color: unlocked ? 'var(--xq-eval-red)' : 'var(--xq-text-muted)',
                          backgroundColor: unlocked ? 'var(--xq-bg-elevated)' : 'transparent',
                          opacity: unlocked ? 1 : 0.48,
                        }}
                      >
                        <span className="font-serif-sc font-black text-sm leading-none">{ch.seal.sealText}</span>
                        <span className="text-[9px] truncate max-w-full">{ch.volumeLabel}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 今日智能提分处方 */}
              <div className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold" style={{ color: 'var(--xq-accent-jade)' }}>
                    今日智能提分处方
                  </div>
                  <div className="text-xs font-bold xq-text-primary mt-0.5 truncate">
                    {trainingPrescription.title}
                  </div>
                  <div className="text-[11px] xq-text-secondary mt-0.5 line-clamp-1">
                    {trainingPrescription.detail}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={trainingPrescription.onAction}
                  className="min-h-[44px] px-3 rounded-lg xq-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer"
                >
                  <span>{trainingPrescription.cta}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* 快捷工具直达 */}
              <div className="p-3.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (onOpenChallengeShortcut) onOpenChallengeShortcut('mistakes');
                    else onNavigateTab('challenge');
                  }}
                  className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap truncate"
                >
                  错题复习 ({digest.dueMistakeCount} 待练)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (onOpenStudioShortcut) onOpenStudioShortcut('archive');
                    else onNavigateTab('studio');
                  }}
                  className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap truncate"
                >
                  珍藏棋谱 ({digest.savedGamesCount} 局)
                </button>
              </div>
            </div>
          )}

          {/* 板块二：器物与荣誉工坊（复盘与提示已全面免费） */}
          {activeSection === 'wallet' && (
            <div className="flex flex-col gap-3.5">
              {/* 余额与全功能免费畅享声明 */}
              <div
                className="rounded-2xl xq-surface border overflow-hidden"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] xq-text-muted flex items-center gap-1">
                      <Coins className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
                      <span>当前荣誉积分</span>
                    </div>
                    <div className="text-2xl font-bold font-mono-tabular mt-0.5" style={{ color: 'var(--xq-accent-gold)' }}>
                      {wallet.balance}
                    </div>
                  </div>
                  <div className="text-right font-mono-tabular text-[11px] xq-text-secondary leading-relaxed">
                    <div>累计获赠 {wallet.totalEarned}</div>
                    <div>连签 {consecutiveDays} 天</div>
                  </div>
                </div>

                <div
                  className="px-4 py-2.5 border-t text-xs flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--xq-border-subtle)', backgroundColor: 'var(--xq-bg-elevated)' }}
                >
                  <span className="font-semibold" style={{ color: 'var(--xq-accent-jade)' }}>
                    带教复盘 · 残局正着 · AI 支招已 100% 免费开放
                  </span>
                  <span className="text-[11px] xq-text-muted shrink-0">积分专用于解锁东方器物</span>
                </div>
              </div>

              {/* 东方器物与名木工坊（积分荣誉解锁与一键佩戴） */}
              {prefs && onUpdatePrefs && (
                <div
                  className="p-4 rounded-2xl xq-surface border flex flex-col gap-3"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold xq-text-primary">东方器物与名木工坊</span>
                    <span className="text-[11px] font-mono-tabular xq-text-muted">达标积分即可永久佩戴</span>
                  </div>

                  <div>
                    <div className="text-[11px] xq-text-muted mb-1.5">棋盘案头材质</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'xuanpaper' as BoardMaterial, label: '温润宣纸', req: 0 },
                          { id: 'nanmu' as BoardMaterial, label: '金丝楠木', req: 100 },
                          { id: 'qinghua' as BoardMaterial, label: '青花素笺', req: 150 },
                        ] as const
                      ).map((item) => {
                        const unlocked = wallet.totalEarned >= item.req || wallet.balance >= item.req;
                        const active = prefs.boardMaterial === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={!unlocked}
                            onClick={() => onUpdatePrefs({ boardMaterial: item.id })}
                            className={`min-h-[48px] px-2 py-1.5 rounded-xl border text-center flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                              active ? 'xq-btn-primary' : 'xq-elevated'
                            }`}
                            style={!active ? { borderColor: 'var(--xq-border-subtle)' } : undefined}
                          >
                            <span className="text-xs font-serif-sc font-bold">{item.label}</span>
                            <span className="text-[10px] font-mono-tabular opacity-85">
                              {active ? '已装备' : unlocked ? '可装备' : `需 ${item.req} 分`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] xq-text-muted mb-1.5">棋子篆刻工艺</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'boxwood-ebony' as PieceCraftStyle, label: '黄杨木雕', req: 0 },
                          { id: 'ebony-gilt' as PieceCraftStyle, label: '紫檀阴刻', req: 120 },
                          { id: 'jade-white' as PieceCraftStyle, label: '羊脂白玉', req: 180 },
                        ] as const
                      ).map((item) => {
                        const unlocked = wallet.totalEarned >= item.req || wallet.balance >= item.req;
                        const active = prefs.pieceCraft === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={!unlocked}
                            onClick={() => onUpdatePrefs({ pieceCraft: item.id })}
                            className={`min-h-[48px] px-2 py-1.5 rounded-xl border text-center flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                              active ? 'xq-btn-primary' : 'xq-elevated'
                            }`}
                            style={!active ? { borderColor: 'var(--xq-border-subtle)' } : undefined}
                          >
                            <span className="text-xs font-serif-sc font-bold">{item.label}</span>
                            <span className="text-[10px] font-mono-tabular opacity-85">
                              {active ? '已装备' : unlocked ? '可装备' : `需 ${item.req} 分`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* 七日连签日历 */}
              <div
                className="p-4 rounded-2xl xq-surface border flex flex-col gap-3"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <CalendarCheck2 className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
                    <span className="text-xs font-semibold xq-text-primary">七日连签阶梯礼</span>
                  </div>
                  <span className="text-[11px] font-mono-tabular xq-text-secondary">
                    {consecutiveDays > 0 ? `已连续 ${consecutiveDays}/7 天` : '今日可领第 1 天奖励'}
                  </span>
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {POINTS_CONFIG.CHECKIN_CYCLE_REWARDS.map((amt, idx) => {
                    const dayNum = idx + 1;
                    const done = dayNum <= consecutiveDays;
                    const isNextToday = !checkedInToday && dayNum === nextCheckIn.nextCycleDay;
                    return (
                      <div
                        key={dayNum}
                        className="py-2 px-0.5 rounded-lg border text-center flex flex-col items-center justify-center gap-0.5"
                        style={{
                          borderColor: isNextToday
                            ? 'var(--xq-accent-gold)'
                            : done
                            ? 'var(--xq-accent-jade)'
                            : 'var(--xq-border-subtle)',
                          backgroundColor: done || isNextToday ? 'var(--xq-bg-elevated)' : 'transparent',
                        }}
                      >
                        <span className="text-[10px] xq-text-muted">D{dayNum}</span>
                        <span
                          className="text-[11px] font-mono-tabular font-bold"
                          style={{
                            color: done
                              ? 'var(--xq-accent-jade)'
                              : isNextToday
                              ? 'var(--xq-accent-gold)'
                              : 'var(--xq-text-primary)',
                          }}
                        >
                          +{amt}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={checkedInToday}
                  onClick={() => onCheckIn()}
                  className="w-full min-h-[44px] rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 disabled:cursor-default"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {checkedInToday
                      ? `今日已签到（已连签 ${consecutiveDays} 天）`
                      : `立即每日签到 · 领取 +${nextCheckIn.rewardAmount} 积分`}
                  </span>
                </button>
              </div>

              {/* 每日任务 */}
              <div
                className="rounded-2xl xq-surface border overflow-hidden"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div
                  className="px-4 py-2.5 border-b flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <span className="text-xs font-semibold xq-text-primary">每日赚分任务</span>
                  <span className="text-[11px] xq-text-muted">00:00 自动刷新</span>
                </div>
                <div className="divide-y" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  {dailyTasks.map((task) => (
                    <div key={task.id} className="px-4 py-2.5 flex items-center justify-between gap-2 min-h-[52px]">
                      <div className="min-w-0">
                        <div className="text-xs font-medium xq-text-primary truncate">{task.title}</div>
                        <div className="text-[11px] font-mono-tabular mt-0.5" style={{ color: 'var(--xq-accent-jade)' }}>
                          +{task.reward} 积分
                        </div>
                      </div>
                      {task.done ? (
                        <span
                          className="text-xs font-semibold flex items-center gap-1 shrink-0 whitespace-nowrap"
                          style={{ color: 'var(--xq-accent-jade)' }}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>已完成</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            if (task.shortcut && onOpenChallengeShortcut) {
                              onOpenChallengeShortcut(task.shortcut);
                            } else {
                              onNavigateTab(task.tab);
                            }
                          }}
                          className="min-h-[40px] px-3 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {task.cta}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* 永久免费护航说明 */}
              <div className="px-1 text-[11px] xq-text-muted leading-relaxed">
                棋道破冰 12 关、错题本复习、丢子预警、大子防白送与棋社作业保持永久免费，超额算力才消耗积分。
              </div>

              {/* 积分收支流水 */}
              <div
                className="rounded-2xl xq-surface border overflow-hidden"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div
                  className="px-4 py-2.5 border-b flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <span className="text-xs font-semibold xq-text-primary">近期收支流水</span>
                  <span className="text-[10px] font-mono-tabular xq-text-muted">
                    荣誉账本 v{wallet.syncMeta.version} · {wallet.syncMeta.pendingSync ? '待同步' : '已对齐'}
                  </span>
                </div>
                {wallet.ledger.length === 0 ? (
                  <div className="py-6 text-center text-xs xq-text-muted">暂无积分变动记录</div>
                ) : (
                  <div className="divide-y max-h-60 overflow-y-auto" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                    {wallet.ledger.slice(0, 30).map((tx) => {
                      const isEarn = tx.type === 'earn';
                      const isSpend = tx.type === 'spend';
                      const amtColor = isEarn
                        ? 'var(--xq-accent-jade)'
                        : isSpend
                        ? 'var(--xq-eval-red)'
                        : 'var(--xq-accent-gold)';
                      const amtLabel = isEarn
                        ? `+${tx.amount}`
                        : isSpend
                        ? `${tx.amount}`
                        : '免费额度';
                      return (
                        <div key={tx.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-xs font-medium xq-text-primary truncate">{tx.title}</div>
                            <div className="text-[10px] font-mono-tabular xq-text-muted mt-0.5">
                              {formatTxTime(tx.createdAt)} · 余 {tx.balanceAfter}
                            </div>
                          </div>
                          <span
                            className="text-xs font-mono-tabular font-bold shrink-0 whitespace-nowrap"
                            style={{ color: amtColor }}
                          >
                            {amtLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 板块三：Web 与桌面端云同步与设备矩阵 */}
          {activeSection === 'sync' && (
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
                    <div className="text-xs font-semibold xq-text-primary">{syncSummary.title}</div>
                    <div className="text-[11px] xq-text-secondary mt-0.5 leading-relaxed">{syncSummary.detail}</div>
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
                      <span>{session.sync.status === 'syncing' ? '同步中...' : '立即同步档案'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSettings();
                      }}
                      className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
                    >
                      本地备份导出/导入
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenLogin}
                    className="w-full min-h-[44px] rounded-xl xq-btn-primary text-xs font-semibold cursor-pointer"
                  >
                    登录开启 Web 与桌面端统一账号互通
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
                    <div className="text-[11px] xq-text-secondary font-mono-tabular">
                      云端：{session.sync.conflict.remoteElo} 分 · 珍藏 {session.sync.conflict.remoteSavedGamesCount} 局 · 破关{' '}
                      {session.sync.conflict.remoteSolvedPuzzlesCount} 题
                    </div>
                    <div className="flex flex-col gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          const remoteElo = session.sync.conflict?.remoteElo ?? progress.rankProfile.elo;
                          onResolveConflict('merge');
                          setSyncNotice(`已智能合并双端进度，段位分对齐至 ${Math.max(progress.rankProfile.elo, remoteElo)} 分`);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-lg xq-btn-primary text-xs font-semibold cursor-pointer"
                      >
                        智能合并双端进度（保留全部珍藏与高分）
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const remoteElo = session.sync.conflict?.remoteElo ?? progress.rankProfile.elo;
                          onResolveConflict('cloud-override');
                          setSyncNotice(`已按桌面端云档案对齐，段位分同步为 ${remoteElo} 分`);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer"
                      >
                        以桌面端云档案为准
                      </button>
                    </div>
                  </div>
                )}

                {/* 同步粒度偏好 */}
                <label
                  className="pt-2.5 border-t flex items-center justify-between gap-3 cursor-pointer min-h-[44px]"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium xq-text-primary">跨端同步练习参数（AI 难度与辅助设置）</div>
                    <div className="text-[11px] xq-text-muted">护眼主题、音量及桌面窗口布局按本机独立保存</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={session.sync.syncPrefsToCloud}
                    onChange={(e) => onToggleSyncPrefs(e.target.checked)}
                    className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0 cursor-pointer"
                  />
                </label>
              </div>

              {/* 互通数据范围清单 */}
              <div
                className="rounded-2xl xq-surface border overflow-hidden"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div
                  className="px-4 py-3 border-b flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <span className="text-xs font-semibold xq-text-primary">桌面端与 Web 互通数据清单</span>
                  <span className="text-[11px] xq-text-muted">全功能免费同步</span>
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

              {/* 关联设备与桌面版统一账号桥接卡 */}
              <div
                className="rounded-2xl xq-surface border overflow-hidden"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div
                  className="px-4 py-3 border-b flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <span className="text-xs font-semibold xq-text-primary">
                    桌面版统一账号桥接 · 已绑定终端 ({session.sync.devices.length})
                  </span>
                  <span className="text-[11px] font-mono-tabular xq-text-muted">
                    {platformEnv.label} · {connInfo.protocolVersion}
                  </span>
                </div>

                <div className="divide-y" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  {session.sync.devices.map((dev) => {
                    const DevIcon = renderDeviceIcon(dev.platform);
                    return (
                      <div key={dev.id} className="px-4 py-3 flex items-center justify-between gap-3 min-h-[58px]">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-9 h-9 rounded-lg xq-elevated border flex items-center justify-center shrink-0"
                            style={{ borderColor: 'var(--xq-border-subtle)' }}
                          >
                            <DevIcon className="w-4 h-4 xq-text-secondary" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold xq-text-primary truncate">
                              {dev.name}
                              {dev.isCurrent && (
                                <span className="font-normal ml-1.5" style={{ color: 'var(--xq-accent-jade)' }}>
                                  · 当前本机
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
                            aria-label={`移除设备 ${dev.name}`}
                            className="min-w-[44px] min-h-[44px] -mr-1.5 rounded-xl xq-text-muted hover:text-[var(--xq-accent-crimson)] flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="divide-y border-t" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  {DESKTOP_BACKEND_CONTRACT_ENDPOINTS.map((ep) => (
                    <div key={ep.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-medium xq-text-primary">{ep.title}</div>
                        <div className="text-[10px] font-mono-tabular xq-text-muted truncate">
                          {ep.method} {ep.path}
                        </div>
                      </div>
                      <span className="text-[11px] font-mono-tabular xq-text-secondary shrink-0">
                        双端同契约
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 底部动作栏 */}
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
                  className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmLogout(false);
                    onLogout();
                  }}
                  className="min-h-[44px] px-3.5 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap"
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
                className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span>棋具与系统设置</span>
              </button>

              {session.isLoggedIn ? (
                <button
                  type="button"
                  onClick={() => setConfirmLogout(true)}
                  className="min-h-[44px] px-3 rounded-xl xq-text-secondary hover:text-[var(--xq-accent-crimson)] text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span>退出登录</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="min-h-[44px] px-3.5 rounded-xl xq-btn-primary text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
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
