import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  Crown,
  Gift,
  Laptop,
  LogOut,
  Monitor,
  Pencil,
  RefreshCw,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { getChessMbtiArchetype } from '../data/chessMbti';
import { getRankForElo } from '../data/rankSystem';
import {
  AccountSessionState,
  BillingCycle,
  LinkedDevice,
  MobileTab,
  UserProgress,
} from '../types/xiangqi';
import {
  buildLocalArchiveDigest,
  formatSyncRelativeTime,
  validateRedeemCode,
} from '../utils/accountSession';

export type PersonalCenterSection = 'card' | 'sync' | 'membership';

interface PersonalCenterDrawerProps {
  open: boolean;
  isOnline: boolean;
  session: AccountSessionState;
  progress: UserProgress;
  initialSection?: PersonalCenterSection;
  suppressEscape?: boolean;
  onClose: () => void;
  onOpenLogin: () => void;
  onUpdateProfile: (patch: { nickname: string; sealChar: string }) => void;
  onTriggerSync: () => void;
  onToggleSyncPrefs: (enabled: boolean) => void;
  onSimulateConflict: () => void;
  onResolveConflict: (strategy: 'merge' | 'cloud-override') => void;
  onRemoveDevice: (deviceId: string) => void;
  onAddSimulatedDesktop: () => void;
  onSetBillingCycle: (cycle: BillingCycle) => void;
  onToggleMembershipTier: (tier: 'free' | 'pro') => void;
  onRedeemMembershipCode: (months: number, code: string) => void;
  onLogout: () => void;
  onOpenSettings: () => void;
  onNavigateTab: (tab: MobileTab) => void;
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
  onSimulateConflict,
  onResolveConflict,
  onRemoveDevice,
  onAddSimulatedDesktop,
  onSetBillingCycle,
  onToggleMembershipTier,
  onRedeemMembershipCode,
  onLogout,
  onOpenSettings,
  onNavigateTab,
}) => {
  const [activeSection, setActiveSection] = useState<PersonalCenterSection>(initialSection);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [draftNickname, setDraftNickname] = useState('');
  const [draftSeal, setDraftSeal] = useState('');
  const [profileErr, setProfileErr] = useState<string | null>(null);

  const [redeemInput, setRedeemInput] = useState('');
  const [redeemFeedback, setRedeemFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);

  const digest = useMemo(() => buildLocalArchiveDigest(progress), [progress]);
  const rankInfo = useMemo(() => getRankForElo(progress.rankProfile.elo), [progress.rankProfile.elo]);
  const archetype = useMemo(() => getChessMbtiArchetype(progress.styleProfile), [progress.styleProfile]);
  const hasStyleData = progress.styleProfile.quizCompleted || progress.styleProfile.gamesSampled > 0;

  useEffect(() => {
    if (!open) {
      setIsEditingProfile(false);
      setProfileErr(null);
      setRedeemFeedback(null);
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

  const isPro = session.membership.tier === 'pro';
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

  const handleSubmitRedeem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!session.isLoggedIn) {
      setRedeemFeedback({ type: 'err', text: '请先登录账号，再兑换墨友 Pro 礼券' });
      return;
    }
    const res = validateRedeemCode(redeemInput);
    if (!res.ok) {
      setRedeemFeedback({ type: 'err', text: res.error });
      return;
    }
    const normalized = redeemInput.trim().toUpperCase();
    if (session.membership.redeemedCodes.includes(normalized)) {
      setRedeemFeedback({ type: 'err', text: '该体验码在本账号已核销，如需重新对比请使用上方开通按钮' });
      return;
    }
    onRedeemMembershipCode(res.months, normalized);
    setRedeemInput('');
    setRedeemFeedback({ type: 'ok', text: `已激活：${res.label}` });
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
        title: '尚未登录账号',
        detail: '登录后可自动同步本地棋谱、段位与错题复习进度至桌面端',
      };
    }
    if (session.sync.status === 'syncing') {
      return {
        icon: RefreshCw,
        color: 'var(--xq-accent-gold)',
        title: '正在与云端书房校验合并...',
        detail: '采用增量补丁与幂等规则，确保不会覆盖本地对局',
        spinning: true,
      };
    }
    if (session.sync.status === 'conflict' && session.sync.conflict) {
      return {
        icon: AlertTriangle,
        color: 'var(--xq-radar-warn)',
        title: `检测到多端版本冲突（来自 ${session.sync.conflict.sourceDeviceName}）`,
        detail: '桌面端存在新产生的对局与残局进度，请在下方选择融合方式',
      };
    }
    if (!isOnline || session.sync.status === 'offline') {
      return {
        icon: CloudOff,
        color: 'var(--xq-accent-amber)',
        title: `离线模式 · 待传变更 ${Math.max(1, session.sync.pendingChangesCount)} 项`,
        detail: '所有落子与复盘已安全保存本机，联网后将自动续传',
      };
    }
    if (session.sync.status === 'synced') {
      return {
        icon: CheckCircle2,
        color: 'var(--xq-accent-jade)',
        title: `已云端备份 · ${formatSyncRelativeTime(session.sync.lastSyncedAt)}`,
        detail: `已关联 ${session.sync.devices.length} 台设备 · 桌面版可随时拉取最新档案`,
      };
    }
    return {
      icon: Cloud,
      color: 'var(--xq-accent-gold)',
      title: '本地与云端就绪',
      detail: '点击下方按钮可立即触发一次双向增量校对',
    };
  };

  const syncSummary = renderSyncSummary();
  const SyncIcon = syncSummary.icon;

  const sectionTabs: { id: PersonalCenterSection; label: string }[] = [
    { id: 'card', label: '棋力名片' },
    { id: 'sync', label: '云与设备' },
    { id: 'membership', label: '墨友会员' },
  ];

  const comparisonRows: { feature: string; free: string; pro: string }[] = [
    { feature: '本地 6 档棋力引擎 & 棋风陪练', free: '永久全开', pro: '永久全开' },
    { feature: 'Web 与桌面端自动云同步', free: '手动导出文件', pro: '自动增量互通' },
    { feature: '错题本间隔复习与深度复盘', free: '近 20 道错题', pro: '无限容量 · 深度报告' },
    { feature: '典藏棋具（楠木 / 羊脂玉 / 金印）', free: '基础宣纸体验', pro: '全套工艺解锁' },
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
            <h2 className="text-base font-bold font-serif-sc xq-text-primary truncate">个人书房与账号中心</h2>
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
                  <div className="text-sm font-bold xq-text-primary truncate">本地游客档案</div>
                  <div className="text-[11px] xq-text-secondary mt-0.5 truncate">
                    当前战绩与棋谱仅存本机 · 登录即刻上云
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
              style={{ borderColor: isPro ? 'var(--xq-accent-gold)' : 'var(--xq-border-subtle)' }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-12 h-12 rounded-xl flex items-center justify-center font-serif-sc text-xl font-bold shrink-0 select-none"
                    style={{
                      backgroundColor: 'var(--xq-eval-red)',
                      color: 'var(--xq-text-on-accent)',
                      boxShadow: isPro
                        ? '0 0 0 2px var(--xq-bg-surface), 0 0 0 4px var(--xq-accent-gold)'
                        : '0 2px 6px rgba(45, 40, 33, 0.22)',
                    }}
                  >
                    {profile.sealChar}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-sm font-bold font-serif-sc xq-text-primary truncate">
                        {profile.nickname}
                      </span>
                      {isPro && <Crown className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />}
                    </div>
                    <div className="text-[11px] xq-text-secondary mt-0.5 truncate">
                      <span>{isPro ? '墨友 Pro 会员' : '免费棋友'}</span>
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

          {/* 三段式核心导航 */}
          <div
            className="grid grid-cols-3 gap-1 p-1 rounded-xl xq-surface border shrink-0"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
            role="tablist"
            aria-label="个人中心模块切换"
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
                  className={`min-h-[40px] px-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active ? 'xq-btn-primary font-semibold' : 'xq-text-secondary hover:text-[var(--xq-text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* 模块一：棋力名片 */}
          {activeSection === 'card' && (
            <div className="flex flex-col divide-y rounded-2xl xq-surface border" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              {/* 段位与 ELO 进度 */}
              <div className="p-4 flex flex-col gap-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <div className="text-[11px] xq-text-muted">当前棋力段位</div>
                    <div className="text-lg font-bold font-serif-sc xq-text-primary mt-0.5">
                      {rankInfo.current.name}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-bold font-mono-tabular" style={{ color: 'var(--xq-accent-gold)' }}>
                      {digest.elo}
                    </div>
                    <div className="text-[11px] xq-text-muted font-mono-tabular">
                      峰值 {progress.rankProfile.peakElo} 分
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
                  <div className="text-[11px] xq-text-muted">象棋人格画像</div>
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

              {/* 四项核心战绩指标 */}
              <div className="grid grid-cols-2 divide-x divide-y" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                <div className="p-3.5">
                  <div className="text-[11px] xq-text-muted">排位对局</div>
                  <div className="text-base font-bold font-mono-tabular xq-text-primary mt-0.5">
                    {digest.rankedGames} 局
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] xq-text-muted">对弈胜率</div>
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
                  <div className="text-[11px] xq-text-muted">每日一题连胜</div>
                  <div className="text-base font-bold font-mono-tabular xq-text-primary mt-0.5">
                    {digest.dailyBestStreak} 天
                  </div>
                </div>
              </div>

              {/* 快捷跳转 */}
              <div className="p-3.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateTab('challenge');
                  }}
                  className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap truncate"
                >
                  错题复习 ({digest.dueMistakeCount} 待练)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateTab('studio');
                  }}
                  className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap truncate"
                >
                  珍藏棋谱 ({digest.savedGamesCount} 局)
                </button>
              </div>
            </div>
          )}

          {/* 模块二：云同步与多端设备矩阵 */}
          {activeSection === 'sync' && (
            <div className="flex flex-col gap-3.5">
              {/* 同步状态卡片 */}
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
                      <span>{session.sync.status === 'syncing' ? '同步中...' : '立即同步'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={session.sync.status === 'syncing'}
                      onClick={() => {
                        setSyncNotice(null);
                        onSimulateConflict();
                      }}
                      className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap disabled:opacity-65"
                    >
                      演练多端冲突
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenLogin}
                    className="w-full min-h-[44px] rounded-xl xq-btn-primary text-xs font-semibold cursor-pointer"
                  >
                    登录解锁跨端自动同步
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
                  <div>
                    <div className="text-xs font-medium xq-text-primary">跨端同步对弈习惯与棋风偏好</div>
                    <div className="text-[11px] xq-text-muted">护眼主题、音量与桌面布局默认按本机独立保存</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={session.sync.syncPrefsToCloud}
                    onChange={(e) => onToggleSyncPrefs(e.target.checked)}
                    className="w-5 h-5 accent-[var(--xq-accent-primary)] shrink-0 cursor-pointer"
                  />
                </label>
              </div>

              {/* 关联设备列表 */}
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
                  {session.isLoggedIn && (
                    <button
                      type="button"
                      onClick={onAddSimulatedDesktop}
                      className="text-[11px] font-medium cursor-pointer hover:underline whitespace-nowrap"
                      style={{ color: 'var(--xq-accent-gold)' }}
                    >
                      + 模拟新增桌面客户端
                    </button>
                  )}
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
              </div>
            </div>
          )}

          {/* 模块三：会员权益对比卡片与演示切换 */}
          {activeSection === 'membership' && (
            <div className="flex flex-col gap-3.5">
              {/* 计费周期切换 */}
              <div
                className="grid grid-cols-2 gap-1 p-1 rounded-xl xq-surface border"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <button
                  type="button"
                  onClick={() => onSetBillingCycle('monthly')}
                  className={`min-h-[40px] px-2 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                    session.membership.billingCycle === 'monthly'
                      ? 'xq-btn-primary font-semibold'
                      : 'xq-text-secondary'
                  }`}
                >
                  月度订阅 · ¥18/月
                </button>
                <button
                  type="button"
                  onClick={() => onSetBillingCycle('yearly')}
                  className={`min-h-[40px] px-2 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                    session.membership.billingCycle === 'yearly'
                      ? 'xq-btn-primary font-semibold'
                      : 'xq-text-secondary'
                  }`}
                >
                  年度特惠 · ¥138/年 (省36%)
                </button>
              </div>

              {/* 权益对比表 */}
              <div
                className="rounded-2xl xq-surface border overflow-hidden"
                style={{ borderColor: isPro ? 'var(--xq-accent-gold)' : 'var(--xq-border-subtle)' }}
              >
                <div
                  className="px-4 py-3 border-b grid grid-cols-[1.3fr_0.85fr_0.95fr] gap-2 items-center text-[11px] font-semibold"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <span className="xq-text-muted">权益维度</span>
                  <span className="xq-text-secondary text-center">免费棋友</span>
                  <span className="text-center" style={{ color: 'var(--xq-accent-gold)' }}>
                    墨友 Pro
                  </span>
                </div>
                <div className="divide-y" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  {comparisonRows.map((row) => (
                    <div
                      key={row.feature}
                      className="px-4 py-2.5 grid grid-cols-[1.3fr_0.85fr_0.95fr] gap-2 items-center text-[11px]"
                    >
                      <span className="xq-text-primary font-medium leading-snug">{row.feature}</span>
                      <span className="xq-text-muted text-center leading-snug">{row.free}</span>
                      <span
                        className="text-center font-semibold leading-snug"
                        style={{ color: isPro ? 'var(--xq-accent-jade)' : 'var(--xq-text-primary)' }}
                      >
                        {row.pro}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* 演示激活与身份切换控制 */}
              <div
                className="p-4 rounded-2xl xq-surface border flex flex-col gap-3"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                {isPro ? (
                  <>
                    <div className="flex items-start gap-2">
                      <Crown className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--xq-accent-gold)' }} />
                      <div>
                        <div className="text-xs font-semibold xq-text-primary">已启用「墨友 Pro」全部特权</div>
                        <div className="text-[11px] xq-text-secondary mt-0.5 font-mono-tabular">
                          有效期至 {session.membership.expiresAt ? new Date(session.membership.expiresAt).toLocaleDateString() : '长期体验'}
                          {session.membership.redeemedCodes.length > 0 && ` · 礼券 ${session.membership.redeemedCodes[0]}`}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleMembershipTier('free')}
                      className="w-full min-h-[42px] rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer"
                    >
                      切回「免费棋友」对比界面状态
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (!session.isLoggedIn) {
                          onOpenLogin();
                          return;
                        }
                        onToggleMembershipTier('pro');
                      }}
                      className="w-full min-h-[46px] rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Crown className="w-4 h-4 shrink-0" />
                      <span>
                        {session.isLoggedIn
                          ? `模拟开通墨友 Pro（${session.membership.billingCycle === 'yearly' ? '¥138/年' : '¥18/月'}）`
                          : '登录后体验开通墨友 Pro'}
                      </span>
                    </button>

                    <form onSubmit={handleSubmitRedeem} className="flex items-center gap-2 pt-0.5">
                      <input
                        type="text"
                        value={redeemInput}
                        onChange={(e) => setRedeemInput(e.target.value)}
                        placeholder="输入体验兑换码（如 XQXPRO）"
                        aria-label="会员兑换码"
                        className="flex-1 min-w-0 min-h-[42px] px-3 rounded-xl xq-elevated border text-xs xq-text-primary font-mono-tabular focus:outline-none focus:ring-2 focus:ring-[var(--xq-accent-gold)]"
                        style={{ borderColor: 'var(--xq-border-strong)' }}
                      />
                      <button
                        type="submit"
                        className="min-h-[42px] px-3.5 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Gift className="w-3.5 h-3.5" />
                        <span>兑换</span>
                      </button>
                    </form>
                  </>
                )}

                {redeemFeedback && (
                  <div
                    className="text-xs flex items-center gap-1.5"
                    style={{ color: redeemFeedback.type === 'ok' ? 'var(--xq-accent-jade)' : 'var(--xq-accent-crimson)' }}
                  >
                    {redeemFeedback.type === 'ok' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{redeemFeedback.text}</span>
                  </div>
                )}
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
