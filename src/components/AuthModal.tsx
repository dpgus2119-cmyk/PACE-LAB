import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { AlertCircle, LogIn, UserPlus, X } from 'lucide-react';
import {
  firebaseProjectId,
  formatAuthErrorMessage,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../firebase';

export type AuthModalTab = 'login' | 'signup';

interface AuthModalProps {
  open: boolean;
  initialTab?: AuthModalTab;
  onClose: () => void;
  onAuthSuccess: (result: {
    user: User;
    mode: 'signup' | 'login' | 'google';
  }) => void;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialTab = 'login',
  onClose,
  onAuthSuccess,
}) => {
  const [tab, setTab] = useState<AuthModalTab>(initialTab);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setError(null);
    }
  }, [open, initialTab]);

  if (!open) return null;

  const switchTab = (next: AuthModalTab) => {
    setTab(next);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      setError('유효한 이메일 주소를 입력해 주세요.');
      return;
    }

    if (tab === 'signup') {
      const trimmedName = name.trim();
      if (trimmedName.length < 1 || trimmedName.length > 80) {
        setError('이름(닉네임)을 1자 이상 80자 이하로 입력해 주세요.');
        return;
      }
      if (password.length < 6) {
        setError('비밀번호는 최소 6자 이상이어야 합니다.');
        return;
      }
      if (password !== passwordConfirm) {
        setError('비밀번호와 비밀번호 확인이 일치하지 않습니다.');
        return;
      }

      setSubmitting(true);
      try {
        const signedUpUser = await signUpWithEmail({
          displayName: trimmedName,
          email: trimmedEmail,
          password,
        });
        setPassword('');
        setPasswordConfirm('');
        onAuthSuccess({
          user: signedUpUser,
          mode: 'signup',
        });
        onClose();
      } catch (err) {
        setError(formatAuthErrorMessage(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password) {
      setError('비밀번호를 입력해 주세요.');
      return;
    }

    setSubmitting(true);
    try {
      const signedInUser = await signInWithEmail({
        email: trimmedEmail,
        password,
      });
      setPassword('');
      onAuthSuccess({
        user: signedInUser,
        mode: 'login',
      });
      onClose();
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const googleUser = await signInWithGoogle();
      onAuthSuccess({
        user: googleUser,
        mode: 'google',
      });
      onClose();
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-md bg-[#111317] border border-[#242830] rounded-2xl p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-mono-metric text-[#B8FF2C]">
              FIREBASE AUTH · {firebaseProjectId}
            </p>
            <h2 id="auth-modal-title" className="font-display text-2xl font-bold text-[#F4F6F8] mt-0.5">
              {tab === 'signup' ? 'PACE LAB 회원가입' : 'PACE LAB 로그인'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="창 닫기"
            className="p-2 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-[#9AA1AC] hover:text-[#F4F6F8] min-h-[38px] min-w-[38px] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 bg-[#090A0C] border border-[#242830] rounded-xl">
          <button
            type="button"
            onClick={() => switchTab('login')}
            className={`py-2 rounded-lg text-xs font-bold transition-colors min-h-[38px] ${
              tab === 'login' ? 'bg-[#B8FF2C] text-[#090A0C]' : 'text-[#9AA1AC] hover:text-[#F4F6F8]'
            }`}
          >
            로그인
          </button>
          <button
            type="button"
            onClick={() => switchTab('signup')}
            className={`py-2 rounded-lg text-xs font-bold transition-colors min-h-[38px] ${
              tab === 'signup' ? 'bg-[#B8FF2C] text-[#090A0C]' : 'text-[#9AA1AC] hover:text-[#F4F6F8]'
            }`}
          >
            회원가입
          </button>
        </div>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          {tab === 'signup' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-medium text-[#A1A8B3] mb-1.5">
                러너 이름 (닉네임)
              </label>
              <input
                id="auth-name"
                type="text"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="예: 홍길동"
                className="w-full rounded-xl bg-[#090A0C] border border-[#242830] px-4 py-2.5 text-sm text-[#F4F6F8] placeholder:text-[#636B78] focus:outline-none focus:border-[#B8FF2C]"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#A1A8B3] mb-1.5">
              이메일 주소
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="runner@example.com"
              className="w-full rounded-xl bg-[#090A0C] border border-[#242830] px-4 py-2.5 text-sm text-[#F4F6F8] placeholder:text-[#636B78] focus:outline-none focus:border-[#B8FF2C]"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-[#A1A8B3] mb-1.5">
              비밀번호 {tab === 'signup' && <span className="text-[#6E7684]">(6자 이상)</span>}
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl bg-[#090A0C] border border-[#242830] px-4 py-2.5 text-sm text-[#F4F6F8] placeholder:text-[#636B78] focus:outline-none focus:border-[#B8FF2C]"
            />
          </div>

          {tab === 'signup' && (
            <div>
              <label htmlFor="auth-password-confirm" className="block text-xs font-medium text-[#A1A8B3] mb-1.5">
                비밀번호 확인
              </label>
              <input
                id="auth-password-confirm"
                type="password"
                autoComplete="new-password"
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                placeholder="비밀번호를 한 번 더 입력하세요"
                className="w-full rounded-xl bg-[#090A0C] border border-[#242830] px-4 py-2.5 text-sm text-[#F4F6F8] placeholder:text-[#636B78] focus:outline-none focus:border-[#B8FF2C]"
              />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl bg-rose-950/40 border border-rose-500/40 p-3 text-xs text-rose-200 leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-sm font-bold hover:bg-[#c8ff57] disabled:opacity-50 transition-colors min-h-[46px]"
          >
            {tab === 'signup' ? <UserPlus className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
            <span>
              {submitting
                ? '처리 중...'
                : tab === 'signup'
                  ? '회원가입 및 Firebase Auth 등록'
                  : '이메일로 로그인'}
            </span>
          </button>
        </form>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-[#242830]" />
          <span className="px-3 text-[11px] text-[#6E7684]">또는</span>
          <div className="flex-grow border-t border-[#242830]" />
        </div>

        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleGoogleSignIn()}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-semibold text-[#E2E6EC] hover:border-[#B8FF2C] disabled:opacity-50 transition-colors min-h-[44px]"
        >
          <span>Google 계정으로 계속하기</span>
        </button>

        <p className="text-[11px] text-[#8C93A0] leading-relaxed">
          {tab === 'signup'
            ? '가입 시 Firebase Authentication에 계정이 즉시 등록되며 바로 로그인됩니다.'
            : '등록된 이메일/비밀번호 또는 Google 계정으로 로그인할 수 있습니다.'}
        </p>
      </div>
    </div>
  );
};
