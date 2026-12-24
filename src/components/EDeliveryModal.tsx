import React, { useState } from 'react';
import { X, Check, ChevronRight, AlertCircle } from 'lucide-react';
import { EquipItem, ActiveOrder } from '../types';
import { getSeatClassLabel, canOrderItem, canUseDelivery, getItemRestrictionLabel, effectiveAllocation, formatSeats, seatDisplayName, shortTrainName, splitSeats, tapSeatAllocation, untapSeatAllocation } from '../utils/seatUtils';
import { NPointPayRow } from './NPointPayRow';
import { exceedsOrderTotal, MAX_ORDER_TOTAL, withinLimits } from '../utils/cartLimits';
import { isLaunched } from '../utils/launch';
import { CompletionModal, CompletionRow } from './CompletionModal';
import { handleImageError } from '../utils/imageFallback';
import { isNewYearTrain } from '../utils/newYearTrain';
import { calcDeliveryAddPoints } from '../utils/points';
import { DELIVERY_AFTER_DEPARTURE_MIN } from '../utils/useReservationWatcher';
import { DeliverySeatList } from './SeatList';

import { useBackClose } from '../utils/backClose';
interface EDeliveryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onFinish?: () => void; // 注文できたあと、「注文内容を確認する」を押したとき
  equipItems: EquipItem[];
  onConfirmOrder: (order: ActiveOrder) => void;
  initialCart?: { [key: string]: number };
  onCartChange?: (cart: { [key: string]: number }) => void; // 画面内でカゴを変えたときに、アプリ側のカゴにも反映する
  activeOrder?: ActiveOrder | null;
  isLoggedIn?: boolean;
  onRequireLogin?: (reason: string, onLoggedIn?: () => void) => void;
  isCouponUsed?: (code: string) => boolean;
  onCouponUsed?: (code: string) => void;
  // N-POINT で払う(1pt=1円。公開後で、クラウドが基準の会員だけ。渡されなければ、使う欄を出さない)
  pointBalance?: number;
  onSpendPoints?: (orderId: string, points: number, title: string) => Promise<{ ok: boolean; message: string }>;
  // クラウドが基準の会員の、サーバーとの確認の状態(渡されなければ、N-POINTの行を出さない)
  pointState?: 'ok' | 'checking' | 'unverified';
  awardsPoints?: boolean; // この注文でポイントが付くか(付かないときは「もらえるポイント」を出さない)
  pointPercent?: number; // 還元率(ランクで決まる。省くと3%)
}

export const EDeliveryModal: React.FC<EDeliveryModalProps> = ({
  isOpen,
  onClose,
  onFinish,
  equipItems,
  onConfirmOrder,
  initialCart,
  onCartChange,
  activeOrder,
  isLoggedIn = false,
  onRequireLogin,
  isCouponUsed,
  onCouponUsed,
  pointBalance,
  onSpendPoints,
  pointState,
  awardsPoints = false,
  pointPercent,
}) => {
  const [cart, setCart] = useState<{ [key: string]: number }>(() => initialCart || {});
  // 複数席の予約で、商品ごとに、先頭の席以外へ届ける個数({ 商品: { 席: 個数 } })。指定のない分は、先頭の席へ届ける
  const [seatAlloc, setSeatAlloc] = useState<{ [itemId: string]: { [seat: string]: number } }>({});

  // Coupon state for delivery
  const [couponCodeInput, setCouponCodeInput] = useState('');
  const [appliedDeliveryCoupon, setAppliedDeliveryCoupon] = useState<{ code: string; label: string; discount: number } | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponOpen, setCouponOpen] = useState(false); // クーポン欄を開いているか

  React.useEffect(() => {
    if (isOpen) {
      setCart(initialCart || {});
      setSeatAlloc({});
      setCouponOpen(false);
      setCouponError(null);
    }
  }, [isOpen, initialCart, activeOrder]);

  // 注文できたあとに出す画面の内容(注文した時点のもの)
  const [completed, setCompleted] = useState<{ orderId: string; rows: CompletionRow[] } | null>(null);

  // N-POINT で払うか / 使う額 / ポイントを引いているあいだ / うまくいかなかったときの理由
  const [usePoints, setUsePoints] = useState(false);
  const [pointsAmount, setPointsAmount] = useState(0);
  const [spending, setSpending] = useState(false);
  const [spendError, setSpendError] = useState<string | null>(null);
  // ポイントを引く通信の名札。うまくいくまで同じものを使う(通信のやり直しで、二重に引かれないように)
  const spendIdRef = React.useRef<string | null>(null);
  const canUsePoints = !!onSpendPoints && (pointBalance ?? 0) > 0;

  useBackClose(isOpen, onClose);
  if (!isOpen) return null;

  // 判定: 自由席での予約有無 & 未予約有無 (指定席・めぐシート1号車などはデリバリー可能)
  // めぐシート以外の座席では、車内デリバリーは使えない
  const isNotMegu = Boolean(activeOrder && !canUseDelivery(activeOrder.seatType, activeOrder.trainName));
  const hasNoOrder = !activeOrder;

  const selectedItems = Object.entries(cart)
    .map(([id, qty]) => {
      const item = equipItems.find((i) => i.id === id);
      return item && (qty as number) > 0 ? { item, quantity: qty as number } : null;
    })
    .filter(Boolean) as { item: EquipItem; quantity: number }[];

  // 座席の種類で制限された商品(めぐシート限定など)が、対象外の座席のカゴに入っている場合
  const blockedItems = hasNoOrder ? [] : selectedItems.filter((ci) => !canOrderItem(ci.item, activeOrder?.seatType));
  const hasBlockedItems = blockedItems.length > 0;
  const removeFromCart = (itemId: string) => {
    const next = { ...cart };
    delete next[itemId];
    setCart(next);
    onCartChange?.(next);
  };

  const rawTotalPrice = selectedItems.reduce((sum, ci) => sum + ci.item.price * ci.quantity, 0);

  // 複数席の予約(公開後): 商品ごとに、どの席に何個届けるか
  const seats = activeOrder ? splitSeats(activeOrder.seatNo) : [];
  const multiSeat = isLaunched() && seats.length >= 2;
  const allocationOf = (itemId: string, quantity: number) => effectiveAllocation(quantity, seats, seatAlloc[itemId]);
  const tapSeat = (itemId: string, quantity: number, seat: string) =>
    setSeatAlloc((prev) => ({ ...prev, [itemId]: tapSeatAllocation(quantity, seats, prev[itemId], seat) }));
  const untapSeat = (itemId: string, quantity: number, seat: string) =>
    setSeatAlloc((prev) => ({ ...prev, [itemId]: untapSeatAllocation(quantity, seats, prev[itemId], seat) }));

  // 1品割引計算 (最も高額な1品をクーポンの割引率で割引)
  let discountAmount = 0;
  if (appliedDeliveryCoupon && selectedItems.length > 0) {
    const highestPricedItem = [...selectedItems].sort((a, b) => b.item.price - a.item.price)[0];
    if (highestPricedItem) {
      discountAmount = Math.ceil(highestPricedItem.item.price * (appliedDeliveryCoupon.discount / 100));
    }
  }

  const finalTotalPrice = Math.max(0, rawTotalPrice - discountAmount);
  // 1回の注文の合計(特急券+デリバリー。N-POINTで払った分も含む)の上限。超える追加は、押す前に止める
  const overOrderTotal = isLaunched() && !!activeOrder && exceedsOrderTotal(activeOrder.totalPrice + (activeOrder.pointsUsed ?? 0), finalTotalPrice);
  const pointsMax = Math.min(pointBalance ?? 0, finalTotalPrice);
  const pointsToUse = usePoints && canUsePoints ? Math.min(pointsAmount, pointsMax) : 0;
  const payTotal = finalTotalPrice - pointsToUse;
  // 予約に足す注文なので、払う額の還元率分(切り捨て)。サーバー(GAS)・端末の付け方と同じ
  const earned = awardsPoints && isLaunched() && activeOrder && !isNotMegu && !hasBlockedItems && !overOrderTotal ? calcDeliveryAddPoints(payTotal, pointPercent) : 0;
  const pointUnavailable =
    pointState === 'checking' ? '確認中' : pointState === 'unverified' ? '確認できません' : (pointBalance ?? 0) <= 0 ? '残高 0pt' : undefined;
  const deliveryStation = (activeOrder?.boardingStation || activeOrder?.deliveryStation || '').replace(/駅$/, '');

  const handleApplyCoupon = () => {
    const code = couponCodeInput.trim().toUpperCase().replace(/\s+/g, '');
    if (!code) return;

    let coupon: { code: string; label: string; discount: number } | null = null;
    if (code === 'DISH20') {
      coupon = { code: 'DISH20', label: '【クリア記念特典】デリバリー1品 20%OFF', discount: 20 };
    }

    if (!coupon) {
      setCouponError('無効なクーポンコードです。');
      return;
    }
    if (isCouponUsed?.(coupon.code)) {
      setCouponError('このクーポンは既に使用済みです。');
      return;
    }

    setAppliedDeliveryCoupon(coupon);
    setCouponError(null);
    setCouponCodeInput('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || selectedItems.length === 0 || isNotMegu || hasNoOrder || hasBlockedItems || overOrderTotal || spending) return;
    // 数量の上限(画面で止めているが、確定の前にも確かめる)
    const purchased: { [id: string]: number } = {};
    (activeOrder.items || []).forEach((ci) => {
      purchased[ci.item.id] = ci.quantity;
    });
    if (!withinLimits(cart, purchased)) return;

    if (!isLoggedIn && onRequireLogin) {
      onRequireLogin('車内デリバリーのご注文確定には、NIZAKI IDログインが必要です。');
      return;
    }

    // 適用中クーポンが、確定までの間に使用済みになっていないか再確認(1回限り)
    if (appliedDeliveryCoupon && isCouponUsed?.(appliedDeliveryCoupon.code)) {
      setAppliedDeliveryCoupon(null);
      setCouponError('このクーポンは既に使用済みです。');
      return;
    }
    // N-POINT で払うときは、注文を確定する前に、サーバーでポイントを引く(引けなければ、注文しない)
    if (pointsToUse > 0 && onSpendPoints) {
      if (!spendIdRef.current) spendIdRef.current = `${activeOrder.orderId}-D${Date.now().toString(36)}`;
      setSpending(true);
      setSpendError(null);
      const r = await onSpendPoints(spendIdRef.current, pointsToUse, 'デリバリーのお支払い');
      setSpending(false);
      if (!r.ok) {
        setSpendError(r.message || 'N-POINTを使えませんでした。もう一度お試しください。');
        return;
      }
      spendIdRef.current = null;
    }

    if (appliedDeliveryCoupon && discountAmount > 0) {
      onCouponUsed?.(appliedDeliveryCoupon.code);
    }

    // 予約済みの内容に、今回追加する商品だけを載せる(アプリ側で既存の注文に合算する)
    // (pointsUsed は、今回の分だけ。予約の特急券で使った分は、アプリ側で足し合わせる)
    // 複数席: 今回の商品を、席ごとに何個届けるか(指定のない分は先頭の席)
    const itemSeats: NonNullable<ActiveOrder['itemSeats']> = {};
    if (multiSeat) selectedItems.forEach((ci) => (itemSeats[ci.item.id] = allocationOf(ci.item.id, ci.quantity)));
    const newOrder: ActiveOrder = {
      ...activeOrder,
      items: selectedItems,
      ...(multiSeat ? { itemSeats } : {}),
      totalPrice: finalTotalPrice - pointsToUse,
      itemDiscount: discountAmount,
      pointsUsed: pointsToUse,
      status: 'confirmed',
    };

    onConfirmOrder(newOrder);
    setCompleted({
      orderId: activeOrder.orderId,
      rows: [
        // 複数席: お届け先の席ごとの一覧が、商品の行と同じ情報
        ...(multiSeat ? [] : [{ label: '商品', value: selectedItems.map((ci) => `${ci.item.name} ×${ci.quantity}`).join('、') }]),
        {
          label: 'お届け先',
          value: multiSeat ? (
            <DeliverySeatList order={{ seatNo: activeOrder.seatNo, items: selectedItems, itemSeats }} className="max-h-40 text-left" />
          ) : (
            `${activeOrder.carNo}号車 ${formatSeats(activeOrder.seatNo)}`
          ),
        },
        { label: '合計', value: `¥${finalTotalPrice.toLocaleString()}` },
        ...(pointsToUse > 0 ? [{ label: 'N-POINT', value: `−${pointsToUse.toLocaleString()}pt` }] : []),
      ],
    });
  };

  const handleCloseCompleted = () => {
    setCompleted(null);
    setCart({});
    setAppliedDeliveryCoupon(null);
    setCouponOpen(false);
    setUsePoints(false);
    onClose();
    onFinish?.();
  };

  if (completed) {
    return (
      <CompletionModal title="注文しました" orderId={completed.orderId} rows={completed.rows} buttonLabel="注文内容を確認する" onClose={handleCloseCompleted} />
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-900/50 backdrop-blur-sm animate-fadeIn">
      <div className="bg-white text-[#221C35] w-full max-w-lg rounded-3xl border border-[#E6E2EE] shadow-2xl overflow-hidden flex flex-col max-h-[90vh] pc:max-w-[640px] pc:max-h-[85vh]">
        {/* Modal Header */}
        <div className="px-5 py-3 border-b border-[#E6E2EE] flex items-center justify-between shrink-0">
          <h3 className="text-base font-black text-[#221C35]">注文の確認</h3>
          <button
            onClick={onClose}
            aria-label="閉じる"
            className="p-2 -mr-2 rounded-full hover:bg-black/5 text-[#857D99] hover:text-[#221C35] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Content Scroll */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          <form onSubmit={handleSubmit} className="space-y-4">
              {/* Warning Notice when Standard Seat or No Order */}
              {isNotMegu && isNewYearTrain(activeOrder?.trainName) && (
                <p className="text-sm font-bold text-rose-700" role="alert">この列車には、デリバリーできません</p>
              )}
              {isNotMegu && !isNewYearTrain(activeOrder?.trainName) && (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 flex items-start gap-2.5 text-rose-900 animate-fadeIn">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-extrabold text-xs text-rose-950">めぐシート以外にはデリバリーできません</div>
                    <div className="text-[11px] leading-snug text-rose-800">
                      現在ご予約中の座席は<strong className="underline decoration-rose-400">【{getSeatClassLabel(activeOrder?.seatType)} ({activeOrder?.carNo}号車 {activeOrder ? formatSeats(activeOrder.seatNo) : ''})】</strong>です。車内デリバリーはめぐシート専用サービスのため、購入確定はできません。
                    </div>
                  </div>
                </div>
              )}

              {hasBlockedItems && (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 space-y-2 text-rose-900 animate-fadeIn">
                  <div className="font-extrabold text-xs text-rose-950">ご予約の座席では注文できない商品があります</div>
                  {blockedItems.map(({ item }) => (
                    <div key={item.id} className="flex items-center justify-between gap-2 text-[11px] text-rose-800">
                      <span className="min-w-0">
                        {item.name}（{getItemRestrictionLabel(item)}）
                      </span>
                      <button
                        type="button"
                        onClick={() => removeFromCart(item.id)}
                        className="shrink-0 px-2 py-1 rounded-lg bg-white border border-rose-300 text-rose-700 font-bold cursor-pointer"
                      >
                        カゴから外す
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {hasNoOrder && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 flex items-start gap-2.5 text-amber-900 animate-fadeIn">
                  <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-extrabold text-xs text-amber-950">めぐシートの予約が必要です</div>
                    <div className="text-[11px] leading-snug text-amber-800">
                      特急券・座席予約が見つかりません。車内デリバリーをご利用いただくには、先に「予約」タブより、特急めぐりのめぐシートをご予約ください。
                    </div>
                  </div>
                </div>
              )}

              {/* 列車・号車・座席と、お届けの時刻 */}
              {activeOrder && (
                <div className="space-y-0.5">
                  <div className="text-sm font-bold text-[#221C35] break-words max-h-20 overflow-y-auto">
                    {shortTrainName(activeOrder.trainName)} {activeOrder.carNo}号車 {formatSeats(activeOrder.seatNo)}
                  </div>
                  {!isNotMegu && deliveryStation && activeOrder.departureTime && (
                    <div className="text-[11px] text-[#6B6380]">
                      {deliveryStation} {activeOrder.departureTime}発車後、{DELIVERY_AFTER_DEPARTURE_MIN}分ごろお届け
                    </div>
                  )}
                </div>
              )}

              {/* 注文済みの品(追加で注文するとき) */}
              {activeOrder && activeOrder.items && activeOrder.items.length > 0 && (
                <div className="space-y-1 text-[#6B6380]">
                  <div className="text-[11px] font-bold">注文済み</div>
                  {multiSeat ? (
                    <DeliverySeatList order={activeOrder} />
                  ) : (
                    activeOrder.items.map(({ item, quantity }) => (
                      <div key={item.id} className="text-xs">
                        {item.name} ×{quantity}
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* 今回注文する品 */}
              {selectedItems.length > 0 && (
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {selectedItems.map(({ item, quantity }) => (
                    <div key={item.id} className="flex items-center gap-3 text-sm">
                      <img
                        src={item.image}
                        width={600}
                        height={600}
                        decoding="async"
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 object-cover rounded-lg shrink-0 border border-[#E6E2EE] text-[0px]"
                        onError={handleImageError}
                      />
                      <span className="min-w-0 flex-1 font-bold text-[#221C35] break-words">
                        {item.name} ×{quantity}
                      </span>
                      <span className="shrink-0 font-bold text-[#221C35] tabular-nums">¥{(item.price * quantity).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* 複数席: 商品ごとに、届ける席の札を選ぶ(先頭の席に、最初から全部入っている) */}
              {multiSeat && selectedItems.length > 0 && (
                <div className="bg-[#F9F8FD] p-2.5 rounded-2xl border border-[#E6E2EE] space-y-2 max-h-80 overflow-y-auto">
                  {selectedItems.map(({ item, quantity }) => {
                    const alloc = allocationOf(item.id, quantity);
                    return (
                      <div key={item.id} className="bg-white p-2.5 rounded-xl border border-[#D1C9E3]">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-xs font-bold text-[#221C35] min-w-0 truncate">{item.name}</span>
                          {quantity >= 2 && (
                            <span className="shrink-0 font-mono font-extrabold text-[11px] text-[#5B21B6] bg-[#EFE8FA] rounded-full px-2">
                              {seats.reduce((sum, st) => sum + (alloc[st] || 0), 0)}/{quantity}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {seats.map((seat, i) => {
                            const count = alloc[seat] || 0;
                            const on = count > 0;
                            return (
                              <div
                                key={seat}
                                className={`h-9 rounded-[10px] border flex items-stretch font-mono font-extrabold text-[13px] ${
                                  on ? 'bg-[#5B21B6] border-[#5B21B6] text-white' : 'bg-white border-[#D1C9E3] text-[#221C35]'
                                }`}
                              >
                                <button
                                  type="button"
                                  aria-pressed={on}
                                  aria-label={`${seatDisplayName(seat)} に届ける`}
                                  onClick={() => tapSeat(item.id, quantity, seat)}
                                  className="flex-1 min-w-0 flex items-center justify-between pl-2.5 pr-1.5 cursor-pointer"
                                >
                                  <span>{seatDisplayName(seat)}</span>
                                  {on && quantity >= 2 && <span className="text-xs text-[#EDE9FE]">{count}</span>}
                                </button>
                                {on && quantity >= 2 && i > 0 && (
                                  <button
                                    type="button"
                                    aria-label={`${seatDisplayName(seat)} を1個減らす`}
                                    onClick={() => untapSeat(item.id, quantity, seat)}
                                    className="w-7 my-1 mr-1 rounded-lg bg-white/20 text-[15px] font-normal cursor-pointer"
                                  >
                                    −
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* N-POINTで払う(使えないときも、理由が分かるように出す) */}
              {pointState && (
                <NPointPayRow
                  balance={pointBalance ?? 0}
                  max={pointsMax}
                  on={usePoints}
                  amount={pointsAmount}
                  unavailable={pointUnavailable}
                  onToggle={(on) => {
                    setUsePoints(on);
                    if (on) setPointsAmount(pointsMax);
                    setSpendError(null);
                  }}
                  onAmountChange={(n) => {
                    setPointsAmount(n);
                    setSpendError(null);
                  }}
                />
              )}

              {/* クーポン(ふだんは閉じている。適用中は、コードと割引額を1行で出す) */}
              {appliedDeliveryCoupon ? (
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="min-w-0 font-bold text-emerald-700 flex items-center gap-1">
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      クーポン {appliedDeliveryCoupon.code}({appliedDeliveryCoupon.discount}%OFF)
                    </span>
                  </span>
                  <button type="button" onClick={() => setAppliedDeliveryCoupon(null)} className="shrink-0 py-1 px-2 -mr-2 font-bold text-[#6B6380] underline cursor-pointer">
                    解除
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    aria-expanded={couponOpen || !!couponError}
                    onClick={() => {
                      setCouponOpen(!(couponOpen || couponError));
                      setCouponError(null);
                    }}
                    className="py-1 text-xs font-bold text-[#5B21B6] flex items-center gap-0.5 cursor-pointer"
                  >
                    <span>クーポンを使う</span>
                    <ChevronRight className={`w-4 h-4 transition-transform ${couponOpen || couponError ? 'rotate-90' : ''}`} />
                  </button>
                  {(couponOpen || couponError) && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={couponCodeInput}
                        onChange={(e) => {
                          setCouponCodeInput(e.target.value);
                          if (couponError) {
                            setCouponError(null);
                            setCouponOpen(true);
                          }
                        }}
                        placeholder="クーポンコードを入力"
                        aria-label="クーポンコード"
                        className="flex-1 min-w-0 bg-white border border-[#D1C9E3] rounded-xl px-3 py-1.5 text-xs font-mono font-bold text-[#221C35] focus:outline-none focus:border-[#5B21B6] placeholder:text-gray-400"
                      />
                      <button
                        type="button"
                        onClick={handleApplyCoupon}
                        className="bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-bold px-3 py-1.5 rounded-xl transition-all cursor-pointer shrink-0"
                      >
                        適用
                      </button>
                    </div>
                  )}
                  {couponError && <div className="text-[10px] font-bold text-rose-600 px-1">{couponError}</div>}
                </div>
              )}

              {spendError && (
                <div className="text-[11px] font-bold text-rose-600 bg-rose-50 rounded-xl px-3 py-2" role="alert">
                  {spendError}
                </div>
              )}
              {overOrderTotal && (
                <div className="text-[11px] font-bold text-rose-600 bg-rose-50 rounded-xl px-3 py-2" role="alert">
                  1回の注文は、特急券と合わせて{MAX_ORDER_TOTAL.toLocaleString()}円までです
                </div>
              )}

              {/* 内訳 */}
              {selectedItems.length > 0 && (
                <dl className="border-t border-[#E6E2EE] pt-3 space-y-1 text-xs tabular-nums">
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#6B6380]">小計</dt>
                    <dd className="font-bold">¥{rawTotalPrice.toLocaleString()}</dd>
                  </div>
                  {discountAmount > 0 && (
                    <div className="flex justify-between gap-3 text-emerald-700">
                      <dt>クーポン</dt>
                      <dd className="font-bold">−¥{discountAmount.toLocaleString()}</dd>
                    </div>
                  )}
                  {pointsToUse > 0 && (
                    <div className="flex justify-between gap-3 text-emerald-700">
                      <dt>N-POINT利用</dt>
                      <dd className="font-bold">−¥{pointsToUse.toLocaleString()}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-3 items-baseline">
                    <dt className="font-bold">合計</dt>
                    <dd className="text-lg font-black">¥{payTotal.toLocaleString()}</dd>
                  </div>
                  {earned > 0 && (
                    <div className="flex justify-between gap-3 text-[#5B21B6]">
                      <dt>もらえるポイント</dt>
                      <dd className="font-bold">+{earned.toLocaleString()}pt</dd>
                    </div>
                  )}
                </dl>
              )}

              {/* 確定ボタン(幅いっぱい。金額は、ボタンの中) */}
              <div>
                <button
                  type="submit"
                  disabled={selectedItems.length === 0 || isNotMegu || hasNoOrder || hasBlockedItems || overOrderTotal || spending}
                  className="w-full bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-40 text-white font-black text-base py-3.5 px-4 rounded-xl shadow-md cursor-pointer transition-all"
                >
                  {isNotMegu
                    ? isNewYearTrain(activeOrder?.trainName) ? '注文できません' : 'めぐシート以外は注文できません'
                    : hasNoOrder
                    ? 'めぐシートの予約が必要'
                    : hasBlockedItems
                    ? '注文できない商品があります'
                    : overOrderTotal
                    ? '上限を超えるため注文できません'
                    : selectedItems.length === 0
                    ? '商品を選択してください'
                    : `¥${payTotal.toLocaleString()} で${activeOrder && activeOrder.items && activeOrder.items.length > 0 ? '追加注文する' : '注文する'}`}
                </button>
              </div>
          </form>
        </div>
      </div>
    </div>
  );
};
