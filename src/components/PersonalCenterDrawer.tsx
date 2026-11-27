import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookMarked,
  CalendarCheck2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Cloud,
  CloudOff,
  Coins,
  Laptop,
  LogOut,
  Monitor,
  Pencil,
  RefreshCw,
  ShieldAlert,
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
import {
  getEffectiveConsecutiveDays,
  getNextCheckInReward,
  normalizePointsWallet,
  POINTS_CONFIG,
} from '../utils/pointsLedger';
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

function formatLedgerDate(ts: number): string {
  const dt = new Date(ts);
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${m}-${d} ${hh}:${mm}`;
}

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
  onNavigateTab,
  onOpenChallengeShortcut,
  onOpenStudioShortcut,
  onCheckIn,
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
  const [checkInNotice, setCheckInNotice] = useState<string | null>(null);
  const [ledgerExpanded, setLedgerExpanded] = useState(false);

  const digest = useMemo(() => buildLocalArchiveDigest(progress), [progress]);
  const rankInfo = useMemo(() => getRankForElo(progress.rankProfile.elo), [progress.rankProfile.elo]);
  const weakness = useMemo(
    () => analyzeMistakeWeaknessProfile(progress.mistakeBook),
    [progress.mistakeBook]
  );
  const platformEnv = useMemo(() => detectPlatformEnvironment(), []);

  const wallet = useMemo(() => normalizePointsWallet(progress.pointsWallet), [progress.pointsWallet]);
  const nextCheckIn = useMemo(() => getNextCheckInReward(wallet), [wallet]);
  const consecutiveDays = useMemo(() => getEffectiveConsecutiveDays(wallet), [wallet]);
  const recentLedger = useMemo(() => wallet.ledger.slice(0, 5), [wallet.ledger]);

  useEffect(() => {
    if (!open) {
      setIsEditingProfile(false);
      setProfileErr(null);
      setSyncNotice(null);
      setConfirmLogout(false);
      setCheckInNotice(null);
      setLedgerExpanded(false);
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

  const handleDailyCheckInClick = () => {
    if (!onCheckIn || nextCheckIn.alreadyCheckedIn) return;
    const res = onCheckIn();
    if (!res.alreadyCheckedIn && res.awarded > 0) {
      setCheckInNotice(
        res.consecutiveDays === 7
          ? `满签达成！到账 +${res.awarded} 积分`
          : `签到成功，到账 +${res.awarded} 积分（连续第 ${res.consecutiveDays} 天）`
      );
    }
  };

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
        title: '未登录账号',
        detail: '登录后可自动同步收藏棋谱、错题与段位战绩',
        spinning: false,
      };
    }
    if (session.sync.status === 'syncing') {
      return {
        icon: RefreshCw,
        color: 'var(--xq-accent-gold)',
        title: '正在同步云端记录…',
        detail: '自动合并你的棋谱、错题与段位战绩',
        spinning: true,
      };
    }
    if (session.sync.status === 'conflict' && session.sync.conflict) {
      return {
        icon: AlertTriangle,
        color: 'var(--xq-radar-warn)',
        title: `${session.sync.conflict.sourceDeviceName} 有新记录`,
        detail: '请选择保留双端全部记录，或以另一台设备为准',
        spinning: false,
      };
    }
    if (!isOnline || session.sync.status === 'offline') {
      return {
        icon: CloudOff,
        color: 'var(--xq-accent-amber)',
        title: `网络离线 · ${Math.max(1, session.sync.pendingChangesCount)} 项待同步`,
        detail: '记录已保存在本机，联网后自动同步',
        spinning: false,
      };
    }
    if (session.sync.status === 'synced') {
      return {
        icon: CheckCircle2,
        color: 'var(--xq-accent-jade)',
        title: `已同步 · ${formatSyncRelativeTime(session.sync.lastSyncedAt)}`,
        detail: `已关联 ${session.sync.devices.length} 台设备`,
        spinning: false,
      };
    }
    return {
      icon: Cloud,
      color: 'var(--xq-accent-gold)',
      title: '云端同步已就绪',
      detail: '可随时同步手机与电脑端记录',
      spinning: false,
    };
  };

  const syncSummary = renderSyncSummary();
  const SyncIcon = syncSummary.icon;

  const syncScopeItems: { label: string; count: string; detail: string }[] = [
    { label: '收藏棋谱', count: `${digest.savedGamesCount} 局`, detail: '对局与复盘收藏' },
    { label: '错题档案', count: `${digest.mistakeCount} 道`, detail: '实战漏着与复习进度' },
    { label: '段位战绩', count: `${digest.elo} 分`, detail: '棋力分、历史最高与连胜' },
    { label: '专题练习', count: `${digest.solvedPuzzlesCount} 题`, detail: '杀法、残局与开局进度' },
  ];

  const phaseLabels: Record<'opening' | 'middlegame' | 'endgame', string> = {
    opening: '开局',
    middlegame: '中局',
    endgame: '残局',
  };

  const completedCycleCount = nextCheckIn.alreadyCheckedIn
    ? Math.max(1, consecutiveDays)
    : consecutiveDays >= 7
    ? 0
    : consecutiveDays;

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
        className="w-full lg:w-[440px] lg:max-w-[92vw] max-h-[92dvh] lg:max-h-none lg:h-full rounded-t-3xl lg:rounded-none border-t lg:border-t-0 lg:border-l shadow-2xl flex flex-col xq-elevated animate-sheet-up lg:animate-drawer-right overflow-hidden"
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
          <div className="min-w-0 flex items-center gap-2.5">
            <h2 className="text-[15.5px] font-bold font-serif-sc xq-text-primary truncate">个人中心</h2>
            <span className="text-[11.5px] xq-text-muted font-mono-tabular whitespace-nowrap">
              {rankInfo.current.name} · {digest.elo}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭个人中心"
            className="min-w-[40px] min-h-[40px] -mr-1.5 rounded-xl xq-btn-secondary flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体滚动区 */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 pt-4 pb-5 flex flex-col gap-3.5">
          {/* 1. 顶部身份 + 每日签到集成卡片（单层海拔，细线分隔） */}
          <div
            className="rounded-2xl xq-surface border overflow-hidden"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            {/* 身份行 */}
            <div className="p-3.5 sm:p-4">
              {!session.isLoggedIn || !profile ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-11 h-11 rounded-xl border flex items-center justify-center font-serif-sc text-base font-bold shrink-0 xq-text-secondary"
                      style={{
                        borderColor: 'var(--xq-border-strong)',
                        backgroundColor: 'var(--xq-bg-elevated)',
                      }}
                    >
                      客
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold xq-text-primary truncate">游客棋友</div>
                      <div className="text-[11.5px] xq-text-muted mt-0.5 truncate">
                        本机积分与收藏已保存 · 登录后跨端同步
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenLogin}
                    className="min-h-[40px] px-3.5 rounded-xl xq-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    登录同步
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-11 h-11 rounded-xl flex items-center justify-center font-serif-sc text-lg font-bold shrink-0 select-none"
                        style={{
                          backgroundColor: 'var(--xq-eval-red)',
                          color: 'var(--xq-text-on-accent)',
                        }}
                      >
                        {profile.sealChar}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold font-serif-sc xq-text-primary truncate">
                          {profile.nickname}
                        </div>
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
            </div>

            {/* 每日签到领积分区 */}
            <div
              className="px-3.5 sm:px-4 py-3 border-t flex flex-col gap-2.5"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <div className="flex items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11.5px] xq-text-muted">
                    <Coins className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                    <span>棋艺积分</span>
                    <span className="opacity-45">·</span>
                    <span className="font-mono-tabular">
                      {consecutiveDays > 0 ? `已连签 ${consecutiveDays} 天` : '连续 7 天领满签大奖'}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2 mt-0.5 font-mono-tabular">
                    <span
                      className="text-xl font-extrabold leading-tight"
                      style={{ color: 'var(--xq-accent-gold)' }}
                    >
                      {wallet.balance}
                    </span>
                    <span className="text-[11px] xq-text-muted">
                      累计获得 {wallet.totalEarned}
                    </span>
                  </div>
                </div>

                {nextCheckIn.alreadyCheckedIn ? (
                  <div
                    className="min-h-[40px] px-3 rounded-xl xq-elevated text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    style={{ color: 'var(--xq-accent-jade)' }}
                  >
                    <CalendarCheck2 className="w-4 h-4 shrink-0" />
                    <span>今日已签</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleDailyCheckInClick}
                    className="min-h-[40px] px-3.5 rounded-xl xq-btn-primary text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <CalendarCheck2 className="w-4 h-4 shrink-0" />
                    <span className="font-mono-tabular">签到 +{nextCheckIn.rewardAmount}</span>
                  </button>
                )}
              </div>

              {/* 7 天阶梯签到进度条 */}
              <div className="grid grid-cols-7 gap-1 font-mono-tabular" aria-label="七日签到进度">
                {POINTS_CONFIG.CHECKIN_CYCLE_REWARDS.map((amt, idx) => {
                  const dayNum = idx + 1;
                  const isDone = dayNum <= completedCycleCount;
                  const isTodayTarget = !nextCheckIn.alreadyCheckedIn && dayNum === nextCheckIn.nextCycleDay;
                  return (
                    <div
                      key={dayNum}
                      className="rounded-lg py-1.5 px-0.5 text-center transition-colors"
                      style={{
                        backgroundColor: isDone
                          ? 'var(--xq-bg-hover)'
                          : isTodayTarget
                          ? 'var(--xq-selection-bg)'
                          : 'var(--xq-bg-elevated)',
                        outline: isTodayTarget ? '1px solid var(--xq-selection-border)' : 'none',
                      }}
                    >
                      <div
                        className="text-[10px] leading-tight"
                        style={{
                          color: isDone
                            ? 'var(--xq-accent-jade)'
                            : isTodayTarget
                            ? 'var(--xq-accent-gold)'
                            : 'var(--xq-text-muted)',
                        }}
                      >
                        {dayNum === 7 ? '第7天' : `${dayNum}天`}
                      </div>
                      <div
                        className="text-[11px] font-bold mt-0.5 leading-tight flex items-center justify-center"
                        style={{
                          color: isDone
                            ? 'var(--xq-accent-jade)'
                            : isTodayTarget
                            ? 'var(--xq-accent-gold)'
                            : 'var(--xq-text-primary)',
                        }}
                      >
                        {isDone ? <Check className="w-3 h-3" /> : `+${amt}`}
                      </div>
                    </div>
                  );
                })}
              </div>

              {checkInNotice && (
                <div
                  className="text-[11.5px] font-medium flex items-center gap-1.5"
                  style={{ color: 'var(--xq-accent-jade)' }}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{checkInNotice}</span>
                </div>
              )}

              {/* 轻量可折叠积分明细 */}
              {recentLedger.length > 0 && (
                <div>
                  <button
                    type="button"
                    onClick={() => setLedgerExpanded((v) => !v)}
                    className="w-full py-1 flex items-center justify-between text-[11px] xq-text-muted hover:text-[var(--xq-text-primary)] transition-colors cursor-pointer"
                  >
                    <span>近期积分记录（近 {recentLedger.length} 条）</span>
                    {ledgerExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    )}
                  </button>
                  {ledgerExpanded && (
                    <div
                      className="mt-1.5 pt-1.5 border-t divide-y"
                      style={{ borderColor: 'var(--xq-border-subtle)' }}
                    >
                      {recentLedger.map((tx) => (
                        <div
                          key={tx.id}
                          className="py-1.5 flex items-center justify-between gap-2 text-[11.5px]"
                        >
                          <div className="min-w-0">
                            <div className="xq-text-primary truncate">{tx.title}</div>
                            <div className="text-[10.5px] xq-text-muted font-mono-tabular">
                              {formatLedgerDate(tx.createdAt)}
                            </div>
                          </div>
                          <span
                            className="font-mono-tabular font-bold shrink-0"
                            style={{
                              color:
                                tx.type === 'earn'
                                  ? 'var(--xq-accent-jade)'
                                  : 'var(--xq-accent-crimson)',
                            }}
                          >
                            {tx.type === 'earn' ? `+${tx.amount}` : `-${tx.amount}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 2. 两段切换：棋力档案 | 多端同步 */}
          <div
            className="grid grid-cols-2 gap-1 p-1 rounded-xl xq-surface border shrink-0"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
            role="tablist"
            aria-label="个人中心板块切换"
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

          {/* 板块一：棋力档案与快捷资产 */}
          {activePane === 'card' && (
            <div className="flex flex-col gap-3.5">
              {/* 段位与关键指标一体化卡片 */}
              <div
                className="rounded-2xl xq-surface border overflow-hidden"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div className="p-4 flex flex-col gap-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <div className="text-[11px] xq-text-muted flex items-center gap-1.5">
                        <Award className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
                        <span>当前棋力段位</span>
                      </div>
                      <div className="text-xl font-bold font-serif-sc xq-text-primary mt-0.5">
                        {rankInfo.current.name}
                      </div>
                    </div>
                    <div className="text-right font-mono-tabular">
                      <div className="text-[11px] xq-text-muted">棋力分</div>
                      <div
                        className="text-2xl font-extrabold leading-tight"
                        style={{ color: 'var(--xq-accent-gold)' }}
                      >
                        {digest.elo}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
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
                          ? `距「${rankInfo.next.name}」差 ${rankInfo.pointsToNext} 分`
                          : '已达最高段位'}
                      </span>
                      <span>峰值 {progress.rankProfile.peakElo}</span>
                    </div>
                  </div>
                </div>

                {/* 单行四列紧凑战绩条（替代厚重 2x2 格） */}
                <div
                  className="grid grid-cols-4 divide-x border-t font-mono-tabular text-center"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <div className="py-2.5 px-1">
                    <div className="text-[10.5px] xq-text-muted">评测局</div>
                    <div className="text-[13.5px] font-bold xq-text-primary mt-0.5">{digest.rankedGames}</div>
                  </div>
                  <div className="py-2.5 px-1">
                    <div className="text-[10.5px] xq-text-muted">胜率</div>
                    <div className="text-[13.5px] font-bold xq-text-primary mt-0.5">
                      {digest.rankedGames > 0 ? `${digest.winRatePct}%` : '--'}
                    </div>
                  </div>
                  <div className="py-2.5 px-1">
                    <div className="text-[10.5px] xq-text-muted">连胜</div>
                    <div className="text-[13.5px] font-bold xq-text-primary mt-0.5">
                      {progress.rankProfile.winStreak}
                    </div>
                  </div>
                  <div className="py-2.5 px-1">
                    <div className="text-[10.5px] xq-text-muted">待修错题</div>
                    <div
                      className="text-[13.5px] font-bold mt-0.5"
                      style={{
                        color:
                          digest.dueMistakeCount > 0
                            ? 'var(--xq-accent-crimson)'
                            : 'var(--xq-accent-jade)',
                      }}
                    >
                      {digest.dueMistakeCount}
                    </div>
                  </div>
                </div>

                {/* 开·中·残失着分布（同卡细线承接，无嵌套套娃卡片） */}
                <div
                  className="px-4 py-3 border-t flex flex-col gap-2.5"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold xq-text-primary">开 · 中 · 残 失着分布</span>
                    {weakness && weakness.totalMistakes > 0 ? (
                      <span className="text-[11px] font-mono-tabular xq-text-muted">
                        均损 {weakness.avgLossPawns} 兵
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigateTab('challenge');
                        }}
                        className="text-xs font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                        style={{ color: 'var(--xq-accent-gold)' }}
                      >
                        <span>去评测</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {weakness && weakness.totalMistakes > 0 ? (
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 text-xs font-mono-tabular">
                        {(['opening', 'middlegame', 'endgame'] as const).map((phase) => {
                          const count = weakness.phaseCounts[phase];
                          const isWeakest = weakness.weakestPhase === phase && count > 0;
                          return (
                            <span key={phase} className="inline-flex items-baseline gap-1">
                              <span className="xq-text-muted">{phaseLabels[phase]}</span>
                              <span
                                className="font-bold"
                                style={{
                                  color: isWeakest
                                    ? 'var(--xq-accent-crimson)'
                                    : 'var(--xq-text-primary)',
                                }}
                              >
                                {count}
                              </span>
                            </span>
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
                        className="min-h-[34px] px-3 rounded-lg xq-btn-engine-on text-[11.5px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>去修补</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs xq-text-muted leading-relaxed">
                      完成 3 分钟快测或实战评测后，自动统计开中残薄弱项。
                    </p>
                  )}
                </div>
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
                      <div className="text-[13.5px] font-medium xq-text-primary">收藏棋谱库</div>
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
                  <button
                    type="button"
                    disabled={session.sync.status === 'syncing'}
                    onClick={() => {
                      setSyncNotice(null);
                      onTriggerSync();
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-65"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${session.sync.status === 'syncing' ? 'animate-spin' : ''}`} />
                    <span>{session.sync.status === 'syncing' ? '同步中…' : '立即同步'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenLogin}
                    className="w-full min-h-[44px] rounded-xl xq-btn-primary text-xs font-semibold cursor-pointer"
                  >
                    登录同步手机与电脑端记录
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
                      其他设备有新记录 · {session.sync.conflict.sourceDeviceName}
                    </div>
                    <div className="text-[11.5px] xq-text-secondary font-mono-tabular">
                      云端：{session.sync.conflict.remoteElo} 分 · 收藏{' '}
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
                            `已合并双端记录，棋力分对齐至 ${Math.max(progress.rankProfile.elo, remoteElo)}`
                          );
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl xq-btn-primary text-xs font-semibold cursor-pointer"
                      >
                        保留双端全部记录
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const remoteElo = session.sync.conflict?.remoteElo ?? progress.rankProfile.elo;
                          onResolveConflict('cloud-override');
                          setSyncNotice(`已按其他设备对齐，棋力分同步为 ${remoteElo}`);
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer"
                      >
                        以另一台设备为准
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
                    <div className="text-xs font-medium xq-text-primary">同步对弈偏好</div>
                    <div className="text-[11px] xq-text-muted mt-0.5">
                      主题与音量按各设备独立保存
                    </div>
                  </button>
                  <ToggleSwitch
                    checked={session.sync.syncPrefsToCloud}
                    onChange={onToggleSyncPrefs}
                    ariaLabel="同步对弈偏好"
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
                  <span className="text-xs font-semibold xq-text-primary">同步内容</span>
                  <span className="text-[11px] xq-text-muted">自动合并</span>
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
          ) : session.isLoggedIn ? (
            <button
              type="button"
              onClick={() => setConfirmLogout(true)}
              className="w-full min-h-[42px] px-3 rounded-xl xq-btn-secondary hover:text-[var(--xq-accent-crimson)] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>退出登录</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenLogin}
              className="w-full min-h-[42px] px-3.5 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <UserCheck className="w-3.5 h-3.5 shrink-0" />
              <span>账号登录</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
