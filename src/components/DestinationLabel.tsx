import React from 'react';

// 行き先の表示。運転整理で行き先が変わった列車だけ、新しい行き先を赤い太字で出す(もとの行き先は、出さない)。
// 変わっていない列車は、これまでと同じ「○○ 行き」(original が無い・同じなら、何も変わらない)。
// 赤は、見合わせ・運休と同じ赤(rose)。発車目前の紫の背景の上では、赤が見えないので、白い小さな札に入れる。
export const DestinationLabel: React.FC<{ destination: string; original?: string; onDark?: boolean }> = ({ destination, original, onDark = false }) => {
  if (!original || original === destination) return <>{destination} 行き</>;
  if (onDark) return <span className="rounded bg-white px-1 font-black text-rose-600">{destination} 行き</span>;
  return <span className="font-black text-rose-600">{destination} 行き</span>;
};
