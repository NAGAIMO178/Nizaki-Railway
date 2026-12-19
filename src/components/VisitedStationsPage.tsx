import React from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft } from 'lucide-react';
import { Mileage } from '../utils/mileage';
import { useBackClose } from '../utils/backClose';

// 訪れた駅の一覧(路線ごと)。訪れた駅は路線の色、ほかは灰色
export const VisitedStationsList: React.FC<{ mileage: Mileage }> = ({ mileage }) => (
  <>
    {mileage.lines.map((line) => (
      <section key={line.code} className="mt-5" aria-label={line.name}>
        <h3 className="flex items-center gap-2 text-sm font-black">
          <span className="h-4 w-1.5 rounded-full" style={{ backgroundColor: line.color }} />
          {line.name}
        </h3>
        <ul className="mt-2 grid grid-cols-3 gap-1.5">
          {line.stations.map((s) => (
            <li
              key={s.code}
              data-visited={s.visited ? 'true' : 'false'}
              aria-label={`${s.code} ${s.name}${s.visited ? '(訪れた)' : ''}`}
              className={`rounded-lg px-1 py-1.5 text-center ${s.visited ? 'text-white' : 'bg-[#E6E3EC] text-[#857D99]'}`}
              style={s.visited ? { backgroundColor: line.color } : undefined}
            >
              <div className="font-mono text-[9px] leading-tight">{s.code}</div>
              <div className="text-[11px] font-bold leading-tight break-words">{s.name}</div>
            </li>
          ))}
        </ul>
      </section>
    ))}
  </>
);

export const VisitedStationsPage: React.FC<{ mileage: Mileage; onClose: () => void }> = ({ mileage, onClose }) => {
  useBackClose(true, onClose);
  // マイページの枠の中に閉じ込めないよう、画面全体に出す
  return createPortal(
    <div className="fixed inset-0 z-[55] overflow-y-auto overscroll-contain bg-[#F4F3F8] text-[#221C35] animate-fadeIn" role="dialog" aria-modal="true" aria-label="訪れた駅">
      <div className="max-w-md mx-auto px-4 pt-3 pb-10">
        <button type="button" onClick={onClose} className="-ml-2 flex items-center gap-0.5 px-2 py-2 text-sm font-bold text-[#5B21B6] cursor-pointer">
          <ChevronLeft className="w-4 h-4" />
          戻る
        </button>
        <h2 className="mt-1 text-lg font-black">
          訪れた駅 {mileage.stationCount} / {mileage.totalStations}
        </h2>
        <VisitedStationsList mileage={mileage} />
      </div>
    </div>,
    document.body
  );
};
