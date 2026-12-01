import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { ArrowRight, Save, Volume2 } from 'lucide-react';
import { NavTab, RunnerProfile } from '../types';
import { formatPace, secToMinSec } from '../utils/format';
import { formatFirebaseErrorMessage, saveUserProfile } from '../firebase';
import { isSpeechSynthesisSupported, speakCoachingCue } from '../utils/voiceCoach';
import { ManualRunForm } from '../components/ManualRunForm';

interface ProfileViewProps {
  user: User | null;
  isFirebaseReady: boolean;
  profile: RunnerProfile;
  onLocalProfileChange: (next: RunnerProfile) => void;
  onNavigate: (tab: NavTab) => void;
  onSignIn: () => Promise<void>;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  user,
  isFirebaseReady,
  profile,
  onLocalProfileChange,
  onNavigate,
  onSignIn,
}) => {
  const initialPace = secToMinSec(profile.targetPaceSecPerKm);

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [targetDistanceKm, setTargetDistanceKm] = useState(String(profile.targetDistanceKm));
  const [paceMin, setPaceMin] = useState(String(initialPace.mins));
  const [paceSec, setPaceSec] = useState(String(initialPace.secs));
  const [toleranceSec, setToleranceSec] = useState(String(profile.paceToleranceSec));
  const [cooldownSec, setCooldownSec] = useState(String(profile.voiceCooldownSec));
  const [voiceEnabled, setVoiceEnabled] = useState(profile.voiceCoachingEnabled);

  const [profileStatus, setProfileStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [lastSavedManualId, setLastSavedManualId] = useState<string | null>(null);

  useEffect(() => {
    const p = secToMinSec(profile.targetPaceSecPerKm);
    setDisplayName(profile.displayName);
    setTargetDistanceKm(String(profile.targetDistanceKm));
    setPaceMin(String(p.mins));
    setPaceSec(String(p.secs));
    setToleranceSec(String(profile.paceToleranceSec));
    setCooldownSec(String(profile.voiceCooldownSec));
    setVoiceEnabled(profile.voiceCoachingEnabled);
  }, [profile]);

  const parsedTargetPaceSec = Math.max(
    150,
    Math.min(900, (Number(paceMin) || 0) * 60 + Math.min(59, Math.max(0, Number(paceSec) || 0))),
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const dist = Math.max(0.5, Math.min(200, Number(targetDistanceKm) || 5));
    const tol = Math.max(5, Math.min(120, Number(toleranceSec) || 15));
    const cool = Math.max(10, Math.min(300, Number(cooldownSec) || 30));
    const cleanName = displayName.trim().slice(0, 80) || '러너';

    const updated: RunnerProfile = {
      ...profile,
      displayName: cleanName,
      targetDistanceKm: Number(dist.toFixed(2)),
      targetPaceSecPerKm: parsedTargetPaceSec,
      paceToleranceSec: Math.round(tol),
      voiceCooldownSec: Math.round(cool),
      voiceCoachingEnabled: voiceEnabled,
    };

    onLocalProfileChange(updated);

    if (!isFirebaseReady || !user) {
      setProfileStatus('saved');
      setProfileMessage('현재 브라우저 세션에 반영되었습니다. Cloud Firestore에 영구 저장하려면 로그인해 주세요.');
      return;
    }

    setProfileStatus('saving');
    setProfileMessage(null);
    try {
      await saveUserProfile(user, {
        displayName: updated.displayName,
        targetDistanceKm: updated.targetDistanceKm,
        targetPaceSecPerKm: updated.targetPaceSecPerKm,
        paceToleranceSec: updated.paceToleranceSec,
        voiceCooldownSec: updated.voiceCooldownSec,
        voiceCoachingEnabled: updated.voiceCoachingEnabled,
      });
      setProfileStatus('saved');
      setProfileMessage('목표 거리, 목표 페이스 및 음성 코칭 설정이 Cloud Firestore에 저장되었습니다.');
    } catch (err) {
      setProfileStatus('error');
      setProfileMessage(formatFirebaseErrorMessage(err, '프로필을 저장하지 못했습니다.'));
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* 목표 거리, 목표 페이스 및 음성 설정 */}
      <form
        onSubmit={handleSaveProfile}
        className="lg:col-span-6 bg-[#111317] border border-[#242830] rounded-2xl p-6 space-y-5"
      >
        <div>
          <h1 className="font-display text-3xl font-bold text-[#F4F6F8]">내 프로필 및 목표 설정</h1>
          <p className="text-xs text-[#9AA1AC] mt-1">
            목표 거리, 목표 페이스, 규칙 기반 SpeechSynthesis 음성 코칭의 허용 오차와 쿨다운을 설정합니다.
          </p>
        </div>

        <div className="space-y-4">
          <div>
            <label htmlFor="profile-name" className="block text-xs font-medium text-[#A1A8B3] mb-1.5">
              러너 이름
            </label>
            <input
              id="profile-name"
              type="text"
              maxLength={80}
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-xl bg-[#090A0C] border border-[#242830] px-4 py-2.5 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="target-dist" className="block text-xs font-medium text-[#A1A8B3] mb-1.5">
                목표 거리 (km)
              </label>
              <input
                id="target-dist"
                type="number"
                step="0.1"
                min="0.5"
                max="200"
                required
                value={targetDistanceKm}
                onChange={(e) => setTargetDistanceKm(e.target.value)}
                className="w-full font-mono-metric rounded-xl bg-[#090A0C] border border-[#242830] px-4 py-2.5 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C]"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-[#A1A8B3] mb-1.5">
                목표 페이스 ({formatPace(parsedTargetPaceSec)} /km)
              </span>
              <div className="grid grid-cols-2 gap-2">
                <input
                  aria-label="목표 페이스 분"
                  type="number"
                  min="2"
                  max="15"
                  value={paceMin}
                  onChange={(e) => setPaceMin(e.target.value)}
                  className="w-full font-mono-metric rounded-xl bg-[#090A0C] border border-[#242830] px-3 py-2.5 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C]"
                  placeholder="분"
                />
                <input
                  aria-label="목표 페이스 초"
                  type="number"
                  min="0"
                  max="59"
                  value={paceSec}
                  onChange={(e) => setPaceSec(e.target.value)}
                  className="w-full font-mono-metric rounded-xl bg-[#090A0C] border border-[#242830] px-3 py-2.5 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C]"
                  placeholder="초"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="pace-tol" className="block text-xs font-medium text-[#A1A8B3] mb-1.5">
                페이스 허용 오차 (± 초/km)
              </label>
              <input
                id="pace-tol"
                type="number"
                min="5"
                max="120"
                required
                value={toleranceSec}
                onChange={(e) => setToleranceSec(e.target.value)}
                className="w-full font-mono-metric rounded-xl bg-[#090A0C] border border-[#242830] px-4 py-2.5 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C]"
              />
            </div>

            <div>
              <label htmlFor="voice-cooldown" className="block text-xs font-medium text-[#A1A8B3] mb-1.5">
                음성 안내 쿨다운 (초)
              </label>
              <input
                id="voice-cooldown"
                type="number"
                min="10"
                max="300"
                required
                value={cooldownSec}
                onChange={(e) => setCooldownSec(e.target.value)}
                className="w-full font-mono-metric rounded-xl bg-[#090A0C] border border-[#242830] px-4 py-2.5 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C]"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 pt-2 border-t border-[#1D2129]">
            <div>
              <p className="text-sm font-medium text-[#F4F6F8]">규칙 기반 음성 코칭</p>
              <p className="text-xs text-[#8C93A0]">러닝 중 브라우저 SpeechSynthesis로 페이스 피드백 안내</p>
            </div>
            <button
              type="button"
              onClick={() => setVoiceEnabled((v) => !v)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors min-h-[40px] whitespace-nowrap shrink-0 ${
                voiceEnabled
                  ? 'bg-[#B8FF2C] text-[#090A0C]'
                  : 'bg-[#181B21] border border-[#2A2F3A] text-[#9AA1AC]'
              }`}
            >
              {voiceEnabled ? '사용함' : '꺼짐'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={profileStatus === 'saving'}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-sm font-bold hover:bg-[#c8ff57] disabled:opacity-50 transition-colors min-h-[44px]"
          >
            <Save className="w-4 h-4" />
            <span>{profileStatus === 'saving' ? '저장 중...' : '프로필 설정 저장'}</span>
          </button>

          <button
            type="button"
            disabled={!isSpeechSynthesisSupported()}
            onClick={() => {
              const formatted = formatPace(parsedTargetPaceSec);
              const [m, s] = formatted.split(':');
              speakCoachingCue(
                `PACE LAB 음성 설정 테스트입니다. 목표 페이스는 킬로미터당 ${Number(m)}분 ${Number(s)}초입니다.`,
              );
            }}
            className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-semibold text-[#D3D8E0] hover:border-[#B8FF2C] disabled:opacity-40 transition-colors min-h-[44px]"
          >
            <Volume2 className="w-4 h-4" />
            <span>음성 테스트</span>
          </button>
        </div>

        {profileMessage && (
          <p className={`text-xs ${profileStatus === 'error' ? 'text-rose-400' : 'text-[#B8FF2C]'}`}>
            {profileMessage}
          </p>
        )}
      </form>

      {/* 이전 러닝 기록 직접 입력 (USER-ENTERED DATA) */}
      <div className="lg:col-span-6 space-y-4">
        <ManualRunForm
          mode="create"
          user={user}
          isFirebaseReady={isFirebaseReady}
          onSignIn={onSignIn}
          onSaved={(savedId) => setLastSavedManualId(savedId)}
        />

        {lastSavedManualId && (
          <div className="bg-[#111317] border border-[#B8FF2C]/40 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[#D3D8E0]">
              저장된 기록은 <strong className="text-[#B8FF2C]">러닝 기록</strong> 탭에서 바로 조회, 상세 보기, 수정 및 삭제할 수 있습니다.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#181B21] border border-[#B8FF2C]/60 text-xs font-bold text-[#B8FF2C] hover:bg-[#B8FF2C] hover:text-[#090A0C] transition-colors min-h-[38px] whitespace-nowrap shrink-0"
            >
              <span>러닝 기록 보기</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
