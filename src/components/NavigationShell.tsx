import React from 'react';
import { BookOpen, Compass, Eye, Moon, PenTool, SlidersHorizontal, Sun, Swords, Trophy, Volume2, VolumeX } from 'lucide-react';
import { AppTheme, MobileTab } from '../types/xiangqi';

interface NavigationShellProps {
  activeTab: MobileTab;
  theme: AppTheme;
  soundEnabled: boolean;
  isOnline: boolean;
  onChangeTab: (tab: MobileTab) => void;
  onCycleTheme: () => void;
  onToggleSound: () => void;
  onOpenSettings: () => void;
  children: React.ReactNode;
}

const TABS: { id: MobileTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'play', label: '对弈', icon: Swords },
  { id: 'opening', label: '开局', icon: BookOpen },
  { id: 'challenge', label: '残局', icon: Trophy },
  { id: 'studio', label: '研盘', icon: PenTool },
];

export const NavigationShell: React.FC<NavigationShellProps> = ({
  activeTab,
  theme,
  soundEnabled,
  isOnline,
  onChangeTab,
  onCycleTheme,
  onToggleSound,
  onOpenSettings,
  children,
}) => {
  const themeLabel = theme === 'eyecare' ? '护眼' : theme === 'light' ? '浅色' : '夜案';

  return (
    <div className="min-h-dvh flex flex-col xq-canvas">
      {/* Top Bar: 严格保持 3-Zone 契约 & 与 zpjio/xiangqix-ui 一致的朱砂「象」印 Logo */}
      <header
        className="sticky top-0 z-40 h-12 sm:h-13 px-3 sm:px-6 border-b xq-surface backdrop-blur-md flex items-center justify-between gap-4 sm:gap-8 select-none shrink-0"
        style={{ borderColor: 'var(--xq-border-subtle)' }}
      >
        {/* Zone 1: 同源 Logo */}
        <a
          href="#play"
          onClick={(e) => {
            e.preventDefault();
            onChangeTab('play');
          }}
          className="font-serif-sc font-bold text-base tracking-wide xq-text-primary whitespace-nowrap shrink-0 flex items-center gap-2 min-h-[44px]"
        >
          <span
            className="w-6 h-6 rounded-md inline-flex items-center justify-center text-[#F6F1E7] text-xs font-bold shadow-xs"
            style={{ backgroundColor: 'var(--xq-eval-red)' }}
          >
            象
          </span>
          <span>象棋X</span>
        </a>

        {/* Zone 2: 桌面端 5 项单行导航 (>=1024px) */}
        <nav className="hidden lg:flex items-center gap-7 text-sm font-medium" aria-label="主功能导航">
          {TABS.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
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

        {/* Zone 3: 精简系统快捷按钮 */}
        <div className="flex items-center gap-1.5 shrink-0">
          {!isOnline && (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-md xq-elevated xq-text-secondary whitespace-nowrap">
              离线模式
            </span>
          )}
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundEnabled ? '静音' : '开启音效'}
            className="min-w-[40px] min-h-[40px] rounded-lg xq-btn-secondary flex items-center justify-center cursor-pointer"
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4" style={{ color: 'var(--xq-accent-gold)' }} />
            ) : (
              <VolumeX className="w-4 h-4 xq-text-muted" />
            )}
          </button>
          <button
            type="button"
            onClick={onCycleTheme}
            aria-label={`切换主题，当前${themeLabel}`}
            className="min-h-[40px] px-2.5 rounded-lg xq-btn-secondary flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? (
              <Moon className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
            ) : theme === 'light' ? (
              <Sun className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
            ) : (
              <Eye className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-jade)' }} />
            )}
            <span>{themeLabel}</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="打开设置"
            className="min-w-[40px] min-h-[40px] rounded-lg xq-btn-secondary flex items-center justify-center cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 py-3 sm:py-5 pb-20 lg:pb-6">
        {children}
      </main>

      {/* Mobile Bottom Tab Bar (<1024px) */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t xq-surface backdrop-blur-md pb-safe"
        style={{ borderColor: 'var(--xq-border-subtle)' }}
        aria-label="移动端底部导航"
      >
        <div className="grid grid-cols-4 h-14 items-center max-w-lg mx-auto">
          {TABS.map((t) => {
            const Icon = t.icon || Compass;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTab(t.id)}
                className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors"
                style={{ color: active ? 'var(--xq-accent-gold)' : 'var(--xq-text-muted)' }}
              >
                <Icon className="w-5 h-5" />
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
