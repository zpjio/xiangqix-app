import React from 'react';
import { Trophy } from 'lucide-react';
import { ArenaLeaderboardEntry } from '../../services/backendApi';

interface ArenaLeaderboardCardProps {
  entries: ArenaLeaderboardEntry[];
  userRank: number | null;
  expectedSteps: number;
  userNickname?: string;
}

export const ArenaLeaderboardCard: React.FC<ArenaLeaderboardCardProps> = ({
  entries,
  userRank,
  expectedSteps,
  userNickname,
}) => {
  if (entries.length === 0) return null;

  return (
    <div
      className="pt-3 border-t flex flex-col gap-2"
      style={{ borderColor: 'var(--xq-border-subtle)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-serif-sc font-bold xq-text-primary flex items-center gap-1.5">
          <Trophy className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
          <span>同局破关步数擂台</span>
        </span>
        <span className="text-[11px] font-mono-tabular xq-text-muted">
          {userRank ? `我的排名 #${userRank}` : `标准 ${expectedSteps} 步杀`}
        </span>
      </div>
      <div
        className="rounded-xl overflow-hidden divide-y xq-elevated"
        style={{ borderColor: 'var(--xq-border-subtle)' }}
      >
        {entries.slice(0, 5).map((item, idx) => {
          const isMe = item.nickname === (userNickname || '本机棋友');
          return (
            <div
              key={item.id}
              className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-4 font-mono-tabular font-bold shrink-0"
                  style={{ color: idx === 0 ? 'var(--xq-accent-gold)' : 'var(--xq-text-muted)' }}
                >
                  {idx + 1}
                </span>
                <span className="font-serif-sc font-semibold truncate xq-text-primary">
                  {item.nickname}
                  {isMe ? '（我）' : ''}
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono-tabular shrink-0">
                <span className="xq-text-muted text-[11px]">{item.elo}</span>
                <span
                  className="font-bold"
                  style={{
                    color:
                      item.steps <= expectedSteps
                        ? 'var(--xq-accent-jade)'
                        : 'var(--xq-text-primary)',
                  }}
                >
                  {item.steps} 步
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
