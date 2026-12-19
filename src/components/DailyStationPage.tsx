import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { LINES_DATA } from './TrainLocationTab';
import { LocationStationDetailCard } from './LocationStationDetailCard';
import { useBackClose } from '../utils/backClose';
import {
  DAILY_STATION_POINTS,
  DailyStationStatus,
  dailyClaimState,
  dailyPageDate,
  dailyStationOf,
} from '../utils/dailyStation';

interface DailyStationPageProps {
  today: string;
  member: boolean;
  ready: boolean;
  error: boolean;
  daily: DailyStationStatus | undefined;
  onClaim: () => Promise<{ ok: boolean; message?: string }>;
  onRequireLogin: (reason: string) => void;
  onClose: () => void;
}

export const DailyStationPage: React.FC<DailyStationPageProps> = ({ today, member, ready, error, daily, onClaim, onRequireLogin, onClose }) => {
  const [detailOpen, setDetailOpen] = useState(false);
  const [sending, setSending] = useState(false);
  // この画面で受け取った日(端末の時計がずれていても、押した直後は「受け取り済み」にする)
  const [doneDate, setDoneDate] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  useBackClose(true, onClose);
  useBackClose(detailOpen, () => setDetailOpen(false));

  const { station, lines } = dailyStationOf(today, LINES_DATA);
  // 「大甕（おおみか）」のような読みは、小さく下に出す
  const [, name = station.name, reading = ''] = /^(.*?)(?:（(.*)）)?$/.exec(station.name) ?? [];
  const state = member && doneDate === today ? 'received' : dailyClaimState({ member, ready, error, daily, today });
  const label = sending
    ? '受け取り中…'
    : { claim: `${DAILY_STATION_POINTS}pt受け取る`, received: '受け取り済み', loading: '確認中…', unavailable: '準備中' }[state];

  const claim = async () => {
    if (!member) {
      onRequireLogin(`今日の一駅の${DAILY_STATION_POINTS}ptは、NIZAKI IDでログインすると受け取れます。`);
      return;
    }
    setSending(true);
    setMessage('');
    const r = await onClaim();
    setSending(false);
    if (r.ok) setDoneDate(today);
    else setMessage(r.message || '受け取れませんでした。');
  };

  return (
    <>
      <div className="fixed inset-0 z-[45] overflow-y-auto overscroll-contain bg-[#F4F3F8] text-[#221C35]" role="dialog" aria-modal="true" aria-label="今日の一駅">
        <div className="max-w-md mx-auto px-5 pt-3 pb-10 animate-fadeIn">
          <button type="button" onClick={onClose} className="-ml-2 flex items-center gap-0.5 px-2 py-2 text-sm font-bold text-[#5B21B6] cursor-pointer">
            <ChevronLeft className="w-4 h-4" />
            戻る
          </button>

          <h2 className="mt-2 text-center text-lg font-black tracking-wide">{dailyPageDate(today)}</h2>

          <button
            type="button"
            onClick={() => setDetailOpen(true)}
            className="mt-4 w-full overflow-hidden rounded-3xl border border-[#E6E2EE] bg-white shadow-sm cursor-pointer active:scale-[0.99] transition-transform"
          >
            <span className="flex h-3" aria-hidden="true">
              {lines.map((l) => (
                <span key={l.id} className="flex-1" style={{ backgroundColor: l.color }} />
              ))}
            </span>
            <span className="flex min-h-[18rem] flex-col items-center justify-center gap-5 px-4 py-8">
              <span className="flex flex-col items-center gap-1">
                <span className={`font-black leading-tight text-center ${name.length > 6 ? 'text-3xl' : 'text-5xl'}`}>{name}</span>
                {reading && <span className="text-sm font-bold text-[#6B6380]">{reading}</span>}
              </span>
              <span className="flex flex-wrap items-center justify-center gap-2">
                {lines.map((l) => (
                  <span key={l.id} className="rounded-full px-3 py-1 text-sm font-bold text-white" style={{ backgroundColor: l.color }}>
                    {l.name}
                  </span>
                ))}
              </span>
              <ChevronRight className="w-5 h-5 text-[#A39DB5]" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => void claim()}
            disabled={sending || state !== 'claim'}
            className="mt-5 w-full rounded-2xl py-4 text-base font-black text-white bg-[#5B21B6] hover:bg-[#4C1D95] cursor-pointer disabled:cursor-default disabled:bg-[#D9D5E3] disabled:text-[#6B6380]"
          >
            {label}
          </button>
          {message && (
            <p className="mt-2 text-center text-xs font-bold text-rose-600" role="alert">
              {message}
            </p>
          )}
        </div>
      </div>

      {/* 駅の詳細(列車位置で駅を押したときと同じ中身) */}
      {detailOpen && (
        <div className="fixed inset-0 z-[46] flex items-end justify-center bg-black/40" onClick={() => setDetailOpen(false)}>
          <div
            className="w-full max-w-md max-h-[70vh] overflow-y-auto overscroll-contain rounded-t-2xl bg-white p-3 space-y-2 animate-slideUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-end">
              <button type="button" onClick={() => setDetailOpen(false)} className="p-1.5 rounded-lg text-[#6B6380] hover:bg-[#F4F3F8] cursor-pointer" aria-label="閉じる">
                <X className="w-5 h-5" />
              </button>
            </div>
            <LocationStationDetailCard stationInfo={{ name: station.name, code: station.code, transfers: station.transfers }} />
          </div>
        </div>
      )}
    </>
  );
};
