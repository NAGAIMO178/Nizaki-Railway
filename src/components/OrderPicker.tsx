import React from 'react';
import type { ActiveOrder } from '../types';
import { isNewYearTrain, NEW_YEAR_DATE_LABEL } from '../utils/newYearTrain';

interface OrderPickerProps {
  orders: ActiveOrder[]; // 出発の早い順
  selectedId?: string;
  onSelect: (orderId: string) => void;
  className?: string;
}

// 予約を2件持っているときだけ出す、どちらを見るかの選択欄(列車名と発車時刻のチップ)。1件のときは、何も出さない
export const OrderPicker: React.FC<OrderPickerProps> = ({ orders, selectedId, onSelect, className = '' }) => {
  if (orders.length < 2) return null;
  return (
    <div role="group" aria-label="予約の選択" className={`grid grid-cols-2 gap-2 ${className}`}>
      {orders.map((o) => {
        const selected = o.orderId === (selectedId ?? orders[0].orderId);
        return (
          <button
            key={o.orderId}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(o.orderId)}
            className={`min-w-0 px-2.5 py-2 rounded-xl border text-xs font-bold leading-snug text-center transition-all cursor-pointer ${
              selected ? 'bg-[#5B21B6] text-white border-[#5B21B6] shadow-2xs' : 'bg-white text-[#5B21B6] border-[#DDD6FE] hover:bg-[#F4F0FB]'
            }`}
          >
            <span className="block truncate">{o.trainName}</span>
            <span className="block tabular-nums">
              {isNewYearTrain(o.trainName) && `${NEW_YEAR_DATE_LABEL} `}
              {o.departureTime || '—'}
            </span>
          </button>
        );
      })}
    </div>
  );
};
