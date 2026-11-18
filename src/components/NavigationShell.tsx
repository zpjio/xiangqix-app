import React from 'react';
import { AlertTriangle, BookOpen, Coins, Eye, Moon, PenTool, SlidersHorizontal, Sun, Swords, Trophy, User } from 'lucide-react';
import { AppTheme, MobileTab, SyncStatus } from '../types/xiangqi';

interface NavigationShellProps {
  activeTab: MobileTab;
  theme: AppTheme;
  isOnline: boolean;
  isLoggedIn: boolean;
  nickname?: string;
  sealChar?: string;
  syncStatus?: SyncStatus;
  pointsBalance?: number;
  onChangeTab: (tab: MobileTab) => void;
  onPrefetchTab?: (tab: MobileTab) => void;
  onCycleTheme: () => void;
  onOpenSettings: () => void;
  onOpenAccount: () => void;
  children: React.ReactNode;
}

const TABS: { id: MobileTab; label: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }[] = [
  { id: 'challenge', label: '专项特训', icon: Trophy },
  { id: 'play', label: '实战对弈', icon: Swords },
  { id: 'opening', label: '拆棋复盘', icon: BookOpen },
  { id: 'studio', label: '局面编辑', icon: PenTool },
];

export const NavigationShell: React.FC<NavigationShellProps> = ({
  activeTab,
  theme,
  isOnline,
  isLoggedIn,
  nickname,
  sealChar,
  syncStatus = 'idle',
  pointsBalance = 0,
  onChangeTab,
  onPrefetchTab,
  onCycleTheme,
  onOpenSettings,
  onOpenAccount,
  children,
}) => {
  const themeLabel = theme === 'eyecare' ? '护眼' : theme === 'light' ? '浅色' : '夜案';
  const themeFullTitle =
    theme === 'eyecare'
      ? '当前：温润护眼（点击切换至清朗浅色）'
      : theme === 'light'
      ? '当前：清朗浅色（点击切换至深色夜案）'
      : '当前：深色夜案（点击切换至温润护眼）';

  return (
    <div className="min-h-dvh flex flex-col xq-canvas overflow-x-clip">
      {/* Top Bar: 3-Zone 契约 & 全面屏刘海/灵动岛 + 微信小程序右上角胶囊避让安全区适配 */}
      <header
        className="sticky top-0 z-40 pt-safe border-b backdrop-blur-md select-none shrink-0 xq-shell-header"
        style={{ backgroundColor: 'var(--xq-bg-glass)', borderColor: 'var(--xq-border-subtle)' }}
      >
        <div
          className="max-w-6xl mx-auto h-11 sm:h-13 pl-2.5 sm:pl-6 pr-2.5 sm:pr-6 flex items-center justify-between gap-2 sm:gap-8"
          style={{
            paddingRight: 'max(0.625rem, calc(0.5rem + var(--xq-capsule-right-inset, 0px)))',
          }}
        >
          {/* Zone 1: 朱砂方印 Logo（与桌面版 xiangqix-ui 同源） */}
          <a
            href="#challenge"
            title="象棋X —— 一方雅案，千变棋理"
            onClick={(e) => {
              e.preventDefault();
              onChangeTab('challenge');
            }}
            className="font-serif-sc font-bold text-sm min-[375px]:text-base tracking-wide xq-text-primary whitespace-nowrap shrink-0 flex items-center gap-1.5 min-[375px]:gap-2 min-h-[40px] active:scale-[0.98] transition-transform"
          >
            <span
              className="w-5 h-5 min-[375px]:w-6 min-[375px]:h-6 rounded-md inline-flex items-center justify-center text-[11px] min-[375px]:text-xs font-bold shadow-xs"
              style={{ backgroundColor: 'var(--xq-eval-red)', color: 'var(--xq-text-on-accent)' }}
            >
              象
            </span>
            <span>象棋X</span>
          </a>

          {/* Zone 2: 桌面端单行文字导航 (>=1024px) */}
          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium" aria-label="主功能导航">
            {TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onPointerEnter={() => onPrefetchTab?.(t.id)}
                  onClick={() => onChangeTab(t.id)}
                  className={`py-1.5 whitespace-nowrap shrink-0 cursor-pointer border-b-2 transition-colors ${
                    active
                      ? 'border-[var(--xq-accent-gold)] text-[var(--xq-accent-gold)] font-semibold'
                      : 'border-transparent xq-text-secondary hover:text-[var(--xq-text-primary)]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 精简三件套（三态护眼主题 + 系统设置 + 个人中心含积分） */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!isOnline && (
              <span className="hidden min-[360px]:inline text-[10px] font-medium px-1.5 py-0.5 rounded xq-elevated xq-text-secondary whitespace-nowrap">
                离线
              </span>
            )}
            <button
              type="button"
              onClick={onCycleTheme}
              title={themeFullTitle}
              aria-label={themeFullTitle}
              className="min-w-[38px] min-h-[40px] px-2 sm:px-2.5 rounded-lg xq-btn-secondary flex items-center justify-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? (
                <Moon className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
              ) : theme === 'light' ? (
                <Sun className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
              ) : (
                <Eye className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-jade)' }} />
              )}
              <span className="hidden min-[390px]:inline">{themeLabel}</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="打开系统设置"
              title="音效、棋盘考工材质与全局系统设置"
              className="min-w-[38px] min-h-[40px] px-2 sm:px-2.5 rounded-lg xq-btn-secondary flex items-center justify-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">系统设置</span>
            </button>
            <button
              type="button"
              onClick={onOpenAccount}
              aria-label={
                isLoggedIn
                  ? `打开个人中心（${nickname || '棋友'}，当前 ${pointsBalance} 积分）`
                  : `个人中心与积分（当前 ${pointsBalance} 积分）`
              }
              className="min-h-[40px] px-2 sm:px-2.5 rounded-lg xq-btn-secondary flex items-center justify-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isLoggedIn ? (
                <>
                  <span
                    className="w-5 h-5 rounded-[5px] inline-flex items-center justify-center text-[11px] font-serif-sc font-bold shrink-0 shadow-xs"
                    style={{
                      backgroundColor: 'var(--xq-eval-red)',
                      color: 'var(--xq-text-on-accent)',
                    }}
                  >
                    {sealChar || '棋'}
                  </span>
                  <span className="hidden md:inline max-w-[68px] truncate">{nickname || '棋友'}</span>
                </>
              ) : (
                <>
                  <User className="w-3.5 h-3.5 xq-text-secondary shrink-0" />
                  <span className="hidden sm:inline">个人中心</span>
                </>
              )}
              <span
                aria-hidden="true"
                className="w-[1px] h-3.5 mx-0.5"
                style={{ backgroundColor: 'var(--xq-border-subtle)' }}
              />
              <span className="inline-flex items-center gap-1 font-mono-tabular font-semibold">
                <Coins className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                <span>{pointsBalance}</span>
              </span>
              {syncStatus === 'conflict' && (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-radar-warn)' }} />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-2.5 sm:px-6 pt-1.5 sm:pt-4 pb-[calc(4rem+env(safe-area-inset-bottom,0px))] lg:pb-6">
        {children}
      </main>

      {/* Mobile Bottom Tab Bar (<1024px) */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t backdrop-blur-md pb-safe"
        style={{ backgroundColor: 'var(--xq-bg-glass)', borderColor: 'var(--xq-border-subtle)' }}
        aria-label="移动端底部导航"
      >
        <div className="grid grid-cols-4 h-[52px] items-stretch max-w-lg mx-auto">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onPointerEnter={() => onPrefetchTab?.(t.id)}
                onTouchStart={() => onPrefetchTab?.(t.id)}
                onClick={() => onChangeTab(t.id)}
                aria-current={active ? 'page' : undefined}
                className="relative flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors active:scale-[0.96]"
                style={{ color: active ? 'var(--xq-accent-gold)' : 'var(--xq-text-muted)' }}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 w-6 h-[2.5px] rounded-b-full"
                    style={{ backgroundColor: 'var(--xq-accent-gold)' }}
                  />
                )}
                <Icon className="w-[19px] h-[19px]" strokeWidth={active ? 2.3 : 1.85} />
                <span className={`text-[11px] leading-none whitespace-nowrap ${active ? 'font-bold' : 'font-medium'}`}>
                  {t.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
