import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, Armchair, Check } from 'lucide-react';
import { getTodayDateString, generateOccupiedSeats, isTodayWeekend, MAX_SEATS } from '../utils/seatUtils';
import { pickDefaultSeat, sortSeats, toggleSeat } from '../utils/seatPick';
import { SUMIKAZE } from '../utils/sumikaze';
import type { ExpressKey } from '../utils/diaTimetable';

import { useBackClose } from '../utils/backClose';
import { fetchOccupiedSeats, type OccupiedCall } from '../utils/occupiedSeats';
import { getLocalDateString } from '../utils/orderExpiry';
interface SeatSelectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  expressType?: ExpressKey;
  trainName: string;
  departureTime: string;
  boardingStation: string;
  destinationStation: string;
  initialSeatType?: 'standard' | 'reserved' | 'green' | 'premium' | 'megu' | 'special';
  basePrice: number;
  pointsUsed?: number; // N-POINT で払う額(あれば、お支払い額から引いて見せる)
  maxSeats?: number; // 1つの予約で選べる席の数(既定は1席。公開後は複数席)。basePrice は、選んだ席の数ぶんの合計
  onSeatCountChange?: (count: number) => void; // 選んだ席の数が変わったとき(予約画面の金額に反映する)
  rideDate?: string; // 乗車日(YYYY-MM-DD)。渡さなければ、今日
  takenSeats?: Record<number, string[]>; // サーバーに「すでに予約されている」と断られた席(号車ごと)。選べなくする
  fetchOccupied?: OccupiedCall; // ほかの会員が予約した席を取る呼び出し(テスト用。渡さなければ、サーバーへ)
  onConfirmSeat: (selection: {
    carNo: number;
    seatNo: string;
    isSpecialCar: boolean;
    specialCarFee: number;
  }) => void;
}

export const SeatSelectionModal: React.FC<SeatSelectionModalProps> = ({
  isOpen,
  onClose,
  expressType = 'ayami',
  trainName,
  departureTime,
  boardingStation,
  destinationStation,
  initialSeatType = 'reserved',
  basePrice,
  pointsUsed = 0,
  maxSeats = 1,
  onSeatCountChange,
  onConfirmSeat,
  takenSeats,
  fetchOccupied,
  rideDate,
}) => {
  const isSpecialSeatType =
    initialSeatType === 'green' ||
    initialSeatType === 'special' ||
    initialSeatType === 'megu' ||
    initialSeatType === 'premium';

  // 号車リストの決定:
  // 特別車: 1号車のみ
  // あやみ普通指定席: 2〜6号車 (7号車は自由席)
  // Nライナー: 2〜8号車
  // めぐり: 2〜6号車
  // すみかぜ: 特別車 1号車・普通車 2〜6号車(全席指定。列の数は、どちらも16列)
  const availableCars = useMemo(() => {
    if (isSpecialSeatType) {
      return [1];
    }
    if (expressType === 'sumikaze') return [...SUMIKAZE.normalCars];
    if (expressType === 'nliner') {
      return [2, 3, 4, 5, 6, 7, 8];
    }
    return [2, 3, 4, 5, 6];
  }, [isSpecialSeatType, expressType]);

  const [selectedCarNo, setSelectedCarNo] = useState<number>(availableCars[0]);
  const [selectedSeats, setSelectedSeats] = useState<string[]>([]);
  const multi = maxSeats > 1;

  // 列の数(既定は、特別車 8列・普通車 10列)。すみかぜは、どちらも 16列
  const specialRows = expressType === 'sumikaze' ? SUMIKAZE.specialRows : 8;
  const normalRows = expressType === 'sumikaze' ? SUMIKAZE.normalRows : 10;
  const rowsOfCar = (carNo: number) => (carNo === 1 ? specialRows : normalRows);

  const todayStr = useMemo(() => getTodayDateString(), []);
  const isWeekend = useMemo(() => isTodayWeekend(), []);

  // ほかの会員が、すでに予約した席(サーバーにある。号車ごと)。この画面を開いているあいだだけ覚える
  const [serverOccupied, setServerOccupied] = useState<Record<number, string[]>>({});
  const serverOccupiedRef = useRef<Record<number, string[]>>({});
  serverOccupiedRef.current = serverOccupied;

  // 当日・当該列車・号車の固定された予約済み座席リスト(模擬の埋まり方 + 断られた席 + サーバーにある予約の席)
  const occupiedOf = (carNo: number, server: Record<number, string[]> = serverOccupiedRef.current): string[] => {
    const generated = generateOccupiedSeats(
      rideDate ?? todayStr,
      `${expressType}_${trainName}`,
      carNo,
      carNo === 1,
      expressType === 'sumikaze' ? rowsOfCar(carNo) : undefined,
      // 先の日の列車は、今日の曜日で、埋まり方が変わらないように
      rideDate ? false : undefined
    );
    return [...generated, ...(takenSeats?.[carNo] ?? []), ...(server[carNo] ?? [])];
  };
  const currentOccupied = useMemo(
    () => occupiedOf(selectedCarNo, serverOccupied),
    [todayStr, expressType, trainName, selectedCarNo, takenSeats, serverOccupied]
  );

  // 初期選択席: 既定席が埋まっていれば、その号車の最初の空席を選ぶ(満席なら選ばない)
  const defaultSeats = (carNo: number, server: Record<number, string[]> = serverOccupiedRef.current): string[] => {
    const rows = expressType === 'sumikaze' ? rowsOfCar(carNo) : undefined;
    const seat = pickDefaultSeat(occupiedOf(carNo, server), carNo === 1, rows);
    return seat ? [seat] : [];
  };

  // 席選びを開くたびに、サーバーの席は、取り直す(前に開いたときの分は、捨てる)。号車ごとに、1回だけ取る
  const openGen = useRef(0);
  const triedRef = useRef<Set<string>>(new Set());
  const selectedCarRef = useRef(selectedCarNo);
  selectedCarRef.current = selectedCarNo;
  useEffect(() => {
    openGen.current += 1;
    triedRef.current = new Set();
    serverOccupiedRef.current = {};
    setServerOccupied({});
    if (!isOpen) setSelectedCarNo(availableCars[0]); // 閉じたとき、号車を最初に戻す(開いたとき、前に見た号車の分を、取らないように)
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !trainName) return;
    const car = selectedCarNo;
    const date = rideDate ?? getLocalDateString(); // 予約をサーバーへ送るときの「予約日」と、同じ形
    const key = `${date}|${trainName}|${car}`;
    if (triedRef.current.has(key)) return;
    triedRef.current.add(key); // 失敗しても、同じ画面では、もう一度は取らない
    const gen = openGen.current;
    void fetchOccupiedSeats(date, trainName, car, fetchOccupied).then((seats) => {
      if (!seats || seats.length === 0 || gen !== openGen.current) return; // 取れなかったときは、何もしない(模擬の埋まり方のまま)
      const next = { ...serverOccupiedRef.current, [car]: seats };
      serverOccupiedRef.current = next;
      setServerOccupied(next);
      // いま選んでいる席が重なったら、その席だけ外す(選択が空になったら、空いている席を1つ選びなおす)
      if (selectedCarRef.current === car) {
        setSelectedSeats((prev) => {
          const rest = prev.filter((seat) => !seats.includes(seat));
          if (rest.length === prev.length) return prev;
          return rest.length > 0 ? rest : defaultSeats(car, next);
        });
      }
    });
  }, [isOpen, trainName, selectedCarNo]);

  useEffect(() => {
    if (isOpen) {
      const defaultCar = availableCars[0];
      setSelectedCarNo(defaultCar);
      setSelectedSeats(defaultSeats(defaultCar));
    }
  }, [isOpen, availableCars]);

  // 選んだ席の数を、予約画面へ伝える(金額が席の数ぶんになる)
  useEffect(() => {
    if (isOpen) onSeatCountChange?.(Math.max(1, selectedSeats.length));
  }, [isOpen, selectedSeats.length]);

  const isSpecialCar = selectedCarNo === 1;

  useBackClose(isOpen, onClose);
  if (!isOpen) return null;

  const handleCarChange = (carNo: number) => {
    setSelectedCarNo(carNo);
    setSelectedSeats(defaultSeats(carNo));
  };

  const handleSeatClick = (seatId: string) => {
    if (currentOccupied.includes(seatId)) return;
    setSelectedSeats((prev) => toggleSeat(prev, seatId, maxSeats));
  };

  const handleConfirm = () => {
    const seats = sortSeats(selectedSeats, isSpecialCar);
    if (seats.length === 0 || seats.some((seat) => currentOccupied.includes(seat))) return;
    onConfirmSeat({
      carNo: selectedCarNo,
      seatNo: seats.join(','),
      isSpecialCar,
      specialCarFee: 0,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-3 animate-fadeIn">
      <div className="bg-white rounded-xl max-w-sm w-full p-3.5 space-y-3 shadow-xl border border-gray-200 relative max-h-[90vh] flex flex-col pc:max-w-[480px] pc:max-h-[85vh] text-gray-800 text-xs">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-gray-100 pb-2.5 shrink-0">
          <div className="flex items-center gap-2">
            <Armchair className="w-4 h-4 text-gray-700 shrink-0" />
            <div>
              <h3 className="font-bold text-gray-900 text-sm leading-tight flex items-center gap-1.5">
                座席選択
                {isSpecialCar && (
                  <span className="text-[10px] font-semibold bg-gray-800 text-white px-1.5 py-0.2 rounded">
                    特別車
                  </span>
                )}
              </h3>
              <p className="text-[11px] text-gray-500">
                {trainName} ({departureTime}) | {boardingStation.replace('駅','')} → {destinationStation.replace('駅','')}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="閉じる"
            className="p-1 rounded text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-all cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
          {/* Car Selector */}
          <div>
            <div className="text-[10px] text-gray-500 mb-1 font-medium flex justify-between items-center">
              <span>号車選択</span>
              <span className="text-[10px] text-gray-600 font-semibold">
                {isSpecialSeatType
                  ? '1号車 (特別車)'
                  : expressType === 'sumikaze'
                  ? '2〜6号車 (普通車)'
                  : expressType === 'nliner'
                  ? '2〜8号車 (普通車)'
                  : '2〜6号車 (普通車)'}
              </span>
            </div>

            <div className={`grid gap-1 p-0.5 bg-gray-100 rounded-lg ${
              isSpecialSeatType ? 'grid-cols-1' : 'grid-cols-5'
            }`}>
              {availableCars.map((car) => {
                const isSelected = selectedCarNo === car;
                return (
                  <button
                    key={car}
                    onClick={() => handleCarChange(car)}
                    className={`py-1.5 px-1 rounded font-bold text-xs transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-gray-900 text-white'
                        : 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200'
                    }`}
                  >
                    {car}号車
                  </button>
                );
              })}
            </div>
          </div>

          {/* Seat Status Legend & Direction */}
          <div className="flex items-center justify-between text-[10px] text-gray-500 bg-gray-50 py-1.5 px-2.5 rounded border border-gray-100">
            <div className="flex items-center gap-2.5">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm border border-gray-300 bg-white" />
                空席
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-gray-900" />
                選択中
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-gray-300" />
                予約済
              </span>
            </div>
            <span className="text-[9px] text-gray-400 font-medium">
              {!rideDate && (isWeekend ? '土日(混雑) ' : '平日(標準) ')}▲進行方向
            </span>
          </div>

          {/* DYNAMIC SEATING GRID */}
          <div className="bg-gray-50 rounded-lg p-2.5 border border-gray-200 space-y-1.5">
            {isSpecialCar ? (
              /* 1. 特別車 (1+2) */
              <div className="space-y-1.5">
                <div className="grid grid-cols-3 gap-1.5 text-center text-[9px] text-gray-400 font-medium pb-1 border-b border-gray-200">
                  <div>A (独立窓側)</div>
                  <div className="col-span-2 flex justify-around">
                    <span>B (通路)</span>
                    <span>C (窓側)</span>
                  </div>
                </div>

                {Array.from({ length: specialRows }, (_, rIdx) => {
                  const row = rIdx + 1;
                  const seatA = `${row}A`;
                  const seatB = `${row}B`;
                  const seatC = `${row}C`;

                  return (
                    <div key={row} className="flex items-center justify-between gap-1.5">
                      <div className="flex-1">
                        <SeatButton
                          seatId={seatA}
                          isSelected={selectedSeats.includes(seatA)}
                          isOccupied={currentOccupied.includes(seatA)}
                          onClick={() => handleSeatClick(seatA)}
                        />
                      </div>

                      <div className="w-5 shrink-0 text-center text-[9px] text-gray-400 font-mono">
                        {row}
                      </div>

                      <div className="flex-2 grid grid-cols-2 gap-1">
                        <SeatButton
                          seatId={seatB}
                          isSelected={selectedSeats.includes(seatB)}
                          isOccupied={currentOccupied.includes(seatB)}
                          onClick={() => handleSeatClick(seatB)}
                        />
                        <SeatButton
                          seatId={seatC}
                          isSelected={selectedSeats.includes(seatC)}
                          isOccupied={currentOccupied.includes(seatC)}
                          onClick={() => handleSeatClick(seatC)}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* 2. 普通車 (2+2) */
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-3 text-center text-[9px] text-gray-400 font-medium pb-1 border-b border-gray-200">
                  <div className="flex justify-around">
                    <span>A</span>
                    <span>B</span>
                  </div>
                  <div className="flex justify-around">
                    <span>C</span>
                    <span>D</span>
                  </div>
                </div>

                {Array.from({ length: normalRows }, (_, rIdx) => {
                  const row = rIdx + 1;
                  const seatA = `${row}A`;
                  const seatB = `${row}B`;
                  const seatC = `${row}C`;
                  const seatD = `${row}D`;

                  return (
                    <div key={row} className="flex items-center justify-between gap-1">
                      <div className="flex-1 grid grid-cols-2 gap-1">
                        <SeatButton
                          seatId={seatA}
                          isSelected={selectedSeats.includes(seatA)}
                          isOccupied={currentOccupied.includes(seatA)}
                          onClick={() => handleSeatClick(seatA)}
                        />
                        <SeatButton
                          seatId={seatB}
                          isSelected={selectedSeats.includes(seatB)}
                          isOccupied={currentOccupied.includes(seatB)}
                          onClick={() => handleSeatClick(seatB)}
                        />
                      </div>

                      <div className="w-5 shrink-0 text-center text-[9px] text-gray-400 font-mono">
                        {row}
                      </div>

                      <div className="flex-1 grid grid-cols-2 gap-1">
                        <SeatButton
                          seatId={seatC}
                          isSelected={selectedSeats.includes(seatC)}
                          isOccupied={currentOccupied.includes(seatC)}
                          onClick={() => handleSeatClick(seatC)}
                        />
                        <SeatButton
                          seatId={seatD}
                          isSelected={selectedSeats.includes(seatD)}
                          isOccupied={currentOccupied.includes(seatD)}
                          onClick={() => handleSeatClick(seatD)}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer Confirm */}
        <div className="border-t border-gray-100 pt-2 space-y-2 shrink-0">
          <div className="flex items-center justify-between text-xs">
            <span className="text-gray-500 min-w-0">
              指定席{multi && ` (${selectedSeats.length}/${Math.min(maxSeats, MAX_SEATS)}席)`}:{' '}
              <strong className="text-gray-900 inline-block align-top max-h-12 overflow-y-auto break-words">
                {selectedCarNo}号車 {sortSeats(selectedSeats, isSpecialCar).join('・')}
              </strong>
            </span>
            <span className="text-right">
              <span className="block font-bold text-gray-900 text-sm">¥{(basePrice - pointsUsed).toLocaleString()}</span>
              {pointsUsed > 0 && (
                <span className="block text-[10px] font-bold text-emerald-600">N-POINT利用 -¥{pointsUsed.toLocaleString()}</span>
              )}
            </span>
          </div>

          <button
            onClick={handleConfirm}
            disabled={selectedSeats.length === 0}
            className="w-full bg-gray-900 hover:bg-black text-white font-bold text-xs py-2.5 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Check className="w-4 h-4 text-white" />
            <span>
              {selectedSeats.length === 1
                ? `${selectedCarNo}号車 ${selectedSeats[0]} で座席確定`
                : selectedSeats.length > 1
                ? `${selectedCarNo}号車 ${selectedSeats.length}席で座席確定`
                : multi && currentOccupied.length < (isSpecialCar ? specialRows * 3 : normalRows * 4)
                ? '席を選んでください'
                : `${selectedCarNo}号車は満席です`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

// Reusable Seat Button
interface SeatButtonProps {
  seatId: string;
  isSelected: boolean;
  isOccupied: boolean;
  onClick: () => void;
}

const SeatButton: React.FC<SeatButtonProps> = ({
  seatId,
  isSelected,
  isOccupied,
  onClick,
}) => {
  if (isOccupied) {
    return (
      <div className="bg-gray-200 border border-gray-200 text-gray-400 text-[10px] font-mono py-1 rounded text-center select-none cursor-not-allowed">
        {seatId}
      </div>
    );
  }

  if (isSelected) {
    return (
      <button
        onClick={onClick}
        className="w-full bg-gray-900 text-white font-mono font-bold text-[10px] py-1 rounded text-center shadow-xs cursor-pointer transition-all border border-gray-900"
      >
        {seatId}
      </button>
    );
  }

  return (
    <button
      onClick={onClick}
      className="w-full bg-white hover:bg-gray-100 text-gray-800 font-mono text-[10px] py-1 rounded text-center border border-gray-300 transition-all cursor-pointer"
    >
      {seatId}
    </button>
  );
};
