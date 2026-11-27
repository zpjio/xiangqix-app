import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { AccountAuthMethod, UserProgress } from '../types/xiangqi';
import { buildLocalArchiveDigest } from '../utils/accountSession';
import { BottomSheetModal } from './ui';

interface LoginModalProps {
  open: boolean;
  progress: UserProgress;
  onClose: () => void;
  onLoginSuccess: (payload: {
    authMethod: AccountAuthMethod;
    rawIdentifier: string;
    nickname?: string;
    otpCode?: string;
    password?: string;
  }) => void;
}

export const LoginModal: React.FC<LoginModalProps> = ({
  open,
  progress,
  onClose,
  onLoginSuccess,
}) => {
  const [mode, setMode] = useState<'wechat' | 'email-recovery'>('wechat');
  const [agreed, setAgreed] = useState(false);
  const [agreeShake, setAgreeShake] = useState(false);
  const [policyDoc, setPolicyDoc] = useState<'terms' | 'privacy' | null>(null);

  // 邮箱找回登录（次级按需展开，不干扰默认极简主界面）
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const submitTimerRef = useRef<number | null>(null);

  const digest = useMemo(() => buildLocalArchiveDigest(progress), [progress]);
  const isCalibrated =
    progress.rankProfile.rankedGames > 0 ||
    Boolean(progress.rankProfile.quickAssessmentCompletedAt);

  useEffect(() => {
    if (!open) {
      setMode('wechat');
      setErrorText(null);
      setIsSubmitting(false);
      setAgreeShake(false);
      setPolicyDoc(null);
      setPassword('');
      if (submitTimerRef.current) {
        window.clearTimeout(submitTimerRef.current);
        submitTimerRef.current = null;
      }
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (submitTimerRef.current) {
        window.clearTimeout(submitTimerRef.current);
      }
    };
  }, []);

  const triggerLogin = (
    authMethod: AccountAuthMethod,
    rawIdentifier: string,
    extra?: { password?: string }
  ) => {
    setErrorText(null);
    setIsSubmitting(true);
    if (submitTimerRef.current) {
      window.clearTimeout(submitTimerRef.current);
    }
    submitTimerRef.current = window.setTimeout(() => {
      setIsSubmitting(false);
      onLoginSuccess({
        authMethod,
        rawIdentifier,
        password: extra?.password,
      });
    }, 220);
  };

  const ensureAgreed = (): boolean => {
    if (agreed) return true;
    setErrorText('请先阅读并勾选同意《用户协议》与《隐私政策》');
    setAgreeShake(true);
    window.setTimeout(() => setAgreeShake(false), 600);
    return false;
  };

  const handleWechatLogin = () => {
    if (isSubmitting) return;
    if (!ensureAgreed()) return;
    triggerLogin('wechat', 'wx_mobile_quick_auth');
  };

  const handleEmailRecoverySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!ensureAgreed()) return;

    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorText('请输入格式正确的已绑定邮箱地址');
      return;
    }
    if (password.trim().length < 6) {
      setErrorText('请输入至少 6 位登录密码或验证码');
      return;
    }
    triggerLogin('email', trimmedEmail, { password: password.trim() });
  };

  return (
    <BottomSheetModal
      open={open}
      onClose={onClose}
      title="登录象棋X 云端账号"
      closeLabel="关闭登录窗口"
      maxWidthClass="sm:max-w-[420px]"
    >
      <div className="flex flex-col gap-4 pt-0.5">
        {/* 本机档案保障摘要卡（严格对齐移动端极简双行结构） */}
        <div
          className="rounded-2xl border px-3.5 py-3 xq-surface flex items-start gap-2.5"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <ShieldCheck
            className="w-5 h-5 shrink-0 mt-0.5"
            style={{ color: 'var(--xq-accent-jade)' }}
          />
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-semibold xq-text-primary leading-snug">
              本地功能永久离线免费 · 登录后可跨电脑与手机增量同步
            </div>
            <div className="text-xs xq-text-secondary font-mono-tabular mt-1 leading-relaxed">
              本机档案：
              {isCalibrated ? `${digest.rankName}（${digest.elo} 分）` : '待定级'}
              {' · '}收藏 {digest.savedGamesCount} 局{' · '}错题 {digest.mistakeCount} 道
            </div>
          </div>
        </div>

        {mode === 'wechat' ? (
          <>
            {/* 核心唯一主按钮：微信一键登录 */}
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleWechatLogin}
              className="w-full min-h-[50px] px-4 rounded-2xl text-[15px] font-semibold text-white flex items-center justify-center gap-2 cursor-pointer transition-opacity active:opacity-90 disabled:opacity-70 shadow-sm"
              style={{
                backgroundColor: '#1F9D6B',
              }}
            >
              <ShieldCheck className="w-5 h-5 shrink-0" />
              <span>{isSubmitting ? '正在授权并合并本机档案…' : '微信一键登录'}</span>
            </button>

            {/* 换机与邮箱找回说明 */}
            <p className="text-xs xq-text-secondary leading-relaxed">
              登录后可在「个人中心 → 统一账号与备份」绑定常用邮箱，换设备或微信变动时可用邮箱验证码找回云端棋谱。
            </p>
          </>
        ) : (
          /* 按需展开：已绑定邮箱找回登录 */
          <form onSubmit={handleEmailRecoverySubmit} className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setMode('wechat');
                  setErrorText(null);
                }}
                className="min-h-[32px] text-xs font-medium xq-text-secondary hover:text-[var(--xq-text-primary)] inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>返回微信一键登录</span>
              </button>
              <span className="text-[11px] xq-text-muted">已绑定邮箱找回</span>
            </div>

            <input
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (errorText) setErrorText(null);
              }}
              placeholder="输入已绑定的常用邮箱"
              className="w-full min-h-[44px] px-3.5 rounded-xl border text-sm xq-elevated xq-text-primary placeholder:text-[var(--xq-text-muted)] focus:outline-none focus:border-[var(--xq-accent-gold)]"
              style={{ borderColor: 'var(--xq-border-strong)' }}
            />

            <input
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errorText) setErrorText(null);
              }}
              placeholder="输入邮箱验证码或密码（至少 6 位）"
              className="w-full min-h-[44px] px-3.5 rounded-xl border text-sm xq-elevated xq-text-primary placeholder:text-[var(--xq-text-muted)] focus:outline-none focus:border-[var(--xq-accent-gold)]"
              style={{ borderColor: 'var(--xq-border-strong)' }}
            />

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[48px] rounded-2xl xq-btn-primary text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
            >
              <Mail className="w-4 h-4 shrink-0" />
              <span>{isSubmitting ? '正在验证并同步档案…' : '邮箱登录并找回棋谱'}</span>
            </button>
          </form>
        )}

        {/* 自定义主题适配协议勾选行（消除暗色下刺眼原生白方块） */}
        <div className="flex flex-col gap-2">
          <div
            className="flex items-start gap-2.5 rounded-xl px-1 py-0.5 transition-colors"
            style={
              agreeShake
                ? { outline: '1px solid var(--xq-accent-crimson)', outlineOffset: '4px' }
                : undefined
            }
          >
            <button
              type="button"
              role="checkbox"
              aria-checked={agreed}
              aria-label="同意用户协议与隐私政策"
              onClick={() => {
                setAgreed((v) => !v);
                if (errorText) setErrorText(null);
              }}
              className="w-5 h-5 mt-0.5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              style={
                agreed
                  ? {
                      backgroundColor: '#1F9D6B',
                      borderColor: '#1F9D6B',
                      color: '#FFFFFF',
                    }
                  : {
                      backgroundColor: 'var(--xq-bg-elevated)',
                      borderColor: 'var(--xq-border-strong)',
                    }
              }
            >
              {agreed && <Check className="w-3.5 h-3.5 stroke-[2.8]" />}
            </button>

            <div className="text-xs xq-text-secondary leading-relaxed select-none">
              <span
                onClick={() => {
                  setAgreed((v) => !v);
                  if (errorText) setErrorText(null);
                }}
                className="cursor-pointer"
              >
                我已阅读并同意
              </span>
              <button
                type="button"
                onClick={() => setPolicyDoc((d) => (d === 'terms' ? null : 'terms'))}
                className="font-medium underline-offset-2 hover:underline cursor-pointer mx-0.5"
                style={{ color: 'var(--xq-text-primary)' }}
              >
                《用户协议》
              </button>
              <span>与</span>
              <button
                type="button"
                onClick={() => setPolicyDoc((d) => (d === 'privacy' ? null : 'privacy'))}
                className="font-medium underline-offset-2 hover:underline cursor-pointer mx-0.5"
                style={{ color: 'var(--xq-text-primary)' }}
              >
                《隐私政策》
              </button>
              <span
                onClick={() => {
                  setAgreed((v) => !v);
                  if (errorText) setErrorText(null);
                }}
                className="cursor-pointer"
              >
                （版本 2026-11），仅同步我主动保存的棋谱与学习进度。
              </span>
            </div>
          </div>

          {policyDoc && (
            <div
              className="rounded-xl border px-3 py-2.5 xq-elevated text-[11.5px] xq-text-secondary leading-relaxed"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              {policyDoc === 'terms' ? (
                <>
                  <div className="font-semibold xq-text-primary mb-1">用户协议摘要（2026-11）</div>
                  象棋X 本地对弈、拆棋与离线学习功能永久免费。登录云端账号仅用于跨设备保存您的棋谱档案、段位与错题复习进度，您可随时导出或注销账号。
                </>
              ) : (
                <>
                  <div className="font-semibold xq-text-primary mb-1">隐私政策摘要（2026-11）</div>
                  我们严格遵循最小必要原则，仅在您主动登录后加密同步您保存的棋谱、收藏与训练记录，不采集通讯录、位置或与象棋学习无关的隐私数据。
                </>
              )}
            </div>
          )}

          {errorText && (
            <div
              className="text-xs flex items-center gap-1.5 px-1"
              style={{ color: 'var(--xq-accent-crimson)' }}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{errorText}</span>
            </div>
          )}
        </div>

        {/* 次级操作行：暂不登录 + 低调邮箱找回入口 */}
        <div className="flex flex-col items-center gap-1 pt-0.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 rounded-xl text-xs font-medium xq-text-secondary hover:text-[var(--xq-text-primary)] cursor-pointer transition-colors"
          >
            暂不登录，继续离线使用
          </button>

          {mode === 'wechat' && (
            <button
              type="button"
              onClick={() => {
                setMode('email-recovery');
                setErrorText(null);
              }}
              className="min-h-[32px] px-3 text-[11.5px] xq-text-muted hover:text-[var(--xq-text-primary)] cursor-pointer transition-colors"
            >
              换设备？使用已绑定邮箱找回登录
            </button>
          )}
        </div>

        {/* 底部安全同步说明（替代冰冷的网关地址） */}
        <div
          className="pt-3 border-t flex items-center justify-center gap-1.5 text-[11px] xq-text-muted"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <Lock className="w-3 h-3 shrink-0" />
          <span>云端加密增量同步 · 电脑与手机同账号互通</span>
        </div>
      </div>
    </BottomSheetModal>
  );
};
