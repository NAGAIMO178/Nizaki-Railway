import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { X, Mail, ShieldCheck, ArrowRight, Sparkles, KeyRound } from 'lucide-react';
import nizakiIdLogoWhite from '../assets/images/nizaki-id-logo-white.png';
import { UserProfile } from '../types';
import { PrivacyPolicyModal } from './PrivacyPolicyModal';
import { PasswordInput } from './PasswordInput';
import { useBackClose } from '../utils/backClose';
import {
  loginWithPassword,
  loginWithGoogle,
  startLineVerification,
  verifyLineAndRegister,
  startPasswordReset,
  resetPassword,
  LINE_OA_ADD_FRIEND_URL,
} from '../utils/accountApi';

interface LoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLogin: (user: UserProfile) => void;
  reason?: string;
  onSuccessCallback?: () => void;
  startMode?: 'login' | 'register'; // 開くときに、どちらの画面から始めるか(指定が無ければ、前のまま)
  googleCredential?: string; // はじめての画面の Google ボタンで受け取った ID トークン(開いたら、そのまま続ける)
  onGoogleCredentialUsed?: () => void;
}

import { MAX_EMAIL_LENGTH, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, validatePassword } from '../utils/passwordRules';
import { trackEvent } from '../utils/analytics';
import { GoogleSignInButton } from './GoogleSignInButton';

// サーバー(GAS)が古いあいだや、通信できないときの文
const GOOGLE_UNAVAILABLE = 'いまはGoogleでログインできません。メールアドレスとパスワードをお使いください。';

type RegisterStep = 'form' | 'line-wait';
// パスワードを忘れたとき(再設定): メールを入れる → 合言葉をLINEに送る → コードと新しいパスワードを入れる
type ResetStep = 'form' | 'line-wait';

export const LoginModal: React.FC<LoginModalProps> = ({
  isOpen,
  onClose,
  onLogin,
  reason,
  onSuccessCallback,
  startMode,
  googleCredential,
  onGoogleCredentialUsed,
}) => {
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [registerStep, setRegisterStep] = useState<RegisterStep>('form');
  const [isResetMode, setIsResetMode] = useState(false);
  const [resetStep, setResetStep] = useState<ResetStep>('form');
  const [notice, setNotice] = useState<string | null>(null);

  const [idOrEmail, setIdOrEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [lineToken, setLineToken] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isPolicyOpen, setIsPolicyOpen] = useState(false);
  // Google の続き。link: 同じメールの会員に、パスワードで結び付ける / consent: 新しく登録する前の同意
  const [googleStep, setGoogleStep] = useState<{ kind: 'link' | 'consent'; credential: string; email: string } | null>(null);
  const googleRef = useRef<(credential: string) => void>(() => undefined);
  const handledCredential = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => setResendCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const resetAll = () => {
    setIsRegisterMode(false);
    setRegisterStep('form');
    setIsResetMode(false);
    setResetStep('form');
    setNotice(null);
    setIdOrEmail('');
    setPassword('');
    setConfirmPassword('');
    setOtpCode('');
    setLineToken('');
    setError(null);
    setIsSubmitting(false);
    setResendCooldown(0);
    setGoogleStep(null);
  };

  useLayoutEffect(() => {
    if (!isOpen || !startMode) return;
    setIsRegisterMode(startMode === 'register');
    setIsResetMode(false);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !googleCredential || handledCredential.current === googleCredential) return;
    handledCredential.current = googleCredential;
    onGoogleCredentialUsed?.();
    resetAll();
    googleRef.current(googleCredential);
  }, [isOpen, googleCredential]);

  useBackClose(isOpen, onClose);
  if (!isOpen) return null;

  // 簡単デモログイン（実演用・パスワード不要）
  const handleQuickLogin = (rank: UserProfile['rank'] = 'ゴールド') => {
    const demoUser: UserProfile = {
      memberId: 'NZ-88219',
      name: 'nizaki.demo',
      email: 'nizaki.demo@example.com',
      rank,
      joinDate: '2024-04-01',
    };
    onLogin(demoUser);
    resetAll();
    onClose();
    if (onSuccessCallback) {
      onSuccessCallback();
    }
  };

  // ログイン処理（実アカウント: NIZAKI ID/GASバックエンドに照会）
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const email = idOrEmail.trim().toLowerCase();
    if (!email) {
      setError('メールアドレスを入力してください。');
      return;
    }
    if (!password) {
      setError('パスワードを入力してください。');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await loginWithPassword(email, password);
      if (result.status === 'success' && result.user) {
        const user: UserProfile = {
          memberId: result.user.memberId,
          name: result.user.name,
          email: result.user.email,
          rank: result.user.rank as UserProfile['rank'],
          joinDate: result.user.joinDate,
          sessionToken: result.sessionToken,
        };
        trackEvent('login');
        onLogin(user);
        resetAll();
        onClose();
        if (onSuccessCallback) {
          onSuccessCallback();
        }
      } else {
        setError(result.message || 'メールアドレスまたはパスワードが正しくありません。');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ログイン中にエラーが発生しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Google でログイン・会員登録(credential は、Google が発行した ID トークン。中身の確認は、サーバーがする)
  const handleGoogle = async (credential: string, extra?: { password?: string; agreed?: boolean }) => {
    setError(null);
    setNotice(null);
    setIsSubmitting(true);
    try {
      const result = await loginWithGoogle(credential, extra);
      if (result.status === 'success' && result.user && result.sessionToken) {
        const user: UserProfile = {
          memberId: result.user.memberId,
          name: result.user.name,
          email: result.user.email,
          rank: result.user.rank as UserProfile['rank'],
          joinDate: result.user.joinDate,
          noPassword: result.user.noPassword,
          sessionToken: result.sessionToken,
        };
        if (result.isNew) trackEvent('sign_up');
        else trackEvent('login');
        onLogin(user);
        resetAll();
        onClose();
        if (onSuccessCallback) {
          onSuccessCallback();
        }
      } else if ((result.code === 'google_link' || result.code === 'google_consent') && result.email) {
        setPassword('');
        setGoogleStep({ kind: result.code === 'google_link' ? 'link' : 'consent', credential, email: result.email });
      } else {
        // Google の確認が切れたときは、ボタンからやり直す
        if (result.code === 'google_invalid') setGoogleStep(null);
        setError(result.status === 'error' && result.message ? result.message : GOOGLE_UNAVAILABLE);
      }
    } catch {
      setError(GOOGLE_UNAVAILABLE);
    } finally {
      setIsSubmitting(false);
    }
  };

  googleRef.current = handleGoogle;
  // ボタンには引数を1つだけ渡す
  const startGoogle = (credential: string) => handleGoogle(credential);

  const handleGoogleLinkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!googleStep) return;
    if (!password) {
      setError('パスワードを入力してください。');
      return;
    }
    handleGoogle(googleStep.credential, { password });
  };

  // 新規登録フォーム(メール・パスワード)の入力チェック
  const validateRegisterForm = (): string | null => {
    const email = idOrEmail.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return '有効なメールアドレスを入力してください。';
    }
    if (email.length > MAX_EMAIL_LENGTH) return `メールアドレスは${MAX_EMAIL_LENGTH}文字以内で入力してください。`;
    const pwError = validatePassword(password);
    if (pwError) return pwError;
    if (password !== confirmPassword) return '確認用パスワードが一致しません。';
    return null;
  };

  // 新規登録 ステップ1: 入力内容を検証して合言葉トークンを発行
  const handleStartLineCore = async () => {
    setError(null);

    const validationError = validateRegisterForm();
    if (validationError) {
      setError(validationError);
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await startLineVerification();
      if (result.status === 'success' && result.token) {
        if (registerStep === 'form') trackEvent('sign_up_start'); // 合言葉の再発行は、数えない
        setLineToken(result.token);
        setOtpCode('');
        setRegisterStep('line-wait');
        setResendCooldown(30);
      } else {
        setError(result.message || '合言葉の発行に失敗しました。');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'LINE認証の開始に失敗しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStartLineSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleStartLineCore();
  };

  // 新規登録 ステップ2(LINE版): LINEで届いた認証コードを検証して本登録
  const handleLineVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const code = otpCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setError('6桁の認証コードを入力してください。');
      return;
    }

    setIsSubmitting(true);
    try {
      const email = idOrEmail.trim().toLowerCase();
      const result = await verifyLineAndRegister(email, password, lineToken, code);
      if (result.status === 'success' && result.user) {
        const user: UserProfile = {
          memberId: result.user.memberId,
          name: result.user.name,
          email: result.user.email,
          rank: result.user.rank as UserProfile['rank'],
          joinDate: result.user.joinDate,
          sessionToken: result.sessionToken,
        };
        trackEvent('sign_up');
        onLogin(user);
        resetAll();
        onClose();
        if (onSuccessCallback) {
          onSuccessCallback();
        }
      } else {
        setError(result.message || '認証コードが正しくありません。');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '認証中にエラーが発生しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  // パスワードの再設定 ステップ1: メールアドレスを送って、合言葉を受け取る
  const handleStartResetCore = async () => {
    setError(null);
    const email = idOrEmail.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('有効なメールアドレスを入力してください。');
      return;
    }
    if (email.length > MAX_EMAIL_LENGTH) {
      setError(`メールアドレスは${MAX_EMAIL_LENGTH}文字以内で入力してください。`);
      return;
    }
    setIsSubmitting(true);
    try {
      const result = await startPasswordReset(email);
      if (result.status === 'success' && result.token) {
        setLineToken(result.token);
        setOtpCode('');
        setResetStep('line-wait');
        setResendCooldown(30);
      } else {
        setError(result.message || '合言葉の発行に失敗しました。');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'LINE認証の開始に失敗しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStartResetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleStartResetCore();
  };

  // パスワードの再設定 ステップ2: LINEで届いた認証コードと、新しいパスワードを送る
  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const code = otpCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setError('6桁の認証コードを入力してください。');
      return;
    }
    const pwError = validatePassword(password);
    if (pwError) {
      setError(pwError);
      return;
    }
    if (password !== confirmPassword) {
      setError('確認用パスワードが一致しません。');
      return;
    }
    setIsSubmitting(true);
    try {
      const email = idOrEmail.trim().toLowerCase();
      const result = await resetPassword(email, lineToken, code, password);
      if (result.status === 'success') {
        // ログイン画面に戻る(メールアドレスは、そのまま)
        setIsResetMode(false);
        setResetStep('form');
        setPassword('');
        setConfirmPassword('');
        setOtpCode('');
        setLineToken('');
        setNotice('パスワードを再設定しました。新しいパスワードでログインしてください。');
      } else {
        setError(result.message || '認証コードが正しくありません。');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '再設定中にエラーが発生しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const showingLineStep = (isRegisterMode && registerStep === 'line-wait') || (isResetMode && resetStep === 'line-wait');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fadeIn">
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-[#E5E2EE] overflow-hidden flex flex-col max-h-[90vh] pc:max-w-[480px] pc:max-h-[85vh]"
      >
        {/* ヘッダー */}
        <div className="relative bg-gradient-to-r from-[#221C35] via-[#3B1F68] to-[#5B21B6] text-white p-5">
          <button
            onClick={() => {
              resetAll();
              onClose();
            }}
            className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 hover:text-white transition-colors cursor-pointer"
            title="閉じる"
          >
            <X className="w-4 h-4" />
          </button>

          {/* ロゴ(印と「NIZAKI ID」の文字)。見出しは、ロゴと同じ言葉を繰り返さない */}
          <div className="flex items-center gap-3 pr-10">
            <img src={nizakiIdLogoWhite} alt="NIZAKI ID" className="h-14 w-auto shrink-0" />
            <h3 className="text-lg font-black tracking-tight text-white">
              {googleStep
                ? googleStep.kind === 'link' ? 'Googleでログイン' : '新規会員登録（無料）'
                : showingLineStep
                ? 'LINE認証コードの入力'
                : isResetMode
                ? 'パスワードの再設定'
                : isRegisterMode
                ? '新規会員登録（無料）'
                : 'ログイン'}
            </h3>
          </div>

          {/* 理由の提示（なぜログインが必要か） */}
          {reason && !showingLineStep && (
            <div className="mt-3 p-2.5 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-200 text-xs flex items-start gap-2 leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <span>{reason}</span>
            </div>
          )}
        </div>

        {/* ボディ */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {!isRegisterMode && !isResetMode && !googleStep && (
            <>
              {/* お試しログイン(体験用) */}
              <div className="bg-[#F8F7FC] rounded-xl p-3.5 border border-[#EDE9FE] space-y-2">
                <span className="text-xs font-bold text-[#5B21B6] flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  お試しログイン
                </span>
                <button
                  type="button"
                  onClick={() => handleQuickLogin('ゴールド')}
                  className="w-full h-10 rounded-xl bg-[#5B21B6] hover:bg-[#4C1D95] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
                >
                  <span>お試し会員でログイン</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-3 text-xs text-[#857D99]">
                <div className="h-px bg-[#E5E2EE] flex-1" />
                <span>またはメールでログイン</span>
                <div className="h-px bg-[#E5E2EE] flex-1" />
              </div>
            </>
          )}

          {error && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 text-xs font-medium">
              {error}
            </div>
          )}
          {notice && !error && (
            <div className="p-2.5 rounded-lg bg-[#F0FDF4] border border-emerald-200 text-emerald-700 text-xs font-medium">
              {notice}
            </div>
          )}

          {/* 同じメールの会員に、Google を結び付ける(初回だけ) */}
          {googleStep?.kind === 'link' && (
            <form onSubmit={handleGoogleLinkSubmit} action="#" method="post" autoComplete="on" className="space-y-3" key="google-link-form">
              <p className="text-xs leading-relaxed text-[#4A4360]">
                {googleStep.email} は登録ずみです。パスワードを一度入力すると、次からはGoogleでログインできます。
              </p>
              <input type="hidden" name="username" autoComplete="username" value={googleStep.email} readOnly />
              <div className="space-y-1">
                <label htmlFor="google-link-password" className="text-xs font-bold text-[#221C35]">
                  パスワード
                </label>
                <PasswordInput
                  id="google-link-password"
                  name="password"
                  autoComplete="current-password"
                  maxLength={MAX_PASSWORD_LENGTH}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-11 rounded-xl bg-[#221C35] hover:bg-[#3B1F68] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <span>{isSubmitting ? 'ログイン中...' : 'ログインする'}</span>
                {!isSubmitting && <ArrowRight className="w-4 h-4" />}
              </button>
              <div className="flex items-center justify-between text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setGoogleStep(null);
                    setPassword('');
                    setError(null);
                  }}
                  className="text-[#857D99] hover:underline cursor-pointer"
                >
                  ← 戻る
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIdOrEmail(googleStep.email);
                    setGoogleStep(null);
                    setIsRegisterMode(false);
                    setIsResetMode(true);
                    setResetStep('form');
                    setPassword('');
                    setError(null);
                  }}
                  className="text-[#857D99] hover:underline cursor-pointer"
                >
                  パスワードを忘れた方
                </button>
              </div>
            </form>
          )}

          {/* Google で新しく登録する前の同意(会員規約・プライバシーポリシーは、下の帯から開く) */}
          {googleStep?.kind === 'consent' && (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-[#4A4360]">
                {googleStep.email} で新しく登録します。下の会員規約およびプライバシーポリシーを確認してください。
              </p>
              <button
                type="button"
                onClick={() => handleGoogle(googleStep.credential, { agreed: true })}
                disabled={isSubmitting}
                className="w-full h-11 rounded-xl bg-[#221C35] hover:bg-[#3B1F68] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <span>{isSubmitting ? '登録中...' : '同意して登録する'}</span>
                {!isSubmitting && <ArrowRight className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setGoogleStep(null);
                  setError(null);
                }}
                className="text-[11px] text-[#857D99] hover:underline cursor-pointer"
              >
                ← 戻る
              </button>
            </div>
          )}

          {/* ログインフォーム */}
          {!isRegisterMode && !isResetMode && !googleStep && (
            <form onSubmit={handleLoginSubmit} action="#" method="post" autoComplete="on" className="space-y-3" key="login-form">
              <div className="space-y-1">
                <label htmlFor="login-username" className="text-xs font-bold text-[#221C35]">
                  メールアドレス
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#857D99] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-username"
                    name="username"
                    type="email"
                    inputMode="email"
                    maxLength={MAX_EMAIL_LENGTH}
                    autoComplete="username webauthn"
                    value={idOrEmail}
                    onChange={(e) => setIdOrEmail(e.target.value)}
                    placeholder="example@gmail.com"
                    required
                    className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#E5E2EE] focus:border-[#5B21B6] focus:ring-1 focus:ring-[#5B21B6] text-xs text-[#221C35] outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="login-password" className="text-xs font-bold text-[#221C35]">
                  パスワード
                </label>
                <PasswordInput
                  id="login-password"
                  name="password"
                  autoComplete="current-password webauthn"
                  maxLength={MAX_PASSWORD_LENGTH}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-11 rounded-xl bg-[#221C35] hover:bg-[#3B1F68] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer pt-1 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <span>{isSubmitting ? 'ログイン中...' : 'ログインする'}</span>
                {!isSubmitting && <ArrowRight className="w-4 h-4" />}
              </button>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => {
                    setIsResetMode(true);
                    setResetStep('form');
                    setPassword('');
                    setError(null);
                    setNotice(null);
                  }}
                  className="text-[11px] text-[#857D99] hover:underline cursor-pointer"
                >
                  パスワードを忘れた方
                </button>
              </div>
            </form>
          )}
          {!isRegisterMode && !isResetMode && !googleStep && (
            <GoogleSignInButton divider text="signin_with" onCredential={startGoogle} />
          )}

          {/* パスワードの再設定 ステップ1: メールアドレス */}
          {isResetMode && resetStep === 'form' && (
            <form onSubmit={handleStartResetSubmit} className="space-y-3" key="reset-form">
              <div className="space-y-1">
                <label htmlFor="reset-email" className="text-xs font-bold text-[#221C35]">
                  メールアドレス
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#857D99] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="reset-email"
                    name="username"
                    type="email"
                    inputMode="email"
                    maxLength={MAX_EMAIL_LENGTH}
                    autoComplete="username"
                    value={idOrEmail}
                    onChange={(e) => setIdOrEmail(e.target.value)}
                    placeholder="example@gmail.com"
                    required
                    className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#E5E2EE] focus:border-[#5B21B6] focus:ring-1 focus:ring-[#5B21B6] text-xs text-[#221C35] outline-none"
                  />
                </div>
                <p className="text-[10px] text-[#857D99] pt-0.5">認証コードは、登録のときに使ったLINEに届きます。</p>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-11 rounded-xl bg-[#06C755] hover:bg-[#05b34c] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <span>{isSubmitting ? '準備中...' : 'LINEで認証コードを受け取る'}</span>
                {!isSubmitting && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          )}

          {/* 新規登録 ステップ1: メールアドレス・パスワード入力 */}
          {isRegisterMode && registerStep === 'form' && !googleStep && (
            <form
              onSubmit={handleStartLineSubmit}
              action="#"
              method="post"
              autoComplete="on"
              className="space-y-3"
              key="register-form"
            >
              <div className="space-y-1">
                <label htmlFor="register-email" className="text-xs font-bold text-[#221C35]">
                  メールアドレス
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#857D99] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="register-email"
                    name="username"
                    type="email"
                    inputMode="email"
                    maxLength={MAX_EMAIL_LENGTH}
                    autoComplete="username"
                    value={idOrEmail}
                    onChange={(e) => setIdOrEmail(e.target.value)}
                    placeholder="example@gmail.com"
                    required
                    className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#E5E2EE] focus:border-[#5B21B6] focus:ring-1 focus:ring-[#5B21B6] text-xs text-[#221C35] outline-none"
                  />
                </div>
                <p className="text-[10px] text-[#857D99] pt-0.5">ログイン時に使うアカウントIDになります（認証コードはLINEに届きます）。</p>
              </div>

              <div className="space-y-1">
                <label htmlFor="register-password" className="text-xs font-bold text-[#221C35]">
                  パスワード
                </label>
                <PasswordInput
                  id="register-password"
                  name="new-password"
                  autoComplete="new-password"
                  maxLength={MAX_PASSWORD_LENGTH}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="register-password-confirm" className="text-xs font-bold text-[#221C35]">
                  パスワード（確認用）
                </label>
                <PasswordInput
                  id="register-password-confirm"
                  name="new-password-confirm"
                  autoComplete="new-password"
                  maxLength={MAX_PASSWORD_LENGTH}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
                <p className="text-[10px] text-[#857D99] pt-0.5">
                  {MIN_PASSWORD_LENGTH}文字以上、英大文字・小文字・数字・記号をすべて含めてください。
                </p>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-11 rounded-xl bg-[#06C755] hover:bg-[#05b34c] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <span>{isSubmitting ? '準備中...' : 'LINEで認証コードを受け取る'}</span>
                {!isSubmitting && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          )}

          {/* 新規登録 ステップ2(LINE版): 合言葉送信案内と認証コード入力 */}
          {isRegisterMode && registerStep === 'line-wait' && (
            <form onSubmit={handleLineVerifySubmit} className="space-y-3" key="line-form">
              <div className="p-3 rounded-xl bg-[#F0FDF4] border border-emerald-200 text-emerald-700 text-xs space-y-2 leading-relaxed">
                <p className="font-bold">① 神埼鉄道グループ公式LINEを友だち追加</p>
                <a
                  href={LINE_OA_ADD_FRIEND_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center px-3 rounded-lg bg-[#06C755] text-white font-bold text-[11px] no-underline"
                >
                  友だち追加はこちら
                </a>
                <p className="font-bold pt-1">② 次の合言葉をそのままLINEで送信</p>
                <div className="text-center py-2 bg-white rounded-lg border border-emerald-300 text-lg font-black tracking-[0.3em] text-[#221C35]">
                  {lineToken}
                </div>
                <p className="font-bold pt-1">③ LINEに返信で届く6桁コードを下に入力</p>
              </div>

              <div className="space-y-1">
                <label htmlFor="line-otp" className="text-xs font-bold text-[#221C35]">
                  認証コード（6桁）
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#857D99] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="line-otp"
                    name="otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="123456"
                    required
                    className="w-full h-11 pl-9 pr-3 rounded-xl border border-[#E5E2EE] focus:border-[#5B21B6] focus:ring-1 focus:ring-[#5B21B6] text-sm tracking-[0.3em] font-bold text-[#221C35] outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-11 rounded-xl bg-[#221C35] hover:bg-[#3B1F68] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <span>{isSubmitting ? '認証中...' : '認証して登録完了'}</span>
                {!isSubmitting && <ArrowRight className="w-4 h-4" />}
              </button>

              <div className="flex items-center justify-between text-[11px] pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setRegisterStep('form');
                    setOtpCode('');
                    setError(null);
                  }}
                  className="text-[#857D99] hover:underline cursor-pointer"
                >
                  ← 入力内容を修正する
                </button>
                <button
                  type="button"
                  onClick={handleStartLineCore}
                  disabled={resendCooldown > 0 || isSubmitting}
                  className="text-[#5B21B6] hover:underline font-bold cursor-pointer disabled:opacity-50 disabled:no-underline disabled:cursor-not-allowed"
                >
                  {resendCooldown > 0 ? `合言葉を再発行 (${resendCooldown}秒後)` : '合言葉を再発行する'}
                </button>
              </div>
            </form>
          )}

          {/* パスワードの再設定 ステップ2: 合言葉送信案内・認証コード・新しいパスワード */}
          {isResetMode && resetStep === 'line-wait' && (
            <form onSubmit={handleResetSubmit} className="space-y-3" key="reset-line-form">
              <div className="p-3 rounded-xl bg-[#F0FDF4] border border-emerald-200 text-emerald-700 text-xs space-y-2 leading-relaxed">
                <p className="font-bold">① 次の合言葉を、神埼鉄道グループ公式LINEにそのまま送信</p>
                <a
                  href={LINE_OA_ADD_FRIEND_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center px-3 rounded-lg bg-[#06C755] text-white font-bold text-[11px] no-underline"
                >
                  公式LINEを開く
                </a>
                <div className="text-center py-2 bg-white rounded-lg border border-emerald-300 text-lg font-black tracking-[0.3em] text-[#221C35]">
                  {lineToken}
                </div>
                <p className="font-bold pt-1">② LINEに返信で届く6桁コードと、新しいパスワードを下に入力</p>
              </div>

              <div className="space-y-1">
                <label htmlFor="reset-otp" className="text-xs font-bold text-[#221C35]">
                  認証コード（6桁）
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#857D99] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="reset-otp"
                    name="otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="123456"
                    required
                    className="w-full h-11 pl-9 pr-3 rounded-xl border border-[#E5E2EE] focus:border-[#5B21B6] focus:ring-1 focus:ring-[#5B21B6] text-sm tracking-[0.3em] font-bold text-[#221C35] outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="reset-password" className="text-xs font-bold text-[#221C35]">
                  新しいパスワード
                </label>
                <PasswordInput
                  id="reset-password"
                  name="new-password"
                  autoComplete="new-password"
                  maxLength={MAX_PASSWORD_LENGTH}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="reset-password-confirm" className="text-xs font-bold text-[#221C35]">
                  新しいパスワード（確認用）
                </label>
                <PasswordInput
                  id="reset-password-confirm"
                  name="new-password-confirm"
                  autoComplete="new-password"
                  maxLength={MAX_PASSWORD_LENGTH}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
                <p className="text-[10px] text-[#857D99] pt-0.5">
                  {MIN_PASSWORD_LENGTH}文字以上、英大文字・小文字・数字・記号をすべて含めてください。
                </p>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-11 rounded-xl bg-[#221C35] hover:bg-[#3B1F68] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <span>{isSubmitting ? '再設定中...' : 'パスワードを再設定する'}</span>
                {!isSubmitting && <ArrowRight className="w-4 h-4" />}
              </button>

              <div className="flex items-center justify-between text-[11px] pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setResetStep('form');
                    setOtpCode('');
                    setError(null);
                  }}
                  className="text-[#857D99] hover:underline cursor-pointer"
                >
                  ← メールアドレスを直す
                </button>
                <button
                  type="button"
                  onClick={handleStartResetCore}
                  disabled={resendCooldown > 0 || isSubmitting}
                  className="text-[#5B21B6] hover:underline font-bold cursor-pointer disabled:opacity-50 disabled:no-underline disabled:cursor-not-allowed"
                >
                  {resendCooldown > 0 ? `合言葉を再発行 (${resendCooldown}秒後)` : '合言葉を再発行する'}
                </button>
              </div>
            </form>
          )}

          {isRegisterMode && registerStep === 'form' && !googleStep && (
            <GoogleSignInButton divider text="signup_with" onCredential={startGoogle} />
          )}

          {/* モード切替 */}
          {!showingLineStep && !googleStep && (
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => {
                  if (isResetMode) {
                    setIsResetMode(false);
                    setResetStep('form');
                  } else {
                    setIsRegisterMode(!isRegisterMode);
                    setRegisterStep('form');
                  }
                  setError(null);
                  setNotice(null);
                }}
                className="text-xs text-[#5B21B6] hover:underline font-bold cursor-pointer"
              >
                {isResetMode || isRegisterMode ? 'すでにアカウントをお持ちの方（ログイン）' : 'まだNIZAKI IDをお持ちでない方（新規無料登録）'}
              </button>
            </div>
          )}
        </div>

        {/* フッター規約 */}
        <div className="p-3 bg-[#F8F7FC] border-t border-[#E5E2EE] text-center text-[10px] text-[#857D99]">
          神埼鉄道 NIZAKI ID{' '}
          <button
            type="button"
            onClick={() => setIsPolicyOpen(true)}
            className="text-[#5B21B6] font-bold underline cursor-pointer"
          >
            会員規約およびプライバシーポリシー
          </button>
          に同意して利用します。
        </div>
      </div>
      <PrivacyPolicyModal isOpen={isPolicyOpen} onClose={() => setIsPolicyOpen(false)} />
    </div>
  );
};
