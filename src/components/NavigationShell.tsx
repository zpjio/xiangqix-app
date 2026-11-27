import React from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Eye,
  Moon,
  PenTool,
  SlidersHorizontal,
  Sun,
  Swords,
  User,
} from 'lucide-react';
import { AppTheme, MobileTab, SyncStatus } from '../types/xiangqi';

interface NavigationShellProps {
  activeTab: MobileTab;
  theme: AppTheme;
  isOnline: boolean;
  isLoggedIn: boolean;
  nickname?: string;
  sealChar?: string;
  syncStatus?: SyncStatus;
  topContextLabel?: string;
  topActionSlot?: React.ReactNode;
  onChangeTab: (tab: MobileTab) => void;
  onPrefetchTab?: (tab: MobileTab) => void;
  onCycleTheme: () => void;
  onOpenSettings: () => void;
  onOpenAccount: () => void;
  children: React.ReactNode;
}

const TABS: {
  id: MobileTab;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: 'challenge', label: '棋力评测', icon: Award },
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
  topContextLabel,
  topActionSlot,
  onChangeTab,
  onPrefetchTab,
  onCycleTheme,
  onOpenSettings,
  onOpenAccount,
  children,
}) => {
  const themeFullTitle =
    theme === 'dark'
      ? '当前：深墨夜案（点击切换至温润熟宣）'
      : theme === 'eyecare'
      ? '当前：温润熟宣（点击切换至清朗素瓷）'
      : '当前：清朗素瓷（点击切换至深墨夜案）';

  return (
    <div className="min-h-dvh flex flex-col xq-canvas overflow-x-clip">
      {/* 精简 44px 顶栏：左方印品牌 · 中语义导航/上下文 · 右情境操作 + 主题/设置/档案 */}
      <header
        className="sticky top-0 z-40 pt-safe border-b backdrop-blur-md select-none shrink-0 xq-shell-header"
        style={{ backgroundColor: 'var(--xq-bg-glass)', borderColor: 'var(--xq-border-subtle)' }}
      >
        <div
          className="max-w-6xl mx-auto h-11 sm:h-12 pl-2.5 sm:pl-6 pr-2.5 sm:pr-6 flex items-center justify-between gap-2 sm:gap-6"
          style={{
            paddingRight: 'max(0.625rem, calc(0.5rem + var(--xq-capsule-right-inset, 0px)))',
          }}
        >
          {/* 左：朱砂方印 Logo */}
          <a
            href="#challenge"
            title="象棋X —— 一方雅案，千变棋理"
            onClick={(e) => {
              e.preventDefault();
              onChangeTab('challenge');
            }}
            className="font-serif-sc font-bold text-[14.5px] min-[375px]:text-[15.5px] tracking-wide xq-text-primary whitespace-nowrap shrink-0 flex items-center gap-1.5 min-h-[40px] active:scale-[0.98] transition-transform"
          >
            <span
              className="w-5 h-5 min-[375px]:w-[22px] min-[375px]:h-[22px] rounded-md inline-flex items-center justify-center text-[11px] font-bold shadow-xs"
              style={{ backgroundColor: 'var(--xq-eval-red)', color: 'var(--xq-text-on-accent)' }}
            >
              象
            </span>
            <span>象棋X</span>
          </a>

          {/* 中：移动端当前情境微标 / 桌面端四象限导航 */}
          <div className="lg:hidden min-w-0 flex-1 text-center px-1">
            {topContextLabel && (
              <span className="block truncate text-[12px] font-medium xq-text-muted">
                {topContextLabel}
              </span>
            )}
          </div>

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

          {/* 右：单情境行动按钮（如「传桌面」/「静心」）+ 主题(桌面) + 设置 + 个人档案 */}
          <div className="flex items-center gap-1.5 shrink-0">
            {!isOnline && (
              <span className="hidden min-[390px]:inline text-[11px] font-medium xq-text-muted whitespace-nowrap mr-0.5">
                离线
              </span>
            )}

            {topActionSlot}

            <button
              type="button"
              onClick={onCycleTheme}
              title={themeFullTitle}
              aria-label={themeFullTitle}
              className="hidden sm:flex min-h-[38px] px-2.5 rounded-lg xq-btn-secondary items-center justify-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? (
                <Moon className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
              ) : theme === 'light' ? (
                <Sun className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
              ) : (
                <Eye className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-jade)' }} />
              )}
              <span>
                {theme === 'dark' ? '深墨' : theme === 'eyecare' ? '熟宣' : '素瓷'}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="打开系统设置"
              title="外观、声音与档案备份"
              className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-[38px] sm:px-2.5 rounded-xl sm:rounded-lg xq-btn-secondary flex items-center justify-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">设置</span>
            </button>

            <button
              type="button"
              onClick={onOpenAccount}
              aria-label={isLoggedIn ? `棋手档案（${nickname || '棋友'}）` : '棋手档案与多端同步'}
              title="棋手档案与多端同步"
              className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-[38px] sm:px-2.5 rounded-xl sm:rounded-lg xq-btn-secondary flex items-center justify-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isLoggedIn ? (
                <>
                  <span
                    className="w-5 h-5 rounded-[5px] inline-flex items-center justify-center text-[11px] font-serif-sc font-bold shrink-0"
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
                  <User className="w-4 h-4 sm:w-3.5 sm:h-3.5 xq-text-secondary shrink-0" />
                  <span className="hidden md:inline">档案</span>
                </>
              )}
              {syncStatus === 'conflict' && (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-radar-warn)' }} />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* 主内容区 */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-2.5 sm:px-6 pt-1.5 sm:pt-3.5 pb-[calc(3.85rem+env(safe-area-inset-bottom,0px))] lg:pb-6">
        {children}
      </main>

      {/* 移动端固定 4 项底部导航栏（52px + 安全区） */}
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
                    className="absolute top-0 w-7 h-[2px] rounded-b-full"
                    style={{ backgroundColor: 'var(--xq-accent-gold)' }}
                  />
                )}
                <Icon className="w-[19px] h-[19px]" strokeWidth={active ? 2.25 : 1.85} />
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
