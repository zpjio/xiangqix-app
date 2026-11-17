import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, KeyRound, Laptop, Mail, ShieldCheck, Smartphone } from 'lucide-react';
import { getBackendConnectionInfo, requestPhoneOtp } from '../services/backendApi';
import { AccountAuthMethod, UserProgress } from '../types/xiangqi';
import { buildLocalArchiveDigest } from '../utils/accountSession';
import { BottomSheetModal } from './ui/BottomSheetModal';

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

const QR_MATRIX: number[][] = [
  [1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1],
  [1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1],
  [1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 0, 1],
  [1, 0, 1, 1, 1, 0, 1, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1],
  [1, 0, 1, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1],
  [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1],
  [1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1],
  [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [1, 0, 1, 1, 0, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 1, 0],
  [0, 1, 1, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 1],
  [1, 1, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 1, 0],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 0, 1],
  [1, 0, 1, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 1, 1, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 0, 1, 1],
  [1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [1, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0],
  [1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1, 0, 1, 0, 0, 1],
  [1, 0, 1, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1],
  [1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1, 0],
  [1, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 1, 0, 1, 0, 1, 1, 1],
  [1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1],
];

export const LoginModal: React.FC<LoginModalProps> = ({
  open,
  progress,
  onClose,
  onLoginSuccess,
}) => {
  const [method, setMethod] = useState<AccountAuthMethod>('phone');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpMessage, setOtpMessage] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(0);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const submitTimerRef = useRef<number | null>(null);

  const digest = useMemo(() => buildLocalArchiveDigest(progress), [progress]);
  const connInfo = useMemo(() => getBackendConnectionInfo(), []);

  useEffect(() => {
    if (!open) {
      setErrorText(null);
      setIsSubmitting(false);
      setOtp('');
      setOtpSent(false);
      setOtpMessage(null);
      setCountdown(0);
      setPassword('');
      setNickname('');
      if (submitTimerRef.current) {
        window.clearTimeout(submitTimerRef.current);
        submitTimerRef.current = null;
      }
      return;
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (submitTimerRef.current) {
        window.clearTimeout(submitTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setInterval(() => {
      setCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [countdown]);

  const handleSendOtp = async () => {
    setErrorText(null);
    const cleaned = phone.replace(/\D/g, '');
    if (!/^1[3-9]\d{9}$/.test(cleaned)) {
      setErrorText('请输入有效的 11 位中国大陆手机号，或点击右上方「公测体验号」');
      return;
    }
    setPhone(cleaned);
    const res = await requestPhoneOtp(cleaned);
    if (!res.ok) {
      setErrorText(res.message);
      return;
    }
    setOtpSent(true);
    setOtpMessage(res.message);
    setCountdown(60);
    if (res.sandboxCode && !otp) {
      setOtp(res.sandboxCode);
    }
  };

  const handleFillPhoneDemo = () => {
    setErrorText(null);
    setPhone('13800138888');
    setOtp('8888');
    setOtpSent(true);
    setOtpMessage('公测免密体验验证码已就绪：8888');
    setCountdown(60);
  };

  const handleFillEmailDemo = () => {
    setErrorText(null);
    setEmail('chess@xiangqix.app');
    setPassword('xiangqix2026');
  };

  const completeLogin = (
    authMethod: AccountAuthMethod,
    rawIdentifier: string,
    customNickname?: string,
    extra?: { otpCode?: string; password?: string }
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
        nickname: customNickname?.trim() || undefined,
        otpCode: extra?.otpCode,
        password: extra?.password,
      });
    }, 240);
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorText(null);

    if (method === 'phone') {
      const cleaned = phone.replace(/\D/g, '');
      if (!/^1[3-9]\d{9}$/.test(cleaned)) {
        setErrorText('请输入 11 位有效手机号');
        return;
      }
      if (!/^\d{4,6}$/.test(otp.trim())) {
        setErrorText('请输入 4~6 位短信验证码（公测沙盒体验码为 8888）');
        return;
      }
      completeLogin('phone', cleaned, nickname, { otpCode: otp.trim() });
      return;
    }

    if (method === 'email') {
      const trimmedEmail = email.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        setErrorText('请输入格式正确的电子邮箱地址');
        return;
      }
      if (password.trim().length < 6) {
        setErrorText('密码长度至少为 6 位');
        return;
      }
      completeLogin('email', trimmedEmail, nickname, { password: password.trim() });
    }
  };

  const tabs: { id: AccountAuthMethod; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'phone', label: '手机验证码', icon: Smartphone },
    { id: 'email', label: '邮箱密码', icon: Mail },
    { id: 'desktop-qr', label: '桌面扫码配对', icon: Laptop },
  ];

  return (
    <BottomSheetModal
      open={open}
      onClose={onClose}
      title="登录象棋X 云书房"
      closeLabel="关闭登录窗口"
      maxWidthClass="sm:max-w-[440px]"
    >
      <div className="flex flex-col gap-4">
        {/* 游客档案护航摘要 */}
        <div
          className="p-3 rounded-xl xq-surface border flex items-start gap-2.5"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--xq-accent-jade)' }} />
          <div className="min-w-0">
            <div className="text-xs font-semibold xq-text-primary">本机学习档案自动合并，与桌面版实时互通</div>
            <div className="text-[11px] xq-text-secondary font-mono-tabular mt-0.5">
              自测 {digest.rankName} ({digest.elo} 分) · 珍藏 {digest.savedGamesCount} 局 · 破关 {digest.solvedPuzzlesCount} 题
            </div>
          </div>
        </div>

        {/* 登录方式分段切换 */}
        <div
          className="grid grid-cols-3 gap-1 p-1 rounded-xl xq-surface border"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
          role="tablist"
          aria-label="选择登录方式"
        >
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = method === t.id;
            const shortLabel =
              t.id === 'desktop-qr' ? '扫码配对' : t.id === 'phone' ? '手机登录' : t.label;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setMethod(t.id);
                  setErrorText(null);
                }}
                className={`min-h-[44px] px-1.5 sm:px-2 rounded-lg text-[11px] sm:text-xs font-medium flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active ? 'xq-btn-primary font-semibold' : 'xq-text-secondary hover:text-[var(--xq-text-primary)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="min-[390px]:hidden">{shortLabel}</span>
                <span className="hidden min-[390px]:inline">{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* 方式一：手机号 + 验证码 */}
        {method === 'phone' && (
          <form onSubmit={handleSubmitForm} className="flex flex-col gap-3">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="xqx-login-phone" className="text-xs font-medium xq-text-secondary">
                  手机号码
                </label>
                <button
                  type="button"
                  onClick={handleFillPhoneDemo}
                  className="text-[11px] font-medium cursor-pointer hover:underline"
                  style={{ color: 'var(--xq-accent-gold)' }}
                >
                  公测体验号
                </button>
              </div>
              <input
                id="xqx-login-phone"
                type="tel"
                inputMode="numeric"
                maxLength={11}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="输入 11 位手机号（新号自动建档）"
                className="w-full min-h-[44px] px-3 rounded-xl xq-elevated border text-sm xq-text-primary font-mono-tabular focus:outline-none focus:ring-2 focus:ring-[var(--xq-accent-gold)]"
                style={{ borderColor: 'var(--xq-border-strong)' }}
              />
            </div>

            <div>
              <label htmlFor="xqx-login-otp" className="text-xs font-medium xq-text-secondary block mb-1.5">
                短信验证码
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="xqx-login-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="输入 4~6 位验证码"
                  className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl xq-elevated border text-sm xq-text-primary font-mono-tabular focus:outline-none focus:ring-2 focus:ring-[var(--xq-accent-gold)]"
                  style={{ borderColor: 'var(--xq-border-strong)' }}
                />
                <button
                  type="button"
                  disabled={countdown > 0}
                  onClick={() => void handleSendOtp()}
                  className="min-h-[44px] px-3.5 rounded-xl xq-btn-secondary text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {countdown > 0 ? `${countdown}s 后重发` : '获取验证码'}
                </button>
              </div>
              {otpSent && (
                <div className="mt-1.5 text-[11px] flex items-center gap-1" style={{ color: 'var(--xq-accent-jade)' }}>
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{otpMessage || '验证码已发送，请查收并完成登录'}</span>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="xqx-login-nick-phone" className="text-xs font-medium xq-text-secondary block mb-1.5">
                棋友雅号（选填，可在名片中随时修改）
              </label>
              <input
                id="xqx-login-nick-phone"
                type="text"
                maxLength={14}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="例如：松风棋士、金陵夜弈"
                className="w-full min-h-[44px] px-3 rounded-xl xq-elevated border text-sm xq-text-primary focus:outline-none focus:ring-2 focus:ring-[var(--xq-accent-gold)]"
                style={{ borderColor: 'var(--xq-border-strong)' }}
              />
            </div>

            {errorText && (
              <div className="text-xs flex items-center gap-1.5" style={{ color: 'var(--xq-accent-crimson)' }}>
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{errorText}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[46px] mt-1 rounded-xl xq-btn-primary text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
            >
              <KeyRound className="w-4 h-4 shrink-0" />
              <span>{isSubmitting ? '正在验证并合并本地档案...' : '登录并合并本地档案'}</span>
            </button>
          </form>
        )}

        {/* 方式二：邮箱 + 密码 */}
        {method === 'email' && (
          <form onSubmit={handleSubmitForm} className="flex flex-col gap-3">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="xqx-login-email" className="text-xs font-medium xq-text-secondary">
                  电子邮箱
                </label>
                <button
                  type="button"
                  onClick={handleFillEmailDemo}
                  className="text-[11px] font-medium cursor-pointer hover:underline"
                  style={{ color: 'var(--xq-accent-gold)' }}
                >
                  公测体验邮箱
                </button>
              </div>
              <input
                id="xqx-login-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full min-h-[44px] px-3 rounded-xl xq-elevated border text-sm xq-text-primary focus:outline-none focus:ring-2 focus:ring-[var(--xq-accent-gold)]"
                style={{ borderColor: 'var(--xq-border-strong)' }}
              />
            </div>

            <div>
              <label htmlFor="xqx-login-pwd" className="text-xs font-medium xq-text-secondary block mb-1.5">
                登录密码
              </label>
              <input
                id="xqx-login-pwd"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="至少 6 位字符"
                className="w-full min-h-[44px] px-3 rounded-xl xq-elevated border text-sm xq-text-primary focus:outline-none focus:ring-2 focus:ring-[var(--xq-accent-gold)]"
                style={{ borderColor: 'var(--xq-border-strong)' }}
              />
            </div>

            <div>
              <label htmlFor="xqx-login-nick-email" className="text-xs font-medium xq-text-secondary block mb-1.5">
                棋友雅号（选填）
              </label>
              <input
                id="xqx-login-nick-email"
                type="text"
                maxLength={14}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="未填则默认取邮箱前缀"
                className="w-full min-h-[44px] px-3 rounded-xl xq-elevated border text-sm xq-text-primary focus:outline-none focus:ring-2 focus:ring-[var(--xq-accent-gold)]"
                style={{ borderColor: 'var(--xq-border-strong)' }}
              />
            </div>

            {errorText && (
              <div className="text-xs flex items-center gap-1.5" style={{ color: 'var(--xq-accent-crimson)' }}>
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{errorText}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[46px] mt-1 rounded-xl xq-btn-primary text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
            >
              <Mail className="w-4 h-4 shrink-0" />
              <span>{isSubmitting ? '正在登录并同步...' : '邮箱登录并保留档案'}</span>
            </button>
          </form>
        )}

        {/* 方式三：桌面客户端扫码直连 */}
        {method === 'desktop-qr' && (
          <div className="flex flex-col items-center text-center gap-3 py-1">
            <div
              className="p-3 rounded-2xl border bg-[#FAF6EE] shadow-xs"
              style={{ borderColor: 'var(--xq-border-strong)' }}
              aria-label="桌面版配对二维码"
            >
              <svg width="148" height="148" viewBox="0 0 21 21" className="block" role="img" aria-label="象棋X 桌面配对二维码">
                {QR_MATRIX.map((row, r) =>
                  row.map((cell, c) =>
                    cell === 1 ? (
                      <rect key={`${r}-${c}`} x={c} y={r} width={0.96} height={0.96} fill="#2D2821" rx={0.14} />
                    ) : null
                  )
                )}
                <rect x="8.2" y="8.2" width="4.6" height="4.6" rx="0.8" fill="#A62E28" stroke="#FAF6EE" strokeWidth="0.45" />
                <text
                  x="10.5"
                  y="11.35"
                  textAnchor="middle"
                  fill="#FAF6EE"
                  fontSize="2.7"
                  fontWeight="bold"
                  fontFamily="Noto Serif SC, serif"
                >
                  象
                </text>
              </svg>
            </div>

            <div className="max-w-xs">
              <div className="text-xs font-semibold xq-text-primary">象棋X 桌面版扫码互联</div>
              <div className="text-[11px] xq-text-secondary mt-1 leading-relaxed">
                在 macOS / Windows 桌面客户端打开「个人中心 · 扫码授权」，即可与当前 Web 端共享全部棋谱、段位与错题复习进度。
              </div>
            </div>

            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => completeLogin('desktop-qr', 'desktop-studio', nickname || '书房棋友')}
              className="w-full min-h-[46px] rounded-xl xq-btn-primary text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
            >
              <Laptop className="w-4 h-4 shrink-0" />
              <span>{isSubmitting ? '正在配对桌面端并合并...' : '已扫码 · 确认配对桌面端'}</span>
            </button>
          </div>
        )}

        <div className="text-[11px] xq-text-muted text-center leading-relaxed pt-1 border-t" style={{ borderColor: 'var(--xq-border-subtle)' }}>
          {connInfo.mode === 'cloud-production'
            ? `已连接象棋X 云同步网关 (${connInfo.endpointLabel}) · 支持 Web 与桌面客户端实时互通`
            : '公测免密直通模式 · 本机进度与云同步协议 v1 已就绪（配置 VITE_API_BASE_URL 自动切换正式云网关）'}
        </div>
      </div>
    </BottomSheetModal>
  );
};
