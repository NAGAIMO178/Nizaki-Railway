// Google の公式のログインボタン。スクリプトを読み込めたときだけ出る(LINE のアプリ内ブラウザでは出さない)
import React, { useEffect, useRef, useState } from 'react';
import { GoogleId, isLineBrowser, listenGoogleCredential, loadGoogleIdentity } from '../utils/googleIdentity';

interface Props {
  text: 'signin_with' | 'signup_with' | 'continue_with';
  onCredential: (credential: string) => void;
  divider?: boolean; // 上に「または」の区切りを出す
  reserve?: boolean; // 読み込むあいだ、ボタンの高さを空けておく(下のボタンが動かないように)
}

export const GoogleSignInButton: React.FC<Props> = ({ text, onCredential, divider, reserve }) => {
  const [google, setGoogle] = useState<GoogleId | null>(null);
  const [unavailable, setUnavailable] = useState(() => typeof navigator !== 'undefined' && isLineBrowser(navigator.userAgent));
  const box = useRef<HTMLDivElement>(null);
  const onCredentialRef = useRef(onCredential);
  onCredentialRef.current = onCredential;

  useEffect(() => {
    if (isLineBrowser(navigator.userAgent)) return;
    let alive = true;
    loadGoogleIdentity().then(
      (id) => alive && setGoogle(id),
      () => alive && setUnavailable(true),
    );
    const stop = listenGoogleCredential((credential) => onCredentialRef.current(credential));
    return () => {
      alive = false;
      stop();
    };
  }, []);

  useEffect(() => {
    if (!google || !box.current) return;
    const parent = box.current;
    let drawn = 0;
    // Google のボタンは幅が固定なので、画面の幅が変わったら(向きを変えたときなど)描き直す
    const draw = () => {
      const width = Math.min(400, parent.clientWidth); // Google のボタンは、400px まで
      if (width === drawn) return;
      drawn = width;
      parent.textContent = '';
      google.renderButton(parent, { type: 'standard', theme: 'outline', size: 'large', shape: 'rectangular', text, locale: 'ja', width });
    };
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [google, text]);

  if (!google) return reserve && !unavailable ? <div className="min-h-[40px]" /> : null;
  return (
    <div className="space-y-3">
      {divider && (
        <div className="flex items-center gap-3 text-xs text-[#857D99]">
          <div className="h-px bg-[#E5E2EE] flex-1" />
          <span>または</span>
          <div className="h-px bg-[#E5E2EE] flex-1" />
        </div>
      )}
      <div ref={box} className="w-full flex justify-center min-h-[40px] overflow-hidden" />
    </div>
  );
};
