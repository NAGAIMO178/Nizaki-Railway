// Google の公式のログインボタン。スクリプトを読み込めたときだけ出る(LINE のアプリ内ブラウザでは出さない)
import React, { useEffect, useRef, useState } from 'react';
import { GoogleId, isLineBrowser, listenGoogleCredential, loadGoogleIdentity } from '../utils/googleIdentity';

interface Props {
  text: 'signin_with' | 'signup_with' | 'continue_with';
  onCredential: (credential: string) => void;
  divider?: boolean; // 上に「または」の区切りを出す
}

export const GoogleSignInButton: React.FC<Props> = ({ text, onCredential, divider }) => {
  const [google, setGoogle] = useState<GoogleId | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const onCredentialRef = useRef(onCredential);
  onCredentialRef.current = onCredential;

  useEffect(() => {
    if (isLineBrowser(navigator.userAgent)) return;
    let alive = true;
    loadGoogleIdentity().then(
      (id) => alive && setGoogle(id),
      () => undefined,
    );
    const stop = listenGoogleCredential((credential) => onCredentialRef.current(credential));
    return () => {
      alive = false;
      stop();
    };
  }, []);

  useEffect(() => {
    if (!google || !box.current) return;
    box.current.textContent = '';
    google.renderButton(box.current, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      shape: 'rectangular',
      text,
      locale: 'ja',
      width: Math.min(400, box.current.clientWidth), // Google のボタンは、400px まで
    });
  }, [google, text]);

  if (!google) return null;
  return (
    <div className="space-y-3">
      {divider && (
        <div className="flex items-center gap-3 text-xs text-[#857D99]">
          <div className="h-px bg-[#E5E2EE] flex-1" />
          <span>または</span>
          <div className="h-px bg-[#E5E2EE] flex-1" />
        </div>
      )}
      <div ref={box} className="w-full flex justify-center min-h-[40px]" />
    </div>
  );
};
