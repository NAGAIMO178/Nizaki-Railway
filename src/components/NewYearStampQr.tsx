import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useBackClose } from '../utils/backClose';
import { isDesktopMouseDevice, readDeviceHints } from '../utils/imageSave';

// 初日の出号を予約した人に出す、記念のLINEショップカード。呼ぶ側が、初日の出号の予約があるときだけ出す
// PCはQRコード(スマホで読み取る)、スマホ・タブレットはそのまま開くボタン。画面の幅では見分けない。迷う端末は、スマホ・タブレット扱い
const TITLE = '記念スタンプ(LINE)';
const CARD_URL = 'https://u.lin.ee/624yltE'; // QRコードの中身と同じ
const USE_NOTE = '特典の画面の「使用済みにする」は、押して大丈夫です。';

export const NewYearStampQr: React.FC = () => (
  <div className="text-center">
    <h4 className="text-sm font-black text-[#221C35]">{TITLE}</h4>
    {isDesktopMouseDevice(readDeviceHints()) ? (
      <>
        <img
          src={`${import.meta.env.BASE_URL}newyear-stamp-qr.png`}
          alt="記念スタンプのQRコード"
          width={800}
          height={800}
          className="mx-auto mt-2 w-52 max-w-full h-auto rounded-xl border border-[#E6E2EE]"
        />
        <p className="mt-2 text-[11px] text-[#6B6380] leading-relaxed text-balance">パソコンで表示して、スマホのカメラで読み取るのがおすすめです。</p>
      </>
    ) : (
      <a href={CARD_URL} target="_blank" rel="noopener noreferrer" className="mt-2 block w-full py-3 rounded-xl bg-[#06C755] hover:bg-[#05b34c] text-white text-sm font-bold no-underline">
        LINEで受け取る
      </a>
    )}
    <p className="mt-2 text-[11px] text-[#6B6380] leading-relaxed text-balance break-keep">{USE_NOTE}</p>
  </div>
);

// 予約カードの小さなボタン(あとで開き直す)
export const NewYearStampQrButton: React.FC = () => {
  const [open, setOpen] = useState(false);
  useBackClose(open, () => setOpen(false));
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full py-2.5 rounded-xl border border-[#DDD6FE] bg-white hover:bg-[#F9F8FD] text-[#5B21B6] text-xs font-bold cursor-pointer"
      >
        {TITLE}
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-fadeIn" role="dialog" aria-modal="true" aria-label={TITLE} onClick={() => setOpen(false)}>
            <div className="w-full max-w-xs max-h-[92dvh] overflow-y-auto bg-white text-[#221C35] rounded-3xl border border-[#E5E2EE] shadow-2xl p-5" onClick={(e) => e.stopPropagation()}>
              <NewYearStampQr />
              <button type="button" onClick={() => setOpen(false)} className="w-full mt-4 bg-[#5B21B6] hover:bg-[#4C1D95] text-white font-bold text-sm py-3 rounded-xl cursor-pointer">
                閉じる
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
