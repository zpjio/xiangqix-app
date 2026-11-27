import React from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  PenTool,
  Settings,
  Swords,
  User,
} from 'lucide-react';
import { AppTheme, MobileTab, SyncStatus } from '../types/xiangqi';

interface NavigationShellProps {
  activeTab: MobileTab;
  theme?: AppTheme;
  isOnline: boolean;
  isLoggedIn: boolean;
  nickname?: string;
  sealChar?: string;
  rankShortName?: string;
  syncStatus?: SyncStatus;
  topContextLabel?: string;
  topActionSlot?: React.ReactNode;
  onChangeTab: (tab: MobileTab) => void;
  onPrefetchTab?: (tab: MobileTab) => void;
  onCycleTheme?: () => void;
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
  isOnline,
  isLoggedIn,
  nickname,
  sealChar,
  rankShortName,
  syncStatus = 'idle',
  topContextLabel,
  topActionSlot,
  onChangeTab,
  onPrefetchTab,
  onOpenSettings,
  onOpenAccount,
  children,
}) => {
  return (
    <div className="min-h-dvh flex flex-col xq-canvas overflow-x-clip">
      {/* 极简成熟顶栏：左个人头像 · 中导航/页名 · 右情境轻按钮 + 小齿轮设置 */}
      <header
        className="sticky top-0 z-40 pt-safe border-b backdrop-blur-md select-none shrink-0 xq-shell-header"
        style={{ backgroundColor: 'var(--xq-bg-glass)', borderColor: 'var(--xq-border-subtle)' }}
      >
        <div
          className="max-w-6xl mx-auto h-11 sm:h-12 pl-2.5 sm:pl-6 pr-2.5 sm:pr-6 flex items-center justify-between gap-2 sm:gap-8"
          style={{
            paddingRight: 'max(0.625rem, calc(0.5rem + var(--xq-capsule-right-inset, 0px)))',
          }}
        >
          {/* 左：个人中心头像入口（全端统一，替换传统占位 Logo） */}
          <button
            type="button"
            onClick={onOpenAccount}
            aria-label={isLoggedIn ? `个人中心（${nickname || '棋友'}）` : '打开个人中心'}
            title="个人中心"
            className="min-h-[40px] min-w-[40px] pr-1.5 rounded-xl flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.97] transition-transform"
          >
            {isLoggedIn ? (
              <span
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full inline-flex items-center justify-center text-xs font-serif-sc font-bold shrink-0 shadow-xs"
                style={{
                  backgroundColor: 'var(--xq-eval-red)',
                  color: 'var(--xq-text-on-accent)',
                }}
              >
                {sealChar || '棋'}
              </span>
            ) : (
              <span
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full border inline-flex items-center justify-center shrink-0 xq-surface"
                style={{ borderColor: 'var(--xq-border-strong)' }}
              >
                <User className="w-4 h-4 xq-text-secondary" />
              </span>
            )}
            <span className="flex flex-col items-start leading-none min-w-0">
              {isLoggedIn && (
                <span className="hidden sm:inline text-xs font-semibold xq-text-primary max-w-[84px] truncate">
                  {nickname || '棋友'}
                </span>
              )}
              {rankShortName && (
                <span
                  className={`font-mono-tabular whitespace-nowrap ${
                    isLoggedIn
                      ? 'text-[11px] sm:text-[10.5px] sm:mt-0.5 font-semibold'
                      : 'text-xs font-semibold'
                  }`}
                  style={{ color: 'var(--xq-accent-gold)' }}
                >
                  {rankShortName}
                </span>
              )}
            </span>
            {syncStatus === 'conflict' && (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-radar-warn)' }} />
            )}
          </button>

          {/* 中：移动端当前页标题 / 桌面端四项单行导航 */}
          <div className="lg:hidden min-w-0 flex-1 text-center px-1">
            {topContextLabel && (
              <span className="block truncate text-[13px] font-semibold xq-text-primary">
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

          {/* 右：单情境轻按钮（如「电脑续拆」/「静心」）+ 小齿轮设置图标 */}
          <div className="flex items-center gap-1.5 shrink-0">
            {!isOnline && (
              <span className="hidden min-[390px]:inline text-[11px] font-medium xq-text-muted whitespace-nowrap mr-0.5">
                离线
              </span>
            )}

            {topActionSlot}

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="设置"
              title="设置"
              className="min-w-[40px] min-h-[40px] rounded-xl xq-btn-secondary flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Settings className="w-[18px] h-[18px]" />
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
