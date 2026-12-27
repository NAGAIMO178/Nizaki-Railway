import React, { useEffect } from 'react';

interface FirstLaunchScreenProps {
  onRegister: () => void;
  onStart: () => void; // 会員登録せずに始める
  onLogin: () => void;
}

// 背景の、薄い角丸の四角(飾り)
const SHAPES = [
  '-right-24 -top-20 h-72 w-72 rotate-[28deg]',
  '-left-64 top-[22%] h-72 w-72 rotate-[30deg]',
  '-left-20 -bottom-28 h-80 w-80 rotate-[30deg]',
];

// アプリを、その端末で初めて開いたときの画面。出すかどうかは utils/firstLaunch.ts
export const FirstLaunchScreen: React.FC<FirstLaunchScreenProps> = ({ onStart, onRegister, onLogin }) => {
  // うしろの画面は、スクロールさせない
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[80] flex justify-center overflow-y-auto overscroll-contain bg-white" role="dialog" aria-modal="true" aria-label="神埼線アプリ">
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        {SHAPES.map((s) => (
          <span key={s} className={`absolute rounded-[48px] border border-[#E6E2EE] bg-[#F7F6FB]/70 ${s}`} />
        ))}
      </div>
      <div
        className="relative flex min-h-full w-full max-w-[420px] flex-col px-7"
        style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'calc(env(safe-area-inset-bottom) + 1.5rem)' }}
      >
        <div className="flex flex-1 items-center justify-center py-8">
          <img src={`${import.meta.env.BASE_URL}official/img/shamon.png`} alt="NIZAKI 神埼鉄道グループ" width={600} height={301} className="h-auto w-[68%] max-w-[260px] mix-blend-multiply" />
        </div>
        <div className="shrink-0 space-y-3">
          <button type="button" onClick={onRegister} className="w-full cursor-pointer rounded-xl border-2 border-[#5B21B6] bg-[#5B21B6] py-3.5 text-sm font-bold text-white hover:bg-[#4C1D95]">
            会員登録する
          </button>
          <button type="button" onClick={onStart} className="w-full cursor-pointer rounded-xl border-2 border-[#5B21B6] bg-white py-3.5 text-sm font-bold text-[#5B21B6] hover:bg-[#F4F1FA]">
            会員登録せずに始める
          </button>
          <div className="text-center">
            <button type="button" onClick={onLogin} className="min-h-[44px] cursor-pointer px-8 text-sm font-bold text-[#6B6380] underline underline-offset-4 hover:text-[#5B21B6]">
              ログイン
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
