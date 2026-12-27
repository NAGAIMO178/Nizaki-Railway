import React, { useEffect, useRef, useState } from 'react';
import { checkForUpdate, delayUntilRecheck, isDismissed } from '../utils/updateNotice';
import { reloadApp } from '../utils/startTab';
import { useFirstLaunchShowing } from '../utils/firstLaunch';

const CHECK_INTERVAL_MS = 5 * 60 * 1000;

export const UpdatePrompt: React.FC = () => {
  const [info, setInfo] = useState<{ notes: string[]; version: string } | null>(null);
  // 「あとで」で閉じた版(その版では、もう出さない。新しい版が来たら、また出る)
  const dismissedRef = useRef<string | null>(null);
  const firstLaunch = useFirstLaunchShowing(); // 初めて開いたときの画面には、重ねない

  useEffect(() => {
    let recheckTimer: number | undefined;

    const check = async () => {
      const result = await checkForUpdate((input, init) => fetch(input, init), __APP_VERSION__, Date.now());
      if (result.kind === 'show') {
        if (!isDismissed(dismissedRef.current, result.version)) setInfo({ notes: result.notes, version: result.version });
      } else if (result.kind === 'held') {
        // 保留中(公開の時刻まで、お知らせを出さない): 時刻の直後に、もう一度確かめる(5分ごとの確認でも、拾える)
        window.clearTimeout(recheckTimer);
        const delay = delayUntilRecheck(result.showAtMs, Date.now());
        if (delay !== null) recheckTimer = window.setTimeout(check, delay);
      }
    };

    check();
    const timer = setInterval(check, CHECK_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.clearTimeout(recheckTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  if (info === null || firstLaunch) return null;
  const notes = info.notes;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[#131a27] p-6 text-white shadow-2xl pc:max-w-[384px] pc:max-h-[85vh] pc:overflow-y-auto">
        <h2 className="text-center text-lg font-bold">新しいバージョンが利用できます</h2>
        <p className="mt-4 text-sm leading-relaxed">
          最新の機能を反映するには更新が必要です。「今すぐ更新」ボタンを押してください。
        </p>
        {notes.length > 0 && (
          <div className="mt-4">
            <div className="text-xs text-white/50">更新内容</div>
            <ul className="mt-1 space-y-0.5 text-sm">
              {notes.map((note) => (
                <li key={note}>・{note}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              dismissedRef.current = info.version;
              setInfo(null);
            }}
            className="cursor-pointer rounded-md bg-white/10 px-4 py-2 text-sm font-bold text-white hover:bg-white/20"
          >
            あとで
          </button>
          <button
            type="button"
            onClick={reloadApp}
            className="cursor-pointer rounded-md bg-[#5B21B6] px-4 py-2 text-sm font-bold text-white hover:bg-[#4C1D95]"
          >
            今すぐ更新
          </button>
        </div>
      </div>
    </div>
  );
};
