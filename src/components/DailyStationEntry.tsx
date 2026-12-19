import React from 'react';
import { ChevronRight } from 'lucide-react';
import { dailyEntryDate } from '../utils/dailyStation';

// ホームのいちばん上の、「今日の一駅」への入口。駅名は出さない(開くまで分からないのがねらい)
export const DailyStationEntry: React.FC<{ today: string; dot: boolean; onOpen: () => void }> = ({ today, dot, onOpen }) => (
  <button
    type="button"
    onClick={onOpen}
    className="w-full flex items-center justify-between gap-2 rounded-xl bg-white border border-[#E6E2EE] px-3.5 py-2 text-xs font-bold text-[#221C35] shadow-2xs cursor-pointer hover:border-[#5B21B6]/40"
  >
    <span className="flex items-center gap-2 min-w-0">
      <span className="text-[#6B6380]">{dailyEntryDate(today)}</span>
      <span>今日の一駅</span>
      {dot && <span className="w-2 h-2 rounded-full bg-[#E11D48] shrink-0" role="img" aria-label="未受け取り" />}
    </span>
    <ChevronRight className="w-4 h-4 text-[#6B6380] shrink-0" />
  </button>
);
