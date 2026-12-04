import React from 'react';

// 履歴の一覧は、最初は新しい順に5件だけ出して、6件目からは畳む(利用履歴・ポイント獲得履歴)
export const FOLD_LIMIT = 5;

/** 畳んでいるときに出す分と、残りの件数。5件以下なら、そのまま(ボタンは出さない) */
export const foldList = <T,>(items: T[], open: boolean): { shown: T[]; rest: number; foldable: boolean } => {
  const foldable = items.length > FOLD_LIMIT;
  return { shown: foldable && !open ? items.slice(0, FOLD_LIMIT) : items, rest: Math.max(0, items.length - FOLD_LIMIT), foldable };
};

export const FoldButton: React.FC<{ open: boolean; rest: number; onToggle: () => void }> = ({ open, rest, onToggle }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-expanded={open}
    className="w-full bg-[#EFE8FA] hover:bg-[#E0D5F5] text-[#5B21B6] font-bold text-xs py-2.5 rounded-xl border border-[#DDD6FE] transition-all cursor-pointer"
  >
    {open ? '閉じる' : `もっと見る(残り${rest}件)`}
  </button>
);
