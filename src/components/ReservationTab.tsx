import React, { useState } from 'react';
import {
  Ticket,
  Calendar,
  Users,
  ChevronRight,
  Armchair,
  CheckCircle2,
  UtensilsCrossed,
  MapPin,
  AlertCircle,
  Plus,
  ChevronLeft,
  AlertTriangle,
  X,
  CreditCard,
  Tag,
  Check,
  Lock,
  QrCode,
} from 'lucide-react';
import { ActiveOrder, EquipItem } from '../types';
import { getSeatClassLabel, canUseDelivery, MAX_SEATS, freeSeatNo, hasSeatList, seatCountOf, seatLabel, formatSeats } from '../utils/seatUtils';
import { DeliverySeatList, SeatList } from './SeatList';
import { MOCK_EQUIP_ITEMS } from '../data/mockData';
import { SeatSelectionModal } from './SeatSelectionModal';
import { hasSameTrainOrder, orderPaidTotal, RULE_MESSAGES, type RuleRefusal } from '../utils/reservationRules';
import { OrderPicker } from './OrderPicker';
import { NPointPayRow } from './NPointPayRow';
import { getLocalDateString } from '../utils/orderExpiry';
import {
  EXPRESS_TYPES,
  ExpressKey,
  ExpressTrip,
  findExpressTrips,
  getExpressStations,
  getTripDistanceKm,
  loadExpressData,
  getCachedExpressData,
  visibleExpressKeys,
} from '../utils/diaTimetable';
import { SUMIKAZE, sumikazeFee } from '../utils/sumikaze';
import { isLaunched } from '../utils/launch';
import { TicketSummary, reservationRibbon } from '../utils/ticketApi';
import { calculateFare } from '../utils/fare';
import { CompletionModal } from './CompletionModal';
import { NewYearStampQrButton } from './NewYearStampQr';
import { calcCancelPenalty } from '../utils/cancelPenalty';
import { pickCurrentTrip, trainEnded } from '../utils/reservationTrain';
import { resolveOrder } from '../utils/useReservationWatcher';
import { rideMinutes, untilDeparture } from '../utils/reservationCard';
import { newOrderId } from '../utils/orderId';
import { isNewYearTrain, NEW_YEAR_DATE_LABEL } from '../utils/newYearTrain';

import { useBackClose } from '../utils/backClose';
import { trackEvent } from '../utils/analytics';
// 列車位置の特急の詳細から、予約画面を、その列車を選んだ状態で開くための指定(公開後だけ。key が変わるたびに適用する)
export interface ReservationPreset {
  key: number;
  expressType: ExpressKey;
  boarding?: string; // 駅名(「駅」なし)
  destination?: string;
  trainCode: string;
}

interface ReservationTabProps {
  preset?: ReservationPreset | null;
  activeOrder: ActiveOrder | null;
  orders?: ActiveOrder[]; // 持っている予約すべて(2件のときだけ、選択欄を出す)
  onSelectOrder?: (orderId: string) => void;
  orderLimit?: number; // いま持てる予約の数(渡されなければ1件)
  maxOrders?: number; // この会員が持てる予約の数(ログインした会員は2件。渡されなければ orderLimit)。これより少ないあいだ「もう1件予約する」を出す
  serverChecking?: boolean; // サーバーと確認中(false で orderLimit が足りないときは、確認できなかった)
  onOpenDeliveryCatalog: () => void;
  onConfirmOrder: (order: ActiveOrder) => void;
  onCancelOrder: () => void;
  isLoggedIn?: boolean;
  onRequireLogin?: (reason: string, onLoggedIn?: () => void) => void;
  // クーポンを使ったとき(公開後、クラウドが基準の会員が、使用済みをサーバーへ送るため)
  onCouponUsed?: (code: string) => void;
  // N-POINT で払う(1pt=1円。公開後で、クラウドが基準の会員だけ。渡されなければ、使う欄を出さない)
  pointBalance?: number;
  onSpendPoints?: (orderId: string, points: number, title: string) => Promise<{ ok: boolean; message: string }>;
  // QR乗車券を開く(公開後で、ログイン証のある会員だけ。渡されなければ、ボタンを出さない)
  onOpenQRCode?: () => void;
  // QR乗車券の状態(公開後。全席が利用済み、または一部だけ利用済みのときに、予約カードに札を出す)
  ticketSummary?: TicketSummary | null;
  // 予約の規則(1人1件・同じ席の重なり)を、サーバーで確かめる(公開後のクラウドの会員だけ。渡されなければ、いままでどおり)。断られたら、その中身を返す
  bookingGate?: {
    precheck: (candidate: { trainName: string; reservedDate: string }) => Promise<RuleRefusal | null>;
    submit: (order: ActiveOrder) => Promise<RuleRefusal | null>;
  };
}

export const ReservationTab: React.FC<ReservationTabProps> = ({
  preset,
  activeOrder,
  orders = [],
  onSelectOrder,
  orderLimit = 1,
  maxOrders = orderLimit,
  serverChecking = false,
  onOpenDeliveryCatalog,
  onConfirmOrder,
  onCancelOrder,
  isLoggedIn = false,
  onRequireLogin,
  onCouponUsed,
  pointBalance,
  onSpendPoints,
  onOpenQRCode,
  ticketSummary,
  bookingGate,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  // 「もう1件予約する」で、申込み画面を開いているあいだ(予約を持っているのに、申込み画面を出す)
  const [adding, setAdding] = useState(false);
  const canAddOrder = orders.length > 0 && orders.length < maxOrders;
  // サーバーと確認できていないあいだに押したとき(上限をサーバーが見るので、確認できるまで追加できない)
  const [addBlocked, setAddBlocked] = useState(false);
  React.useEffect(() => setAddBlocked(false), [orderLimit, activeOrder?.orderId]);
  // 予約カードの番線(ダイヤに無ければ、出さない)
  const [platform, setPlatform] = useState<{ orderId: string; value?: string }>();
  React.useEffect(() => {
    if (!activeOrder) return;
    let alive = true;
    resolveOrder(activeOrder)
      .then((r) => {
        if (alive) setPlatform({ orderId: activeOrder.orderId, value: r?.platform });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [activeOrder?.orderId, activeOrder?.trainName, activeOrder?.boardingStation, activeOrder?.destinationStation]);
  React.useEffect(() => {
    if (!activeOrder) setAdding(false);
  }, [activeOrder]);
  // N-POINT で払うか / ポイントを引いているあいだ / うまくいかなかったときの理由
  const [usePoints, setUsePoints] = useState(false);
  const [pointsAmount, setPointsAmount] = useState(0); // 使うポイント(1pt=1円)
  const [spending, setSpending] = useState(false);
  const [spendError, setSpendError] = useState<string | null>(null);
  // サーバーに断られたとき(席が埋まっていた・ほかの予約がある)。席が埋まっていたときは、その席(号車ごと)を、選べなくする
  const [refusal, setRefusal] = useState<RuleRefusal | null>(null);
  const [takenSeats, setTakenSeats] = useState<Record<number, string[]>>({});
  const canUsePoints = !!onSpendPoints && (pointBalance ?? 0) > 0;
  // Express Train Selection in E-Quick Service
  const [expressType, setExpressType] = useState<ExpressKey>('ayami');

  // 高宮線の特急(すみかぜ)は、tkLine.ts のスイッチが入るまで、選べない
  const showSumikaze = visibleExpressKeys().includes('sumikaze');
  // 特急の切り替えの札(4つ並ぶときは、少し小さくして、1行に収める)
  const typeBtn = showSumikaze ? 'py-2 px-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer' : 'py-2 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer';
  // 駅の一覧・時刻・営業キロは、全駅ダイヤ(小分けJSON)から取る
  const expressConfig = EXPRESS_TYPES[expressType];
  const [diaTick, setDiaTick] = useState(0);
  const [diaError, setDiaError] = useState(false);
  const [diaRetry, setDiaRetry] = useState(0);
  // 直通の特急(公開後の特急めぐり)は、2つの路線をつないだデータ(東京〜日立)
  const lineData = getCachedExpressData(expressType);

  React.useEffect(() => {
    if (getCachedExpressData(expressType)) {
      setDiaError(false);
      return;
    }
    let alive = true;
    setDiaError(false);
    loadExpressData(expressType)
      .then(() => {
        if (alive) setDiaTick((t) => t + 1);
      })
      .catch(() => {
        if (alive) setDiaError(true);
      });
    return () => {
      alive = false;
    };
  }, [expressType, diaRetry]);

  const stripEki = (name: string) => name.replace(/駅$/, '');

  // Form State for new booking when not reserved
  const [boardingStation, setBoardingStation] = useState('東京駅');
  const [destinationStation, setDestinationStation] = useState('大宮駅');
  const [selectedTrainCode, setSelectedTrainCode] = useState<string>('');

  // 特急の詳細から開かれたとき: 特急の種類・乗る駅・降りる駅・列車を、その列車に合わせる
  React.useEffect(() => {
    if (!preset) return;
    setExpressType(preset.expressType);
    setSeatType(preset.expressType === 'meguri' ? 'megu' : 'reserved');
    if (preset.boarding && preset.destination) {
      setBoardingStation(`${preset.boarding}駅`);
      setDestinationStation(`${preset.destination}駅`);
    }
    setSelectedTrainCode(preset.trainCode);
  }, [preset?.key]);

  // 駅の選択肢(ダイヤの読み込み前は、いまの選択だけ)
  const currentStationList: string[] = lineData
    ? getExpressStations(lineData, expressConfig.typeName).map((n) => `${n}駅`)
    : [boardingStation, destinationStation];
  const [seatType, setSeatType] = useState<'standard' | 'reserved' | 'green' | 'premium' | 'megu' | 'special'>('reserved');
  // 席の数(=人数。公開後だけ複数)。指定席は座席選択で選んだ席の数、自由席は人数のボタンで決める。運賃・特急料金・クーポン割引は、この人数ぶん
  const [seatCount, setSeatCount] = useState(1);
  const maxSeats = isLaunched() ? MAX_SEATS : 1;
  React.useEffect(() => setSeatCount(1), [seatType]);

  // Coupon Code State
  const [couponInput, setCouponInput] = useState('');
  const [couponOpen, setCouponOpen] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; label: string; type?: 'ayami300' } | null>(null);
  const [couponMessage, setCouponMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // 端末（localStorage）の使用済みクーポンリスト取得
  const getUsedCoupons = (): string[] => {
    try {
      const stored = localStorage.getItem('kanzaki_used_coupons');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  };

  // 端末（localStorage）に使用済みクーポンを追加記録
  const recordCouponUsage = (code: string) => {
    try {
      const compact = code.replace(/\s+/g, '').toUpperCase();
      const current = getUsedCoupons();
      if (!current.includes(compact)) {
        current.push(compact);
        localStorage.setItem('kanzaki_used_coupons', JSON.stringify(current));
        onCouponUsed?.(compact);
      }
    } catch (e) {
      console.error('Failed to save used coupon:', e);
    }
  };

  const handleApplyCoupon = () => {
    const raw = couponInput.trim();
    if (!raw) return;

    // 全角スペース半角化・スペース詰めの正規化コード判定
    const normalized = raw.replace(/　/g, ' ').replace(/\s+/g, ' ').toUpperCase();
    const compactCode = normalized.replace(/\s+/g, '');

    // 別名コードも含め、まずクーポン本体(正規コード)を特定する
    let coupon: { code: string; label: string; type: 'ayami300'; successText: string } | null = null;
    if (compactCode === 'AYAMI300') {
      coupon = { code: 'AYAMI 300', label: '特急あやみ 普通指定席 300円引き', type: 'ayami300', successText: 'クーポンを適用しました。' };
    }

    if (!coupon) {
      setCouponMessage({ type: 'error', text: '無効なクーポンコードです。' });
      return;
    }

    // 使用済み判定は正規コードで行う(別名コードでの再利用を防ぐ)
    const usedList = getUsedCoupons();
    if (usedList.includes(coupon.code.replace(/\s+/g, '').toUpperCase())) {
      setCouponMessage({
        type: 'error',
        text: 'このクーポンコードは既に使用済みのためご利用いただけません。',
      });
      return;
    }

    setAppliedCoupon({ code: coupon.code, label: coupon.label, type: coupon.type });
    setCouponMessage({ type: 'success', text: coupon.successText });
    setCouponInput('');
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponMessage(null);
  };

  // 乗車駅・降車駅から、乗れる特急を求める
  const bIndex = currentStationList.indexOf(boardingStation);
  const trips: ExpressTrip[] = lineData
    ? findExpressTrips(lineData, expressConfig.typeName, stripEki(boardingStation), stripEki(destinationStation))
    : [];

  // Train Switcher Effect
  const handleExpressTypeChange = (type: ExpressKey) => {
    setExpressType(type);
    if (type === 'ayami') {
      setBoardingStation('東京駅');
      setDestinationStation('大宮駅');
      setSeatType('reserved');
    } else if (type === 'nliner') {
      setBoardingStation('東京駅');
      setDestinationStation('横浜駅');
      setSeatType('reserved'); // Nライナーは普通指定席のみ
    } else if (type === 'sumikaze') {
      setBoardingStation('大宮駅');
      setDestinationStation('高根沢駅');
      setSeatType('reserved'); // すみかぜは、普通車指定席・特別車の2つ(自由席は、ない)
    } else {
      setBoardingStation(isLaunched() ? '東京駅' : '松戸駅'); // 公開後は、東京〜日立で通しの特急めぐり
      setDestinationStation('日立駅');
      setSeatType('megu');
    }
    setSelectedTrainCode('');
  };

  // 乗車駅変更時の自動補正
  const handleBoardingStationChange = (newBoarding: string) => {
    setBoardingStation(newBoarding);
    const bIdx = currentStationList.indexOf(newBoarding);
    if (bIdx !== -1) {
      const nextAvailable = currentStationList.filter((s, idx) => idx !== bIdx);
      if (nextAvailable.length > 0 && (!destinationStation || destinationStation === newBoarding)) {
        setDestinationStation(nextAvailable[0]);
      }
    }
  };

  // 降車駅の選択肢を取得
  const destinationOptions = currentStationList.filter((s, idx) => idx !== bIndex);

  // 現在時刻(HH:mm)に基づく運休・終了判定
  const [nowDate, setNowDate] = React.useState<Date>(new Date());

  React.useEffect(() => {
    const timer = setInterval(() => setNowDate(new Date()), 10000);
    return () => clearInterval(timer);
  }, []);

  const currentMinutesFromMidnight = nowDate.getHours() * 60 + nowDate.getMinutes();

  // 列車が発車5分前または過去（予約不可）かどうかの判定
  const isTrainEnded = (timeStr: string) => trainEnded(timeStr, currentMinutesFromMidnight);

  const availableTrains = trips;

  // 過去になっていない（予約可能）列車の中で最も早いものを初期選択
  React.useEffect(() => {
    // 選択中の列車がまだ予約可能なら、ユーザーの選択を維持する
    const selected = availableTrains.find((t) => t.code === selectedTrainCode);
    if (selected && !isTrainEnded(selected.depTime)) return;

    const activeValidTrain = availableTrains.find((t) => !isTrainEnded(t.depTime));
    if (activeValidTrain) {
      setSelectedTrainCode(activeValidTrain.code);
    } else if (availableTrains.length > 0) {
      setSelectedTrainCode(availableTrains[0].code);
    } else {
      setSelectedTrainCode('');
    }
  }, [expressType, boardingStation, destinationStation, diaTick, currentMinutesFromMidnight]);

  // 欄に見える列車と、判定に使う列車は、同じもの(選ばれた列車が予約できないときは、予約できる最初の列車)
  const currentTrainInfo: ExpressTrip | undefined = pickCurrentTrip(availableTrains, selectedTrainCode, currentMinutesFromMidnight);
  const isCurrentTrainEnded = currentTrainInfo ? isTrainEnded(currentTrainInfo.depTime) : true;
  const isAllTrainsEnded = availableTrains.every((t) => isTrainEnded(t.depTime));

  // Seat Selection Modal State
  const [isSeatSelectionModalOpen, setIsSeatSelectionModalOpen] = useState(false);

  // Success Notification Modal State
  const [showBookingSuccessModal, setShowBookingSuccessModal] = useState(false);

  // Safety Confirmation Modal State
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  useBackClose(isCancelModalOpen, () => setIsCancelModalOpen(false));
  const [showCancelSuccessNotice, setShowCancelSuccessNotice] = useState(false);

  // Execute Cancellation Action
  const handleExecuteCancellation = () => {
    setIsCancelModalOpen(false);
    onCancelOrder();
    setShowCancelSuccessNotice(true);
    setTimeout(() => setShowCancelSuccessNotice(false), 6000);
  };

  // 出発・到着時刻(HH:mm)から乗車時間(分)を求める(日またぎにも対応)

  // 乗車区間の営業キロ(ダイヤの駅間距離から)
  const calculateDistance = (start: string, end: string) =>
    lineData ? getTripDistanceKm(lineData, stripEki(start), stripEki(end)) : 0;

  // 座席料金・普通運賃計算ヘルパー
  const calculateTicketPrice = (count: number = seatCount) => {
    const dist = calculateDistance(boardingStation, destinationStation);
    const baseFare = calculateFare(dist);

    // 乗車運賃（※IC割引は廃止）
    let initialFare = dist > 0 ? baseFare : 0;
    let fareDiscount = 0;

    let baseExpressFee = 1150;
    if (expressType === 'ayami') {
      if (seatType === 'standard') baseExpressFee = 750; // 自由席
      else if (seatType === 'reserved') baseExpressFee = 1150; // 普通車指定席
      else if (seatType === 'green') baseExpressFee = 2200; // あやみ+
    } else if (expressType === 'nliner') {
      baseExpressFee = 1250; // 普通指定席のみ
    } else if (expressType === 'sumikaze') {
      baseExpressFee = sumikazeFee(seatType); // 普通車指定席 / 特別車(全区間一律)
    } else {
      if (seatType === 'megu') baseExpressFee = 2050; // めぐシート
      else baseExpressFee = 1250; // 普通指定席
    }

    // クーポン割引判定
    let expressDiscount = 0;
    if (appliedCoupon) {
      const compactCode = appliedCoupon.code.replace(/\s+/g, '').toUpperCase();
      if (compactCode === 'AYAMI300' || appliedCoupon.type === 'ayami300') {
        if (expressType === 'ayami' && seatType === 'reserved') {
          expressDiscount = 300;
        }
      }
    }

    const fare = Math.max(0, initialFare - fareDiscount);
    const expressFee = Math.max(0, baseExpressFee - expressDiscount);

    return {
      dist: Math.round(dist * 10) / 10,
      baseFare,
      initialFare,
      fareDiscount,
      fare,
      baseExpressFee,
      expressDiscount,
      expressFee,
      count,
      total: (fare + expressFee) * count, // 運賃・特急料金・クーポン割引は、人数ぶん
    };
  };

  // 席の数(人数)を変える。N-POINTを上限まで使う設定のときは、新しい合計に合わせる
  const changeSeatCount = (n: number) => {
    if (usePoints && canUsePoints && pointsAmount >= Math.min(pointBalance ?? 0, calculateTicketPrice(seatCount).total)) {
      setPointsAmount(Math.min(pointBalance ?? 0, calculateTicketPrice(n).total));
    }
    setSeatCount(n);
  };

  // Open Seat Selection Modal or Direct Booking for Unreserved Seat
  const handleBookingClick = () => {
    if (isCurrentTrainEnded || isAllTrainsEnded) {
      return;
    }
    if (!isLoggedIn && onRequireLogin) {
      onRequireLogin('特急券の予約・座席指定を確定するには、NIZAKI IDログインが必要です。', () => {
        if (seatType === 'standard') {
          handleConfirmSeatSelection({
            carNo: 7,
            seatNo: freeSeatNo(seatCount),
            isSpecialCar: false,
            specialCarFee: 0,
          });
        } else {
          setIsSeatSelectionModalOpen(true);
        }
      });
      return;
    }
    // 自由席は座席選択モーダルを開かずにそのまま予約（7号車 自由席）
    if (seatType === 'standard') {
      handleConfirmSeatSelection({
        carNo: 7,
        seatNo: freeSeatNo(seatCount),
        isSpecialCar: false,
        specialCarFee: 0,
      });
    } else {
      setIsSeatSelectionModalOpen(true);
    }
  };

  // Confirm Seat Selection Handler
  const handleConfirmSeatSelection = async ({
    carNo,
    seatNo,
    isSpecialCar,
    specialCarFee,
  }: {
    carNo: number;
    seatNo: string;
    isSpecialCar: boolean;
    specialCarFee: number;
  }) => {
    if (isCurrentTrainEnded || isAllTrainsEnded || !currentTrainInfo || spending) {
      return;
    }

    const items: { item: EquipItem; quantity: number }[] = [];
    const prices = calculateTicketPrice(Math.min(seatCountOf(seatNo), maxSeats));
    const arrivalTime = currentTrainInfo.arrTime;
    const trainName = currentTrainInfo.trainName;

    const finalTotalPrice = prices.total + (isSpecialCar ? specialCarFee : 0);
    const orderId = newOrderId(); // 他の予約と重ならない番号(以前の EQ-5桁 の番号も、そのまま使える)

    const reservedDate = getLocalDateString();
    // 同じ日・同じ列車の予約が、端末にあれば、送る前に止める(ポイントも引かない)
    if (hasSameTrainOrder(orders, trainName, reservedDate)) {
      setRefusal({ code: 'same_train', message: RULE_MESSAGES.same_train });
      return;
    }

    // サーバーが規則を見る会員は、ポイントを引く前に、ほかの予約がないか確かめる(あれば、ポイントを引かずに、断る)
    const pointsUsed = usePoints && canUsePoints && onSpendPoints ? Math.min(pointsAmount, pointBalance ?? 0, finalTotalPrice) : 0;
    if (bookingGate || pointsUsed > 0) setSpending(true);
    setSpendError(null);
    try {
      if (bookingGate) {
        const refused = await bookingGate.precheck({ trainName, reservedDate });
        if (refused) {
          setRefusal(refused);
          return;
        }
      }

      // N-POINT で払うときは、予約を確定する前に、サーバーでポイントを引く(引けなければ、予約しない)
      if (pointsUsed > 0 && onSpendPoints) {
        const r = await onSpendPoints(orderId, pointsUsed, `${trainName} 特急券・座席のお支払い`);
        if (!r.ok) {
          setSpendError(r.message || 'N-POINTを使えませんでした。もう一度お試しください。');
          return;
        }
      }

      const newOrder: ActiveOrder = {
        orderId,
        trainName,
        carNo,
        seatNo,
        seatType,
        boardingStation,
        destinationStation,
        departureTime: currentTrainInfo.depTime,
        arrivalTime,
        reservedDate,
        items,
        totalPrice: finalTotalPrice - pointsUsed,
        ...(pointsUsed > 0 ? { pointsUsed } : {}),
        status: 'confirmed',
        estimatedDeliveryTime: `${boardingStation.replace('駅', '')}駅発車後 5分頃`,
        deliveryStation: boardingStation,
      };

      // 確定の前に、サーバーへ送る。席が埋まっていた・ほかの予約があるときは、断られる
      if (bookingGate) {
        const refused = await bookingGate.submit(newOrder);
        if (refused) {
          if (refused.code === 'seat_taken') {
            setTakenSeats((prev) => ({ ...prev, [carNo]: [...new Set([...(prev[carNo] ?? []), ...seatNo.split(',').map((x) => x.trim())])] }));
          }
          setRefusal(refused);
          return;
        }
      }

      // クーポンが実際に割引として使われた場合のみ、端末で使用済みとして記録(割引がなければ消費しない)
      if (appliedCoupon) {
        if (prices.fareDiscount > 0 || prices.expressDiscount > 0) {
          recordCouponUsage(appliedCoupon.code);
        }
        setAppliedCoupon(null);
      }

      setUsePoints(false);
      setSeatCount(1);
      setTakenSeats({});
      onConfirmOrder(newOrder);
      setAdding(false);
      setShowBookingSuccessModal(true);
      trackEvent('reservation_complete');
    } finally {
      setSpending(false);
    }
  };

  // 公開後の予約カードの右上の札(席種の名前。利用済みのときは、利用の状態)
  const ribbon = reservationRibbon(activeOrder?.seatType, ticketSummary);

  return (
    <div className="space-y-4 text-[#221C35] max-w-md mx-auto p-4 pb-20 animate-fadeIn">
      {/* Title Header */}
      {/* 公開後は、上の切り替えに「特急券・座席」とあるので、見出しも「予約済み」の札も出さない(状態は、カードの右上の札に出す) */}
      {!isLaunched() && (
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-[#221C35] flex items-center gap-2">
            <Ticket className="w-5 h-5 text-[#5B21B6]" />
            <span>特急券・座席指定予約</span>
          </h2>
          {activeOrder && (
            <span className="text-[11px] font-bold bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full flex items-center gap-1 border border-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>予約済み</span>
            </span>
          )}
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          1. 予約済みの場合の表示 (出発時刻 & デリバリー予定の弁当表示欄)
         ───────────────────────────────────────────────────────────── */}
      {activeOrder && !adding ? (
        <div className="space-y-3.5">
          {onSelectOrder && <OrderPicker orders={orders} selectedId={activeOrder.orderId} onSelect={onSelectOrder} />}
          {/* 予約カード: 列車と席種 → 時刻と区間 → 番線・座席 → (注文した品) → お支払い合計 → ボタン */}
          <div className="bg-white rounded-2xl overflow-hidden shadow-xs border border-[#5B21B6]/30">
            <div className="bg-[#2E1A5E] text-white px-5 py-3.5 flex items-center justify-between gap-3">
              <h3 className="min-w-0 text-lg font-black">{activeOrder.trainName}</h3>
              {isLaunched() && ribbon.used ? (
                // 利用済み(一部だけのときは「一部利用済み」)は、白い札で、席種の名前の代わりに出す
                <span className="shrink-0 bg-white text-[#3F3A4D] text-xs font-black px-2.5 py-1 rounded-lg flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" strokeWidth={3} />
                  <span>{ribbon.text}</span>
                </span>
              ) : (
                <span className="shrink-0 text-xs font-bold">{getSeatClassLabel(activeOrder.seatType)}</span>
              )}
            </div>

            <div className="p-5 space-y-4">
              {isNewYearTrain(activeOrder.trainName) && <p className="text-sm font-black text-[#5B21B6]">{NEW_YEAR_DATE_LABEL}</p>}
              <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3">
                <span className="text-3xl font-black tabular-nums">{activeOrder.departureTime || '—'}</span>
                <span className="flex items-center gap-2 text-[11px] font-bold text-[#6B6380]">
                  <span className="h-px flex-1 bg-[#C4BCD8]" />
                  {rideMinutes(activeOrder.departureTime, activeOrder.arrivalTime) !== undefined && (
                    <>
                      <span className="shrink-0">{rideMinutes(activeOrder.departureTime, activeOrder.arrivalTime)}分</span>
                      <span className="h-px flex-1 bg-[#C4BCD8]" />
                    </>
                  )}
                </span>
                <span className="text-3xl font-black tabular-nums">{activeOrder.arrivalTime || '—'}</span>
                <span className="col-span-3 mt-0.5 flex justify-between gap-3 text-sm font-bold">
                  <span className="min-w-0">{stripEki(activeOrder.boardingStation || activeOrder.deliveryStation || '—')}</span>
                  <span className="min-w-0 text-right">{stripEki(activeOrder.destinationStation || '—')}</span>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm font-bold">
                {platform?.orderId === activeOrder.orderId && platform.value && <span className="shrink-0">{platform.value}番線</span>}
                {hasSeatList(activeOrder.seatNo) ? (
                  <span className="flex min-w-0 items-start gap-2">
                    <span className="shrink-0">{activeOrder.carNo}号車</span>
                    <SeatList seatNo={activeOrder.seatNo} />
                  </span>
                ) : (
                  <span className="min-w-0 break-words">
                    {activeOrder.carNo}号車 {formatSeats(activeOrder.seatNo)}
                  </span>
                )}
                {untilDeparture(activeOrder, nowDate.getTime()) && (
                  <span className="ml-auto shrink-0 text-[#5B21B6] font-black">{untilDeparture(activeOrder, nowDate.getTime())}</span>
                )}
              </div>

              <div className="border-t border-[#E6E2EE] pt-3 space-y-2">
                {/* 注文した品(めぐシートで、注文があるときだけ)。複数席は、どの席に何を届けるか */}
                {canUseDelivery(activeOrder.seatType, activeOrder.trainName) && activeOrder.items && activeOrder.items.length > 0 && (
                  <div className="space-y-1 pb-1">
                    {hasSeatList(activeOrder.seatNo) ? (
                      <DeliverySeatList order={activeOrder} />
                    ) : (
                      activeOrder.items.map(({ item, quantity }) => (
                        <div key={item.id} className="flex items-baseline justify-between gap-3 text-xs">
                          <span className="min-w-0 font-bold text-[#221C35]">{item.name} ×{quantity}</span>
                          <span className="shrink-0 text-[#6B6380] tabular-nums">¥{(item.price * quantity).toLocaleString()}</span>
                        </div>
                      ))
                    )}
                    <div className="text-[11px] text-[#6B6380]">{(activeOrder.estimatedDeliveryTime || '').replace(/\s+/g, '')}お届け</div>
                  </div>
                )}

                {/* お支払い合計(N-POINT で払った分も含めた総額) */}
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-[#6B6380] font-medium">お支払い合計</span>
                  <span className="text-lg font-black text-[#221C35] tabular-nums">¥{orderPaidTotal(activeOrder).toLocaleString()}</span>
                </div>
              </div>

              <div className="space-y-2">
                {(onOpenQRCode || canUseDelivery(activeOrder.seatType, activeOrder.trainName)) && (
                  <div className={`grid gap-2 ${onOpenQRCode && canUseDelivery(activeOrder.seatType, activeOrder.trainName) ? 'grid-cols-2' : 'grid-cols-1'}`}>
                    {onOpenQRCode && (
                      <button
                        type="button"
                        onClick={onOpenQRCode}
                        className="py-3.5 rounded-xl bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-sm font-black transition-all flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer"
                      >
                        <QrCode className="w-5 h-5" />
                        <span>QR乗車券</span>
                      </button>
                    )}
                    {canUseDelivery(activeOrder.seatType, activeOrder.trainName) && (
                      <button
                        type="button"
                        onClick={onOpenDeliveryCatalog}
                        className="py-3.5 rounded-xl bg-[#EFE8FA] hover:bg-[#E0D5F5] text-[#5B21B6] border border-[#DDD6FE] text-sm font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <UtensilsCrossed className="w-4 h-4" />
                        <span>お弁当を注文</span>
                      </button>
                    )}
                  </div>
                )}
                {isNewYearTrain(activeOrder.trainName) && <NewYearStampQrButton />}
                {canAddOrder && (
                  <button
                    type="button"
                    onClick={() => (orders.length < orderLimit ? setAdding(true) : setAddBlocked(true))}
                    className="w-full py-3 rounded-xl border border-[#DDD6FE] bg-white hover:bg-[#F9F8FD] text-[#5B21B6] text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>もう1件予約する</span>
                  </button>
                )}
                {canAddOrder && addBlocked && orders.length >= orderLimit && (
                  <p className="text-center text-[11px] font-bold text-rose-700" role="alert">
                    {serverChecking ? '確認中です。少し待ってから押してください。' : 'サーバーと確認できず、追加できません。'}
                  </p>
                )}
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(activeOrder.orderId);
                      setCopiedCode(true);
                      setTimeout(() => setCopiedCode(false), 2000);
                    }}
                    className="min-w-0 py-1.5 text-[11px] text-[#6B6380] cursor-pointer flex items-center gap-1.5"
                    title="タップでコピーしてLINEに送信"
                  >
                    <span className="font-mono font-bold truncate">{activeOrder.orderId}</span>
                    {copiedCode ? <Check className="w-3 h-3 shrink-0 text-emerald-600" /> : <span className="shrink-0 text-[10px] underline">コピー</span>}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCancelModalOpen(true)}
                    className="shrink-0 py-1.5 px-2 -mr-2 text-[11px] font-bold text-rose-700 underline cursor-pointer"
                  >
                    キャンセル
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* 未予約フォーム */
        <div className="space-y-4">
          {adding && (
            <button type="button" onClick={() => setAdding(false)} className="text-xs font-bold text-[#5B21B6] flex items-center gap-1 cursor-pointer">
              <ChevronLeft className="w-4 h-4" />
              <span>予約にもどる</span>
            </button>
          )}
          {/* Success Banner Notice after Cancellation */}
          {showCancelSuccessNotice && (
            <div className="bg-amber-50 border border-amber-300 text-amber-950 p-3.5 rounded-2xl flex items-center gap-2.5 animate-fadeIn shadow-xs">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <div className="text-xs font-medium">
                <span className="font-bold text-amber-950 block">予約のキャンセル処理が完了しました</span>
                <span>自己都合キャンセルのため返金はありません。規定により違約金（料金の1.5倍＋各種手数料）が請求されます。</span>
              </div>
            </div>
          )}

          {/* Ticketless Booking Card - Minimal Clean */}
          <div className="bg-white rounded-2xl p-4 shadow-2xs border border-[#E6E2EE] space-y-3.5">
            {/* Train Type Selection */}
            <div className={`grid ${showSumikaze ? 'grid-cols-4' : 'grid-cols-3'} gap-1 p-1 bg-[#F4F3F8] rounded-xl`}>
              <button
                type="button"
                onClick={() => handleExpressTypeChange('ayami')}
                className={`${typeBtn} ${
                  expressType === 'ayami'
                    ? 'bg-[#5B21B6] text-white shadow-2xs'
                    : 'text-[#6B6380] hover:text-[#221C35]'
                }`}
              >
                特急あやみ
              </button>

              <button
                type="button"
                onClick={() => handleExpressTypeChange('nliner')}
                className={`${typeBtn} ${
                  expressType === 'nliner'
                    ? 'bg-[#5B21B6] text-white shadow-2xs'
                    : 'text-[#6B6380] hover:text-[#221C35]'
                }`}
              >
                Nライナー
              </button>

              <button
                type="button"
                onClick={() => handleExpressTypeChange('meguri')}
                className={`${typeBtn} ${
                  expressType === 'meguri'
                    ? 'bg-[#5B21B6] text-white shadow-2xs'
                    : 'text-[#6B6380] hover:text-[#221C35]'
                }`}
              >
                特急めぐり
              </button>

              {showSumikaze && (
                <button
                  type="button"
                  onClick={() => handleExpressTypeChange('sumikaze')}
                  className={`${typeBtn} ${
                    expressType === 'sumikaze'
                      ? 'bg-[#5B21B6] text-white shadow-2xs'
                      : 'text-[#6B6380] hover:text-[#221C35]'
                  }`}
                >
                  すみかぜ
                </button>
              )}
            </div>

            {/* Boarding & Destination Selectors */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 rounded-xl bg-[#F4F3F8] border border-[#E6E2EE]">
                <div className="text-[10px] text-[#6B6380] font-medium">乗車駅</div>
                <select
                  value={boardingStation}
                  onChange={(e) => handleBoardingStationChange(e.target.value)}
                  className="font-bold text-[#221C35] bg-transparent w-full mt-0.5 focus:outline-none cursor-pointer text-xs"
                >
                  {currentStationList.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div className="p-2.5 rounded-xl bg-[#F4F3F8] border border-[#E6E2EE]">
                <div className="text-[10px] text-[#6B6380] font-medium">降車駅</div>
                <select
                  value={destinationStation}
                  onChange={(e) => setDestinationStation(e.target.value)}
                  className="font-bold text-[#221C35] bg-transparent w-full mt-0.5 focus:outline-none cursor-pointer text-xs"
                >
                  {destinationOptions.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Departure Train Selection */}
            <div>
              <div className="flex items-center justify-between text-[10px] text-[#6B6380] font-medium mb-1">
                <span>乗車列車</span>
                {currentTrainInfo && (
                  <span className="text-[10px] font-bold text-[#5B21B6] bg-[#EFE8FA] px-2 py-0.5 rounded border border-[#DDD6FE]">
                    {currentTrainInfo.directionLabel}列車
                  </span>
                )}
              </div>
              <select
                value={currentTrainInfo && !isCurrentTrainEnded ? currentTrainInfo.code : ''}
                onChange={(e) => setSelectedTrainCode(e.target.value)}
                className="w-full bg-[#F4F3F8] border border-[#E6E2EE] rounded-xl px-3 py-2 text-xs font-bold text-[#221C35] cursor-pointer focus:outline-none"
              >
                {availableTrains.every((tr) => isTrainEnded(tr.depTime)) && (
                  <option value="">
                    {diaError
                      ? '時刻表を読み込めませんでした'
                      : !lineData
                      ? '時刻表を読み込み中…'
                      : availableTrains.length === 0
                      ? '該当する列車がありません'
                      : '本日の予約受付は終了しました'}
                  </option>
                )}
                {/* 発車5分前を過ぎた列車は一覧に出さない(特急の本数が多いため) */}
                {availableTrains
                  .filter((tr) => !isTrainEnded(tr.depTime))
                  .map((tr) => (
                    <option key={tr.code} value={tr.code}>
                      {tr.trainName} ({tr.depTime}発 → {tr.arrTime}着)
                    </option>
                  ))}
              </select>
            </div>

            {/* Seat Type Selection */}
            <div>
              <div className="text-[10px] text-[#6B6380] font-medium mb-1">座席種別</div>

              {expressType === 'ayami' && (
                <div className="grid grid-cols-3 gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setSeatType('standard')}
                    className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                      seatType === 'standard'
                        ? 'bg-[#F4F3F8] border-[#5B21B6] font-bold text-[#5B21B6]'
                        : 'bg-white border-[#E6E2EE] text-[#221C35]'
                    }`}
                  >
                    <div>自由席</div>
                    <div className="text-xs font-mono mt-0.5">¥750</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSeatType('reserved')}
                    className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                      seatType === 'reserved'
                        ? 'bg-[#F4F3F8] border-[#5B21B6] font-bold text-[#5B21B6]'
                        : 'bg-white border-[#E6E2EE] text-[#221C35]'
                    }`}
                  >
                    <div>普通指定席</div>
                    <div className="text-xs font-mono mt-0.5">¥1,150</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSeatType('green')}
                    className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                      seatType === 'green'
                        ? 'bg-[#F4F3F8] border-[#5B21B6] font-bold text-[#5B21B6]'
                        : 'bg-white border-[#E6E2EE] text-[#221C35]'
                    }`}
                  >
                    <div>あやみ+</div>
                    <div className="text-xs font-mono mt-0.5">¥2,200</div>
                  </button>
                </div>
              )}

              {expressType === 'nliner' && (
                <div className="text-xs">
                  <div className="p-2.5 rounded-xl border border-[#5B21B6] bg-[#F4F3F8] text-center font-bold text-[#5B21B6]">
                    <div>普通指定席 (固定)</div>
                    <div className="text-xs font-mono mt-0.5">¥1,250</div>
                  </div>
                </div>
              )}

              {expressType === 'sumikaze' && (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSeatType('reserved')}
                    className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                      seatType === 'reserved'
                        ? 'bg-[#F4F3F8] border-[#5B21B6] font-bold text-[#5B21B6]'
                        : 'bg-white border-[#E6E2EE] text-[#221C35]'
                    }`}
                  >
                    <div>普通指定席</div>
                    <div className="text-xs font-mono mt-0.5">¥{SUMIKAZE.fees.reserved.toLocaleString()}</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSeatType('special')}
                    className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                      seatType === 'special'
                        ? 'bg-[#F4F3F8] border-[#5B21B6] font-bold text-[#5B21B6]'
                        : 'bg-white border-[#E6E2EE] text-[#221C35]'
                    }`}
                  >
                    <div>特別車</div>
                    <div className="text-xs font-mono mt-0.5">¥{SUMIKAZE.fees.special.toLocaleString()}</div>
                  </button>
                </div>
              )}

              {expressType === 'meguri' && (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSeatType('reserved')}
                    className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                      seatType === 'reserved'
                        ? 'bg-[#F4F3F8] border-[#5B21B6] font-bold text-[#5B21B6]'
                        : 'bg-white border-[#E6E2EE] text-[#221C35]'
                    }`}
                  >
                    <div>普通指定席</div>
                    <div className="text-xs font-mono mt-0.5">¥1,250</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSeatType('megu')}
                    className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                      seatType === 'megu'
                        ? 'bg-[#F4F3F8] border-[#5B21B6] font-bold text-[#5B21B6]'
                        : 'bg-white border-[#E6E2EE] text-[#221C35]'
                    }`}
                  >
                    <div>めぐシート</div>
                    <div className="text-xs font-mono mt-0.5">¥2,050</div>
                  </button>
                </div>
              )}
            </div>

            {/* 自由席の人数(公開後。指定席は、座席選択で選んだ席の数が人数になる) */}
            {isLaunched() && seatType === 'standard' && (
              <div className="flex items-center justify-end gap-2">
                <span className="text-xs font-bold text-[#6B6380]">人数</span>
                <button
                  type="button"
                  aria-label="人数を減らす"
                  disabled={seatCount <= 1}
                  onClick={() => changeSeatCount(seatCount - 1)}
                  className="w-7 h-7 rounded-lg bg-white border border-[#D1C9E3] text-[#5B21B6] font-black disabled:opacity-40 cursor-pointer"
                >
                  −
                </button>
                <span className="w-5 text-center text-sm font-black font-mono text-[#221C35]">{seatCount}</span>
                <button
                  type="button"
                  aria-label="人数を増やす"
                  disabled={seatCount >= maxSeats}
                  onClick={() => changeSeatCount(seatCount + 1)}
                  className="w-7 h-7 rounded-lg bg-white border border-[#D1C9E3] text-[#5B21B6] font-black disabled:opacity-40 cursor-pointer"
                >
                  +
                </button>
              </div>
            )}

            {/* クーポン: ふだんは折りたたむ。適用中か、開いたときだけ入力欄・内容を出す */}
            {!appliedCoupon && !couponOpen ? (
              <div className="pt-2 border-t border-[#E6E2EE]">
                <button
                  type="button"
                  onClick={() => setCouponOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#5B21B6] cursor-pointer"
                >
                  <Tag className="w-3.5 h-3.5" />
                  <span>クーポンを使う</span>
                </button>
              </div>
            ) : (
              <div className="pt-2 border-t border-[#E6E2EE] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-[#6B6380] font-medium flex items-center gap-1">
                    <Tag className="w-3 h-3 text-[#5B21B6]" />
                    <span>クーポンコード</span>
                  </span>
                  {appliedCoupon && (
                    <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                      適用中
                    </span>
                  )}
                </div>

                {appliedCoupon ? (
                  <div className="bg-emerald-50/80 border border-emerald-200 p-2.5 rounded-xl flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-black text-emerald-900 flex items-center gap-1">
                        <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>{appliedCoupon.code}</span>
                      </div>
                      <div className="text-[10px] text-emerald-700 font-medium mt-0.5">
                        {appliedCoupon.label}
                        {appliedCoupon.code.includes('AYAMI') && (
                          expressType === 'ayami' && seatType === 'reserved' ? (
                            <span className="font-bold ml-1 text-emerald-800">(特急料金 1,150円 → 850円)</span>
                          ) : (
                            <span className="font-bold ml-1 text-amber-700 block mt-0.5">
                              ※「特急あやみ 普通指定席」選択時に300円引き適用
                            </span>
                          )
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleRemoveCoupon}
                      className="p-1 rounded-lg text-emerald-700 hover:bg-emerald-100 transition-all cursor-pointer text-xs font-bold shrink-0"
                      title="クーポン解除"
                    >
                      解除
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={couponInput}
                        onChange={(e) => {
                          setCouponInput(e.target.value);
                          if (couponMessage) setCouponMessage(null);
                        }}
                        placeholder="クーポンコードを入力"
                        className="flex-1 bg-[#F4F3F8] border border-[#E6E2EE] rounded-xl px-3 py-1.5 text-xs font-mono font-medium text-[#221C35] focus:outline-none focus:border-[#5B21B6] placeholder:text-gray-400"
                      />
                      <button
                        type="button"
                        onClick={handleApplyCoupon}
                        className="bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-bold px-3 py-1.5 rounded-xl transition-all cursor-pointer shrink-0 shadow-2xs"
                      >
                        適用
                      </button>
                    </div>
                    {couponMessage && (
                      <div
                        className={`text-[10px] font-bold px-1 ${
                          couponMessage.type === 'success' ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {couponMessage.text}
                      </div>
                    )}
                  </div>
                )}
            
              </div>
            )}

            {/* Price Breakdown & Total Price */}
            {(() => {
              const priceInfo = calculateTicketPrice();
              const pointsMax = Math.min(pointBalance ?? 0, priceInfo.total);
              const pointsToUse = usePoints && canUsePoints ? Math.min(pointsAmount, pointsMax) : 0;
              return (
                <div className="pt-2 border-t border-[#E6E2EE] space-y-1">
                  {canUsePoints && (
                    <NPointPayRow
                      balance={pointBalance ?? 0}
                      max={pointsMax}
                      on={usePoints}
                      amount={pointsAmount}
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
                  <div className="flex items-center justify-between text-[11px] text-[#6B6380]">
                    <div className="flex items-center gap-1">
                      <span>運賃 + 特急料金{priceInfo.count > 1 && ` ×${priceInfo.count}`}</span>
                      {priceInfo.fare === 0 && priceInfo.initialFare > 0 && (
                        <span className="text-[11px] bg-[#EDE9FE] text-[#5B21B6] font-bold px-1.5 py-0.5 rounded">フリーパス</span>
                      )}
                      {(priceInfo.fareDiscount > 0 || priceInfo.expressDiscount > 0) && (
                        <span className="text-[11px] bg-[#EDE9FE] text-[#5B21B6] font-bold px-1.5 py-0.5 rounded">
                          クーポン -¥{((priceInfo.fareDiscount + priceInfo.expressDiscount) * priceInfo.count).toLocaleString()}
                        </span>
                      )}
                    </div>
                    <span className="font-mono font-bold text-[#221C35]">
                      ¥{((priceInfo.fare + priceInfo.expressFee) * priceInfo.count).toLocaleString()}
                    </span>
                  </div>
                  {pointsToUse > 0 && (
                    <div className="flex items-center justify-between text-[11px] text-[#6B6380]">
                      <span>N-POINT利用</span>
                      <span className="font-mono font-bold text-emerald-600">-¥{pointsToUse.toLocaleString()}</span>
                    </div>
                  )}
                  <div className="pt-1.5 border-t border-[#E6E2EE] flex items-center justify-between">
                    <span className="text-xs text-[#221C35] font-extrabold">お支払い合計</span>
                    <span className="text-xl font-black text-[#5B21B6] font-mono">
                      ¥{(priceInfo.total - pointsToUse).toLocaleString()}
                    </span>
                  </div>
                </div>
              );
            })()}

            {/* Warning if train is ended */}
            {diaError && (
              <div className="p-2.5 rounded-xl bg-rose-50 text-rose-700 text-xs text-center font-bold flex items-center justify-center gap-2">
                <span>時刻表を読み込めませんでした</span>
                <button
                  type="button"
                  onClick={() => setDiaRetry((n) => n + 1)}
                  className="px-2 py-0.5 rounded bg-[#5B21B6] text-white cursor-pointer"
                >
                  再読み込み
                </button>
              </div>
            )}
            {!diaError && lineData && availableTrains.length === 0 && (
              <div className="p-2.5 rounded-xl bg-amber-50 text-amber-800 text-xs text-center font-bold">
                この区間を走る特急は、ありません
              </div>
            )}
            {spendError && (
              <div className="p-2.5 rounded-xl bg-rose-50 text-rose-700 text-xs text-center font-bold" role="alert">
                {spendError}
              </div>
            )}
            {isCurrentTrainEnded && availableTrains.length > 0 && (
              <div className="p-2.5 rounded-xl bg-rose-50 text-rose-700 text-xs text-center font-bold">
                発車5分前を過ぎたため予約できません
              </div>
            )}

            {!isLoggedIn && (
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>特急券の予約・購入にはNIZAKI IDログインが必要です</span>
                </div>
                <button
                  type="button"
                  onClick={() => onRequireLogin?.('特急券の予約・座席指定を確定するには、NIZAKI IDログインが必要です。')}
                  className="text-[#5B21B6] font-bold hover:underline cursor-pointer shrink-0 text-[11px]"
                >
                  ログイン
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleBookingClick}
              disabled={isCurrentTrainEnded || spending}
              className={`w-full font-bold text-xs py-3 px-4 rounded-lg flex items-center justify-center gap-2 transition-all ${
                isCurrentTrainEnded
                  ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
                  : spending
                  ? 'bg-gray-900 text-white opacity-60 cursor-wait shadow-xs'
                  : 'bg-gray-900 hover:bg-black text-white cursor-pointer shadow-xs'
              }`}
            >
              {seatType === 'standard' ? (
                <Ticket className="w-4 h-4 shrink-0" />
              ) : (
                <Armchair className="w-4 h-4 shrink-0" />
              )}
              <span>
                {isCurrentTrainEnded
                  ? '予約できません'
                  : spending
                  ? '予約しています…'
                  : seatType === 'standard'
                  ? '自由席特急券を予約する'
                  : '座席を選択して特急券を予約する'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Seat Selection Modal */}
      <SeatSelectionModal
        isOpen={isSeatSelectionModalOpen}
        onClose={() => {
          setIsSeatSelectionModalOpen(false);
          changeSeatCount(1);
        }}
        expressType={expressType}
        trainName={currentTrainInfo?.trainName ?? ''}
        departureTime={currentTrainInfo?.depTime ?? ''}
        boardingStation={boardingStation}
        destinationStation={destinationStation}
        initialSeatType={seatType}
        basePrice={calculateTicketPrice().total}
        pointsUsed={usePoints && canUsePoints ? Math.min(pointsAmount, pointBalance ?? 0, calculateTicketPrice().total) : 0}
        maxSeats={maxSeats}
        onSeatCountChange={changeSeatCount}
        onConfirmSeat={handleConfirmSeatSelection}
        takenSeats={takenSeats}
      />

      {/* サーバーに断られたとき(席が埋まっていた・ほかの予約がある) */}
      {refusal && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setRefusal(null)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            className="bg-white rounded-3xl max-w-sm w-full p-5 space-y-4 shadow-2xl border border-[#E5E2EE] animate-scaleUp pc:max-w-[384px] pc:max-h-[85vh] pc:overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-sm font-bold text-[#221C35] leading-relaxed">{refusal.message}</p>
            {refusal.refunded ? <p className="text-xs font-bold text-[#5B21B6]">N-POINTは、お戻ししました</p> : null}
            <button
              type="button"
              onClick={() => {
                const reopen = refusal.code === 'seat_taken';
                setRefusal(null);
                if (reopen) setIsSeatSelectionModalOpen(true);
                if (refusal.code === 'active_exists') setAdding(false); // 持っている予約を見る
              }}
              className="w-full py-3 rounded-xl bg-[#5B21B6] text-white text-sm font-bold cursor-pointer"
            >
              {refusal.code === 'seat_taken' ? '席を選びなおす' : refusal.code === 'same_train' ? '列車を選びなおす' : '予約を見る'}
            </button>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          3. 安全対策・キャンセル確認ダイアログ (Modal)
         ───────────────────────────────────────────────────────────── */}
      {isCancelModalOpen && activeOrder && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-sm w-full p-5 space-y-4 shadow-2xl border border-[#E5E2EE] relative animate-scaleUp pc:max-w-[384px] pc:max-h-[85vh] pc:overflow-y-auto">
            {/* Close Cross Button */}
            <button
              onClick={() => setIsCancelModalOpen(false)}
              className="absolute top-4 right-4 p-1 rounded-full text-[#6B6380] hover:bg-[#F4F3F8] transition-all cursor-pointer"
              aria-label="閉じる"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="text-center pt-2 space-y-1.5">
              <h3 className="text-base font-extrabold text-[#221C35]">特急予約・デリバリーのキャンセル</h3>
              {orders.length >= 2 && <p className="text-sm font-black text-[#5B21B6]">{activeOrder.trainName} {activeOrder.departureTime}</p>}
              <p className="text-xs text-[#6B6380] font-medium">本当にキャンセルしますか？</p>
            </div>

            <div className="bg-[#F9F8FD] border border-[#E6E2EE] rounded-2xl px-3.5 py-1 text-xs text-[#221C35]">
              <div className="flex justify-between items-center py-2.5 border-b border-[#EFEDF5]">
                <span className="text-[#6B6380]">ご予約列車・商品小計</span>
                <span className="font-bold">¥{orderPaidTotal(activeOrder).toLocaleString()}</span>
              </div>
              {(activeOrder.pointsUsed ?? 0) > 0 && (
                <div className="flex justify-between items-center py-2.5 border-b border-[#EFEDF5]">
                  <span className="text-[#6B6380]">うち N-POINT利用 (戻りません)</span>
                  <span className="font-bold">{(activeOrder.pointsUsed ?? 0).toLocaleString()}pt</span>
                </div>
              )}
              <div className="flex justify-between items-center py-2.5 border-b border-[#EFEDF5]">
                <span className="text-[#6B6380]">お客様への返金額</span>
                <span className="font-bold">¥0（返金不可）</span>
              </div>
              <div className="flex justify-between items-center py-2.5">
                <span className="text-[#6B6380]">追加徴収違約金 (1.5倍 + 手数料500円)</span>
                <span className="font-black text-sm whitespace-nowrap shrink-0 pl-3">+¥{calcCancelPenalty(activeOrder.totalPrice, activeOrder.pointsUsed ?? 0).toLocaleString()}</span>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <button
                onClick={handleExecuteCancellation}
                className="w-full bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white font-bold text-sm py-3 px-4 rounded-xl shadow-xs transition-all cursor-pointer"
              >
                キャンセルする (違約金 ¥{calcCancelPenalty(activeOrder.totalPrice, activeOrder.pointsUsed ?? 0).toLocaleString()})
              </button>

              <button
                onClick={() => setIsCancelModalOpen(false)}
                className="w-full bg-[#F4F3F8] hover:bg-[#E6E2EE] text-[#221C35] font-bold text-sm py-2.5 px-4 rounded-xl transition-all cursor-pointer"
              >
                予約を維持する
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          4. 特急券の予約完了
         ───────────────────────────────────────────────────────────── */}
      {showBookingSuccessModal && activeOrder && (
        <CompletionModal
          title="予約しました"
          orderId={activeOrder.orderId}
          buttonLabel="予約内容を確認する"
          onClose={() => setShowBookingSuccessModal(false)}
          secondary={
            onOpenQRCode
              ? {
                  label: 'QR乗車券を表示',
                  onClick: () => {
                    setShowBookingSuccessModal(false);
                    onOpenQRCode();
                  },
                }
              : undefined
          }
          rows={[
            { label: '列車', value: `${activeOrder.trainName} ${activeOrder.departureTime || '—'}発` },
            { label: '区間', value: `${activeOrder.boardingStation || '—'} → ${activeOrder.destinationStation || '—'}` },
            {
              label: '座席',
              value: hasSeatList(activeOrder.seatNo) ? (
                <>
                  <span className="block">
                    {activeOrder.carNo}号車 {getSeatClassLabel(activeOrder.seatType)}
                  </span>
                  <SeatList seatNo={activeOrder.seatNo} className="justify-end mt-1" />
                </>
              ) : (
                seatLabel(activeOrder)
              ),
            },
            ...(activeOrder.items && activeOrder.items.length > 0
              ? [{ label: '車内デリバリー', value: activeOrder.items.map((ci) => ci.item.name).join('、') }]
              : []),
            ...((activeOrder.pointsUsed ?? 0) > 0 && (activeOrder.totalPrice ?? 1) <= 0
              ? [{ label: 'N-POINT', value: `−${(activeOrder.pointsUsed ?? 0).toLocaleString()}pt` }]
              : (activeOrder.earnedPoints ?? 0) > 0
                ? [{ label: 'N-POINT', value: `+${(activeOrder.earnedPoints ?? 0).toLocaleString()}pt` }]
                : []),
          ]}
        />
      )}
    </div>
  );
};
