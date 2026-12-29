import React, { useEffect, useState } from 'react';
import { Armchair, ChevronLeft, ChevronDown, Sunrise } from 'lucide-react';
import type { ActiveOrder } from '../types';
import {
  NEW_YEAR_BOOKING_CLOSED_LABEL,
  NEW_YEAR_BOOKING_CLOSES_MS,
  NEW_YEAR_BOOKING_OPENS_MS,
  NEW_YEAR_BOOKING_PERIOD_LABEL,
  NEW_YEAR_DATE,
  NEW_YEAR_DATE_LABEL,
  NEW_YEAR_DESTINATION,
  NEW_YEAR_TRAINS,
  listStop,
  NewYearSeatType,
  NewYearTrain,
  newYearAccepting,
  newYearBookingClosed,
  newYearBookingStarted,
  newYearDeparted,
  newYearPrice,
  openStops,
} from '../utils/newYearTrain';
import { fetchNewYearSeats, isNewYearSoldOut, type SeatsByCar } from '../utils/newYearSeats';
import { hasSameTrainOrder, RULE_MESSAGES, type RuleRefusal } from '../utils/reservationRules';
import { getSeatClassLabel, MAX_SEATS, seatCountOf, formatSeats } from '../utils/seatUtils';
import { newOrderId } from '../utils/orderId';
import { holdTrialSeats } from '../utils/trialSeats';
import { useBackClose } from '../utils/backClose';
import { trackEvent } from '../utils/analytics';
import { SeatSelectionModal } from './SeatSelectionModal';
import { NPointPayRow } from './NPointPayRow';
import { CompletionModal } from './CompletionModal';
import { NewYearStampQr } from './NewYearStampQr';

interface HatsuhinodePageProps {
  onBack: () => void;
  onFinish: () => void; // 予約できたあと、予約の画面へ
  orders: ActiveOrder[];
  orderLimit: number; // いま持てる予約の数
  maxOrders: number; // この会員が持てる予約の数
  serverChecking?: boolean;
  trial?: boolean; // お試し会員(ログイン証なし)。席は、予約の前にサーバーで押さえる
  isLoggedIn: boolean;
  onRequireLogin: (reason: string) => void;
  onConfirmOrder: (order: ActiveOrder) => void;
  pointBalance?: number;
  onSpendPoints?: (orderId: string, points: number, title: string) => Promise<{ ok: boolean; message: string }>;
  bookingGate?: {
    precheck: (candidate: { trainName: string; reservedDate: string }) => Promise<RuleRefusal | null>;
    submit: (order: ActiveOrder) => Promise<RuleRefusal | null>;
  };
}

const PURPLE_BUTTON = 'w-full py-3.5 rounded-xl bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-sm font-black flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-default';
const chip = (on: boolean) =>
  `py-2 px-2 rounded-xl border text-xs font-bold cursor-pointer ${on ? 'bg-[#5B21B6] border-[#5B21B6] text-white' : 'bg-white border-[#DDD6FE] text-[#5B21B6]'}`;

export const HatsuhinodePage: React.FC<HatsuhinodePageProps> = ({
  onBack,
  onFinish,
  orders,
  orderLimit,
  maxOrders,
  serverChecking = false,
  trial = false,
  isLoggedIn,
  onRequireLogin,
  onConfirmOrder,
  pointBalance,
  onSpendPoints,
  bookingGate,
}) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10000);
    // 受付の開始と締め切りは、10秒ごとを待たずに、その時刻に切り替える
    const edges = [NEW_YEAR_BOOKING_OPENS_MS, NEW_YEAR_BOOKING_CLOSES_MS]
      .filter((at) => at > Date.now())
      .map((at) => setTimeout(() => setNow(Date.now()), at - Date.now()));
    return () => {
      clearInterval(timer);
      edges.forEach(clearTimeout);
    };
  }, []);
  const accepting = newYearAccepting(now);
  const periodText = !newYearBookingStarted(now) ? NEW_YEAR_BOOKING_PERIOD_LABEL : newYearBookingClosed(now) ? NEW_YEAR_BOOKING_CLOSED_LABEL : '';
  useBackClose(true, onBack, 'inline');

  const [trainNo, setTrainNo] = useState<number | null>(null);
  const [boarding, setBoarding] = useState('');
  const [seatType, setSeatType] = useState<NewYearSeatType>('reserved');
  const [seatCount, setSeatCount] = useState(1);
  const [seatOpen, setSeatOpen] = useState(false);
  const [usePoints, setUsePoints] = useState(false);
  const [pointsAmount, setPointsAmount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<RuleRefusal | null>(null);
  const [takenByTrain, setTakenByTrain] = useState<Record<number, SeatsByCar>>({}); // 予約のときに断られた席(列車ごと)
  const [bookedByTrain, setBookedByTrain] = useState<Record<number, SeatsByCar>>({}); // サーバーにある予約の席(開いた列車だけ)
  const [done, setDone] = useState<ActiveOrder | null>(null);

  const train: NewYearTrain | undefined = NEW_YEAR_TRAINS.find((t) => t.no === trainNo);
  // 満席かは、問い合わせた列車(と、断られた席がある列車)だけ、分かる
  const soldOut = (t: NewYearTrain) => isNewYearSoldOut(t.name, bookedByTrain[t.no] ?? {}, takenByTrain[t.no]);
  const stops = train ? openStops(train, now) : [];
  const stop = stops.find((s) => s.station === boarding) ?? stops[0];
  const price = stop ? newYearPrice(stop.station, seatType) : undefined;
  const total = (price?.total ?? 0) * seatCount;
  const canUsePoints = !!onSpendPoints && (pointBalance ?? 0) > 0;
  const pointsMax = Math.min(pointBalance ?? 0, total);
  const pointsToUse = usePoints && canUsePoints ? Math.min(pointsAmount, pointsMax) : 0;

  const changeSeatCount = (n: number) => {
    if (usePoints && canUsePoints && pointsAmount >= pointsMax) setPointsAmount(Math.min(pointBalance ?? 0, (price?.total ?? 0) * n));
    setSeatCount(n);
  };

  const selectTrain = (t: NewYearTrain) => {
    const opening = trainNo !== t.no;
    setTrainNo(opening ? t.no : null); // 選んだ乗る駅は、ほかの列車を開いても残す(止まらない列車では、その列車の始発駅になる)
    setNotice(null);
    // 6両分の問い合わせは、列車を開いたときだけ(一覧を開くだけでは、呼ばない)
    if (opening) void fetchNewYearSeats(t.name).then((seats) => setBookedByTrain((prev) => ({ ...prev, [t.no]: seats })));
  };

  // 予約の数の上限と、同じ列車の予約(端末で分かる分)。止めるときは、知らせを出して true
  const blocked = (trainName: string): boolean => {
    if (orders.length >= maxOrders) {
      setRefusal({ code: 'active_exists', message: maxOrders >= 2 ? RULE_MESSAGES.active_exists : `ご予約は${maxOrders}件までです。` });
      return true;
    }
    if (orders.length >= orderLimit) {
      setNotice(serverChecking ? '確認中です。少し待ってから押してください。' : 'サーバーと確認できず、追加できません。');
      return true;
    }
    if (hasSameTrainOrder(orders, trainName, NEW_YEAR_DATE)) {
      setRefusal({ code: 'same_train', message: RULE_MESSAGES.same_train });
      return true;
    }
    return false;
  };

  const openSeats = () => {
    if (!train || !stop || !newYearAccepting(Date.now()) || soldOut(train)) return;
    if (!isLoggedIn) {
      onRequireLogin('特急券の予約・座席指定を確定するには、NIZAKI IDログインが必要です。');
      return;
    }
    setNotice(null);
    if (!blocked(train.name)) setSeatOpen(true);
  };

  const confirmSeat = async ({ carNo, seatNo }: { carNo: number; seatNo: string }) => {
    // 確定の直前にも、受付の期間内かを確かめる
    if (!train || !stop || busy || !newYearAccepting(Date.now()) || newYearDeparted(stop.time, Date.now()) || blocked(train.name)) return;
    const orderId = newOrderId();
    const count = Math.min(seatCountOf(seatNo), MAX_SEATS);
    const amount = newYearPrice(stop.station, seatType).total * count;
    const pointsUsed = usePoints && canUsePoints && onSpendPoints ? Math.min(pointsAmount, pointBalance ?? 0, amount) : 0;
    setBusy(true);
    setNotice(null);
    try {
      const refused = await bookingGate?.precheck({ trainName: train.name, reservedDate: NEW_YEAR_DATE });
      if (refused) {
        setRefusal(refused);
        return;
      }
      if (pointsUsed > 0 && onSpendPoints) {
        const r = await onSpendPoints(orderId, pointsUsed, `${train.name} 特急券・座席のお支払い`);
        if (!r.ok) {
          setNotice(r.message || 'N-POINTを使えませんでした。もう一度お試しください。');
          return;
        }
      }
      const order: ActiveOrder = {
        orderId,
        trainName: train.name,
        carNo,
        seatNo,
        seatType,
        boardingStation: `${stop.station}駅`,
        destinationStation: `${NEW_YEAR_DESTINATION}駅`,
        departureTime: stop.time,
        arrivalTime: train.arrival,
        reservedDate: NEW_YEAR_DATE,
        items: [],
        totalPrice: amount - pointsUsed,
        ...(pointsUsed > 0 ? { pointsUsed } : {}),
        status: 'confirmed',
        estimatedDeliveryTime: '',
        deliveryStation: `${stop.station}駅`,
      };
      // 断られた席は、座席選びと満席の判定に反映する
      const markTaken = () =>
        setTakenByTrain((prev) => {
          const cars = prev[train.no] ?? {};
          return { ...prev, [train.no]: { ...cars, [carNo]: [...new Set([...(cars[carNo] ?? []), ...seatNo.split(',').map((x) => x.trim())])] } };
        });
      if (trial) {
        const held = await holdTrialSeats(order);
        if (held.ok === false) {
          if (held.code === 'seat_taken') {
            markTaken();
            setRefusal({ code: 'seat_taken', message: held.message });
          } else {
            setNotice(held.message);
          }
          return;
        }
      }
      const rejected = await bookingGate?.submit(order);
      if (rejected) {
        if (rejected.code === 'seat_taken') markTaken();
        setRefusal(rejected);
        return;
      }
      setUsePoints(false);
      setSeatCount(1);
      onConfirmOrder(order);
      trackEvent('reservation_complete');
      setDone(order);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-1 pb-20 space-y-3 text-[#221C35] animate-fadeIn">
      <button type="button" onClick={onBack} className="py-1 flex items-center gap-1 text-xs font-bold text-[#5B21B6] cursor-pointer">
        <ChevronLeft className="w-4 h-4" />
        <span>イベント</span>
      </button>

      <div className="rounded-2xl bg-[#2E1A5E] text-white px-5 py-4 flex items-center gap-3">
        <Sunrise className="w-7 h-7 shrink-0 text-amber-300" />
        <div>
          <h2 className="text-lg font-black leading-tight">初日の出号</h2>
          <p className="text-xs font-bold text-[#DDD6FE]">
            {NEW_YEAR_DATE_LABEL} {NEW_YEAR_DESTINATION}行き・日の出 6:48
          </p>
        </div>
      </div>

      {periodText && <p className="text-center text-sm font-black text-[#5B21B6]">{periodText}</p>}

      {NEW_YEAR_TRAINS.map((t) => {
        const open = openStops(t, now).length > 0;
        const selected = accepting && open && t.no === trainNo;
        const full = accepting && open && soldOut(t);
        const shown = listStop(t, boarding, now);
        return (
          <div key={t.no} className={`bg-white rounded-2xl border ${selected ? 'border-[#5B21B6]' : 'border-[#E6E2EE]'}`}>
            <button
              type="button"
              aria-expanded={selected}
              disabled={!accepting || !open}
              onClick={() => selectTrain(t)}
              className={`w-full px-4 py-3 flex items-center gap-3 text-left cursor-pointer disabled:cursor-default ${open && !shown.offRoute ? '' : 'opacity-45'}`}
            >
              <span className="shrink-0 w-10 text-sm font-black text-[#5B21B6]">
                {t.no}号{full && <span className="block text-[11px] text-rose-700">満席</span>}
              </span>
              <span className="min-w-0 flex-1 flex flex-wrap items-baseline gap-x-2 tabular-nums">
                <span className="text-sm font-bold">
                  {shown.station} {shown.time}
                </span>
                <span className="text-xs text-[#857D99]">→</span>
                <span className="text-sm font-bold">
                  {NEW_YEAR_DESTINATION} {t.arrival}
                </span>
              </span>
              {accepting && <ChevronDown className={`w-4 h-4 shrink-0 text-[#857D99] transition-transform ${selected ? 'rotate-180' : ''}`} />}
            </button>

            {selected && full && (
              <p className="pb-4 text-center text-sm font-black text-rose-700" role="status">
                満席になりました
              </p>
            )}

            {selected && !full && stop && price && (
              <div className="px-4 pb-4 space-y-3">
                <div role="group" aria-label="乗車駅" className="grid grid-cols-3 gap-1.5">
                  {t.stops.map((s) => {
                    const available = !newYearDeparted(s.time, now);
                    return (
                      <button
                        key={s.station}
                        type="button"
                        disabled={!available}
                        aria-pressed={s.station === stop.station}
                        onClick={() => {
                          setBoarding(s.station);
                          setNotice(null);
                        }}
                        className={`${chip(s.station === stop.station)} disabled:opacity-40 disabled:cursor-default`}
                      >
                        <span className="block">{s.station}</span>
                        <span className="block tabular-nums">{s.time}</span>
                      </button>
                    );
                  })}
                </div>
                <div role="group" aria-label="座席の種類" className="grid grid-cols-2 gap-1.5">
                  {(['reserved', 'megu'] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      aria-pressed={seatType === type}
                      onClick={() => setSeatType(type)}
                      className={chip(seatType === type)}
                    >
                      <span className="block">{getSeatClassLabel(type)}</span>
                      <span className="block tabular-nums">¥{newYearPrice(stop.station, type).total.toLocaleString()}</span>
                    </button>
                  ))}
                </div>
                {canUsePoints && (
                  <NPointPayRow
                    balance={pointBalance ?? 0}
                    max={pointsMax}
                    on={usePoints}
                    amount={pointsAmount}
                    onToggle={(on) => {
                      setUsePoints(on);
                      if (on) setPointsAmount(pointsMax);
                    }}
                    onAmountChange={setPointsAmount}
                  />
                )}
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#6B6380]">運賃 ¥{price.fare.toLocaleString()} + 特急料金 ¥{price.expressFee.toLocaleString()}</span>
                  <span className="text-xl font-black text-[#5B21B6] tabular-nums">¥{(total - pointsToUse).toLocaleString()}</span>
                </div>
                {notice && (
                  <p className="text-center text-[11px] font-bold text-rose-700" role="alert">
                    {notice}
                  </p>
                )}
                <button type="button" onClick={openSeats} disabled={busy} className={PURPLE_BUTTON}>
                  <Armchair className="w-4 h-4" />
                  <span>{busy ? '予約しています…' : '座席を選んで予約する'}</span>
                </button>
              </div>
            )}
          </div>
        );
      })}

      <SeatSelectionModal
        isOpen={seatOpen}
        onClose={() => {
          setSeatOpen(false);
          changeSeatCount(1);
        }}
        expressType="meguri"
        rideDate={NEW_YEAR_DATE}
        trainName={train?.name ?? ''}
        departureTime={stop?.time ?? ''}
        boardingStation={`${stop?.station ?? ''}駅`}
        destinationStation={`${NEW_YEAR_DESTINATION}駅`}
        initialSeatType={seatType}
        basePrice={total}
        pointsUsed={pointsToUse}
        maxSeats={MAX_SEATS}
        onSeatCountChange={changeSeatCount}
        onConfirmSeat={confirmSeat}
        takenSeats={train ? takenByTrain[train.no] : undefined}
      />

      {refusal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 animate-fadeIn" onClick={() => setRefusal(null)}>
          <div role="alertdialog" aria-modal="true" className="bg-white rounded-3xl max-w-sm w-full p-5 space-y-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm font-bold leading-relaxed">{refusal.message}</p>
            {refusal.refunded ? <p className="text-xs font-bold text-[#5B21B6]">N-POINTは、お戻ししました</p> : null}
            <button
              type="button"
              onClick={() => {
                const code = refusal.code;
                setRefusal(null);
                if (code === 'seat_taken') setSeatOpen(true);
                if (code === 'active_exists') onFinish();
              }}
              className={PURPLE_BUTTON}
            >
              {refusal.code === 'seat_taken' ? '席を選びなおす' : refusal.code === 'same_train' ? '列車を選びなおす' : '予約を見る'}
            </button>
          </div>
        </div>
      )}

      {done && (
        <CompletionModal
          title="予約しました"
          orderId={done.orderId}
          buttonLabel="予約内容を確認する"
          onClose={onFinish}
          rows={[
            { label: '列車', value: done.trainName },
            { label: '乗車日', value: `${NEW_YEAR_DATE_LABEL} ${done.departureTime}発` },
            { label: '区間', value: `${done.boardingStation} → ${done.destinationStation}` },
            { label: '座席', value: `${done.carNo}号車 ${formatSeats(done.seatNo)}` },
          ]}
        >
          <NewYearStampQr />
        </CompletionModal>
      )}
    </div>
  );
};
