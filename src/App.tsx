import React, { useState } from 'react';
import { PhoneContainer } from './components/PhoneContainer';
import { Header } from './components/Header';
import { StatusCard } from './components/StatusCard';
import { MyStationCard } from './components/MyStationCard';
import { MyStationRegisterCard, RegisterableStation, REGISTERABLE_LINES } from './components/MyStationRegisterCard';
import { FooterNav } from './components/FooterNav';
import type { ReservationPreset } from './components/ReservationTab';
import { MenuDrawer } from './components/MenuDrawer';
import { NoticeSheet } from './components/NoticeSheet';
import { MonthlySurveySheet } from './components/MonthlySurveySheet';
import './utils/rearrangeLive'; // 高宮線の、乱数の遅れの運転整理を、この端末で計算して重ねる
import { FeedbackSheet } from './components/FeedbackSheet';
import { screenOfTab } from './utils/feedback';
import { useNotices } from './utils/useNotices';
import { LazyOnOpen } from './components/LazyOnOpen';
import { LazyBoundary } from './components/LazyBoundary';
import { lazyScreen, prefetchScreens } from './utils/lazyScreen';
import { FirstLaunchScreen } from './components/FirstLaunchScreen';
import { finishFirstLaunch, needsFirstLaunch, setFirstLaunchShowing } from './utils/firstLaunch';
import { LaunchWelcome, isLaunchTourSeen, LAUNCH_BONUS_ID, WelcomeStep } from './components/LaunchWelcome';
import { keepGoOnReload, opensNewYear, startTabFromSearch, urlWithoutGo } from './utils/startTab';
import { MOCK_LINES, MOCK_EQUIP_ITEMS } from './data/mockData';
import { POINT_CODES, normalizePointCode } from './data/pointCodes';
import { isOrderExpired } from './utils/orderExpiry';
import { pickSelectedOrder, readStoredOrders, sortByDeparture, writeStoredOrders } from './utils/orderStore';
import { callGas } from './utils/accountApi';
import { isLaunched } from './utils/launch';
import { PullRefresh } from './components/PullRefresh';
import { effectiveAllocation, splitSeats } from './utils/seatUtils';
import { fetchAndCacheTicket, summarizeTicket, TicketSummary } from './utils/ticketApi';
import { BASE_POINT_PERCENT, calcDeliveryAddPoints, calcReservationPoints } from './utils/points';
import LaunchCountdown from './components/LaunchCountdown';
import { useCloudAccount } from './utils/useCloudAccount';
import { DailyStationEntry } from './components/DailyStationEntry';
import { DAILY_STATION_OPENED_KEY, dailyDot, useJstToday } from './utils/dailyStation';
import { safeStorage } from './utils/safeStorage';
import { latestSessionToken, onSessionExpired } from './utils/sessionToken';
import { joinEventTare, rewardIdFromTitle } from './utils/cloudAccount';
import { clearMemberDataFromDevice } from './utils/memberData';
import { sendReservationWithRetry } from './utils/reservationSync';
import { buildReservationOrder, orderSignature, refusalOf, RULE_MESSAGES, fetchMyReservations, hasReachedOrderLimit, hasSameTrainOrder, orderLimitFor, MAX_ORDERS_PER_MEMBER, pickReservationsToImport, serverReservationToOrder, type RuleRefusal, type ServerReservation } from './utils/reservationRules';
import { useDelayNotifyLines, useDelayNotifyMode } from './utils/delayNotifySettings';
import { useDelayWatcher } from './utils/useDelayWatcher';
import { isNewYearTrain, newYearOpen } from './utils/newYearTrain';
import { releaseTrialSeats } from './utils/trialSeats';
import { useReservationWatcher } from './utils/useReservationWatcher';
import { computeMileage, Mileage } from './utils/mileage';
import { readEventProgress, setEventCleared } from './utils/eventTare';
import { syncJoinedFromServer } from './utils/eventTareJoin';
import { EventTareBand } from './components/EventTareEntry';
import { TabType, ActiveOrder, EquipItem, PointHistoryItem, UserProfile, OrderHistoryItem } from './types';

// 起動に要らない画面は、開くときに読み込む(最初のホームを早く出すため)。先読みは、下の useEffect
const loadTimetableTab = () => import('./components/TimetableTab');
const TrainLocationTab = lazyScreen<typeof import('./components/TrainLocationTab').TrainLocationTab>(() => import('./components/TrainLocationTab'), 'TrainLocationTab');
const TimetableTab = lazyScreen<typeof import('./components/TimetableTab').TimetableTab>(loadTimetableTab, 'TimetableTab');
const ReservationTab = lazyScreen<typeof import('./components/ReservationTab').ReservationTab>(() => import('./components/ReservationTab'), 'ReservationTab');
const EquipTab = lazyScreen<typeof import('./components/EquipTab').EquipTab>(() => import('./components/EquipTab'), 'EquipTab');
const EventsTab = lazyScreen<typeof import('./components/EventsTab').EventsTab>(() => import('./components/EventsTab'), 'EventsTab');
const SettingsTab = lazyScreen<typeof import('./components/SettingsTab').SettingsTab>(() => import('./components/SettingsTab'), 'SettingsTab');
const EventTarePage = lazyScreen<typeof import('./components/EventTarePage').EventTarePage>(() => import('./components/EventTarePage'), 'EventTarePage');
const DailyStationPage = lazyScreen<typeof import('./components/DailyStationPage').DailyStationPage>(() => import('./components/DailyStationPage'), 'DailyStationPage');
const HatsuhinodePage = lazyScreen<typeof import('./components/HatsuhinodePage').HatsuhinodePage>(() => import('./components/HatsuhinodePage'), 'HatsuhinodePage');
const EDeliveryModal = lazyScreen<typeof import('./components/EDeliveryModal').EDeliveryModal>(() => import('./components/EDeliveryModal'), 'EDeliveryModal');
const NPointModal = lazyScreen<typeof import('./components/NPointModal').NPointModal>(() => import('./components/NPointModal'), 'NPointModal');
const RouteMapModal = lazyScreen<typeof import('./components/RouteMapModal').RouteMapModal>(() => import('./components/RouteMapModal'), 'RouteMapModal');
const QRCodeModal = lazyScreen<typeof import('./components/QRCodeModal').QRCodeModal>(() => import('./components/QRCodeModal'), 'QRCodeModal');
const TicketQRModal = lazyScreen<typeof import('./components/TicketQRModal').TicketQRModal>(() => import('./components/TicketQRModal'), 'TicketQRModal');
const LoginModal = lazyScreen<typeof import('./components/LoginModal').LoginModal>(() => import('./components/LoginModal'), 'LoginModal');
const MyPageModal = lazyScreen<typeof import('./components/MyPageModal').MyPageModal>(() => import('./components/MyPageModal'), 'MyPageModal');

// 画面を読み込んでいるあいだの表示(イベントの読み込み中と同じ書き方)
const TabFallback = () => <div className="text-center text-xs text-[#857D99] py-10">読み込み中…</div>;

// Helper to sanitize email for storage key
const getPointStoragePrefix = (email?: string | null) => {
  if (!email) return null;
  const sanitized = email.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '_');
  return `kanzaki_npoint_${sanitized}`;
};

const MY_STATIONS_STORAGE_KEY = 'kanzaki_my_stations';

const normEmail = (email?: string | null) => (email || '').trim().toLowerCase();

export default function App() {
  // この端末で初めて開いたときの画面。ほかの画面が端末に何かを書く前に、ここで1回だけ決める
  const [firstLaunch, setFirstLaunch] = useState(() => needsFirstLaunch());
  const [firstGoogleCredential, setFirstGoogleCredential] = useState<string | undefined>(undefined); // はじめての画面の Google ボタンから
  // 公式サイトからのリンク(?go=…)で開いたときは、そのタブから始める。指定は一度使ったら URL から外す
  const [startNewYear] = useState(() => isLaunched() && opensNewYear(window.location.search, Date.now())); // 告知からは、イベントの中の初日の出号へ
  const [startTab] = useState<TabType | null>(() => (startNewYear ? 'events' : startTabFromSearch(window.location.search)));
  const [activeTab, setActiveTab] = useState<TabType>(startTab ?? 'home');
  // 公開日の案内は、ホームなどを開き直すので、閉じたあとに、指定のタブへ一度だけ戻す
  const startTabRef = React.useRef(startTab);
  React.useEffect(() => {
    const next = urlWithoutGo(window.location.href);
    if (next) window.history.replaceState(window.history.state, '', next);
  }, []);

  // ホームを出したあと、手が空いたときに、ほかの画面を裏で読み込んでおく(開いたときに待たずに出る)。管理者画面とミステリーは、使う人が少ないので、先読みしない
  React.useEffect(
    () => prefetchScreens([ReservationTab, EventsTab, TimetableTab, TrainLocationTab, EquipTab, SettingsTab, LoginModal, MyPageModal, NPointModal, RouteMapModal, EDeliveryModal, DailyStationPage, isLaunched() ? TicketQRModal : QRCodeModal]),
    [],
  );
  // 予約タブの中の切り替え(特急券・座席 / デリバリー)と、ヘッダーのメニュー
  const [reservationView, setReservationView] = useState<'ticket' | 'delivery'>('ticket');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  // 通知(メニューの中)。読むのは、アプリを開いたときと、メニューを開いたときだけ
  const [isNoticeOpen, setIsNoticeOpen] = useState(false);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const notice = useNotices();
  // 下のタブを、もう一度タップした回数(列車位置・時刻表が、自分の最初の表示に戻るために見る)
  const [reselect, setReselect] = useState<{ tab: TabType; n: number }>({ tab: 'home', n: 0 });
  const [headerStationName, setHeaderStationName] = useState<string>('松戸');
  const [headerPlatform, setHeaderPlatform] = useState<1 | 2>(1);

  // Authentication state
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => {
    try {
      const saved = localStorage.getItem('kanzaki_current_user');
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.warn('Failed to parse saved user:', e);
    }
    return null;
  });

  const isLoggedIn = currentUser !== null;
  // サーバーが「ログインの有効期限が切れています」と返したログイン証。今のログインのものなら、帯で知らせる(1つだけ)
  const [expiredToken, setExpiredToken] = useState<string | null>(null);
  const [expiredDismissed, setExpiredDismissed] = useState(false);
  // ログイン直後に実行される予約確定など、古い画面の関数から呼ばれても、最新のログイン状態で動かすための参照
  const currentUserRef = React.useRef(currentUser);
  currentUserRef.current = currentUser;

  // NIZAKI 2.0(公開後): ログイン証のある会員の、ポイント・履歴・クーポン・ミステリーは、クラウドが基準になる。
  // 公開前は、cloudOn も demoOn も false なので、これまでどおり端末の保存先を使う。
  const cloud = useCloudAccount(currentUser);
  const cloudOn = cloud.active;
  // 画面に出す・端末で数えるときの還元率。サーバーがランクを返す会員だけ、ランクの値(ほかは3%)
  const pointPercent = (cloudOn ? cloud.account?.mileageRank?.percent : undefined) ?? BASE_POINT_PERCENT;
  const cloudOnRef = React.useRef(cloudOn);
  cloudOnRef.current = cloudOn;
  // 公開後のデモ会員(ログイン証なし): ポイントは貯められるが、保存しない(画面を開いているあいだだけ)
  const demoOn = isLaunched() && currentUser !== null && !currentUser.sessionToken;
  const demoOnRef = React.useRef(demoOn);
  demoOnRef.current = demoOn;
  const memStoreRef = React.useRef(new Map<string, string>());
  const storeGet = (key: string): string | null =>
    demoOnRef.current ? (memStoreRef.current.get(key) ?? null) : localStorage.getItem(key);
  const storeSet = (key: string, value: string) => {
    if (demoOnRef.current) memStoreRef.current.set(key, value);
    else localStorage.setItem(key, value);
  };
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);

  // 登録・ログインが済んだら、初めての画面は、もう出さない
  const finishFirst = () => {
    finishFirstLaunch();
    setFirstLaunch(false);
  };
  React.useEffect(() => {
    if (firstLaunch && isLoggedIn) finishFirst();
  }, [firstLaunch, isLoggedIn]);
  React.useEffect(() => {
    setFirstLaunchShowing(firstLaunch);
    return () => setFirstLaunchShowing(false);
  }, [firstLaunch]);
  const openLoginFromFirstLaunch = (googleCredential?: string) => {
    setFirstGoogleCredential(googleCredential);
    setLoginReason(undefined);
    setPendingAction(null);
    setIsLoginModalOpen(true);
  };
  const [loginReason, setLoginReason] = useState<string | undefined>(undefined);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

  // N-POINT is strictly bound to currentUser's email address
  const [nPointBalance, setNPointBalance] = useState<number>(0);
  const [pointHistory, setPointHistory] = useState<PointHistoryItem[]>([]);
  // 終了した予約(乗車済み・キャンセル)の記録。アカウントごとにこの端末内へ保存する
  const [orderHistory, setOrderHistory] = useState<OrderHistoryItem[]>([]);

  // Load user-specific points and history whenever currentUser email changes
  React.useEffect(() => {
    if (!currentUser || !currentUser.email || cloudOn) {
      // クラウドが基準の会員は、端末の保存先を使わない(表示は、クラウドの内容)
      setNPointBalance(0);
      setPointHistory([]);
      setOrderHistory([]);
      return;
    }
    if (demoOn) memStoreRef.current.clear(); // デモ会員は、開くたびに最初から

    const prefix = getPointStoragePrefix(currentUser.email);
    if (!prefix) return;

    try {
      const savedOrders = JSON.parse(storeGet(`${prefix}_order_history`) || '[]');
      setOrderHistory(Array.isArray(savedOrders) ? savedOrders : []);
    } catch {
      setOrderHistory([]);
    }

    try {
      const savedBalance = storeGet(`${prefix}_balance`);
      const savedHistory = storeGet(`${prefix}_history`);

      if (savedBalance !== null) {
        setNPointBalance(parseInt(savedBalance, 10));
      } else {
        // 新規アカウント向け初期ウェルカムボーナス (500pt)
        const initialPoints = 500;
        setNPointBalance(initialPoints);
        storeSet(`${prefix}_balance`, initialPoints.toString());
      }

      if (savedHistory !== null) {
        setPointHistory(JSON.parse(savedHistory));
      } else {
        const welcomeHistory: PointHistoryItem[] = [
          {
            id: `pt_init_${Date.now()}`,
            title: 'NIZAKI ID 新規登録ウェルカムボーナス',
            date: new Date().toLocaleString('ja-JP', {
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            }),
            points: 500,
            type: 'coupon',
          },
        ];
        setPointHistory(welcomeHistory);
        storeSet(`${prefix}_history`, JSON.stringify(welcomeHistory));
      }
    } catch (e) {
      console.warn('Failed to load points for user:', e);
    }
  }, [currentUser?.email, cloudOn]);

  // 終わった予約(乗車済み・キャンセル)を履歴に残す。この端末内に、アカウントごとに最大30件
  const archiveOrder = (order: ActiveOrder, result: 'completed' | 'cancelled') => {
    if (cloudOnRef.current) return; // クラウドが基準の会員の履歴は、サーバーの予約台帳から作る
    const prefix = getPointStoragePrefix(currentUser?.email);
    if (!prefix) return;
    const items = order.items || [];
    const itemsTotal = items.reduce((sum, ci) => sum + ci.item.price * ci.quantity, 0);
    const entry: OrderHistoryItem = {
      orderId: order.orderId,
      trainName: order.trainName,
      carNo: order.carNo,
      seatNo: order.seatNo,
      seatType: order.seatType,
      boardingStation: order.boardingStation,
      destinationStation: order.destinationStation,
      departureTime: order.departureTime,
      arrivalTime: order.arrivalTime,
      reservedDate: order.reservedDate,
      ticketPrice: Math.max(0, order.totalPrice + (order.itemDiscount || 0) - itemsTotal),
      items: items.map((ci) => ({ name: ci.item.name, quantity: ci.quantity, price: ci.item.price })),
      itemDiscount: order.itemDiscount || 0,
      result,
    };
    const key = `${prefix}_order_history`;
    let saved: OrderHistoryItem[] = [];
    try {
      const parsed = JSON.parse(storeGet(key) || '[]');
      if (Array.isArray(parsed)) saved = parsed;
    } catch {}
    const next = [entry, ...saved.filter((h) => h.orderId !== entry.orderId)].slice(0, 30);
    try {
      storeSet(key, JSON.stringify(next));
    } catch {}
    setOrderHistory(next);
  };
  // タイマー内から常に最新のログイン状態で呼べるようにする
  const archiveOrderRef = React.useRef(archiveOrder);
  archiveOrderRef.current = archiveOrder;
  // 起動時にすでに終了していた予約(アプリを閉じている間に到着時刻を過ぎたもの)
  const expiredOnLoadRef = React.useRef<ActiveOrder[]>([]);

  const addPoints = (points: number, title?: string, type: 'reservation' | 'stamp' | 'coupon' | 'equip' = 'reservation') => {
    const user = currentUserRef.current;
    if (!user || !user.email) return;
    if (cloudOnRef.current) return; // クラウドが基準の会員のポイントは、サーバーが付ける
    const prefix = getPointStoragePrefix(user.email);

    setNPointBalance((prev) => {
      const newBal = Math.max(0, prev + points);
      if (prefix) {
        try {
          storeSet(`${prefix}_balance`, newBal.toString());
        } catch {}
      }
      return newBal;
    });

    const nowStr = new Date().toLocaleString('ja-JP', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    const newHistoryItem: PointHistoryItem = {
      id: `pt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      title: title || 'ポイント獲得',
      date: nowStr,
      points,
      type,
    };

    setPointHistory((prev) => {
      const newHist = [newHistoryItem, ...prev].slice(0, 30);
      if (prefix) {
        try {
          storeSet(`${prefix}_history`, JSON.stringify(newHist));
        } catch {}
      }
      return newHist;
    });
  };

  // 謎解きイベントの報酬(幕クリアなど)は、アカウントごとに1回だけ付与する(この端末内で記録)
  // ログインしていない場合は、従来どおりポイントは付与されない
  const addEventRewardOnce = (points: number, title?: string, type: 'reservation' | 'stamp' | 'coupon' | 'equip' = 'stamp') => {
    if (!currentUser || !currentUser.email) return;
    if (cloudOnRef.current) {
      // クラウドが基準の会員: ミステリーの進行を送り、報酬は、サーバーが1回だけ付ける
      cloud.pushMystery();
      const rewardId = rewardIdFromTitle(title);
      if (rewardId) void cloud.earnEvent(rewardId);
      return;
    }
    const prefix = getPointStoragePrefix(currentUser.email);
    if (!prefix) return;
    const rewardKey = title || `event_${points}`;
    const storageKey = `${prefix}_event_rewards`;
    let granted: string[] = [];
    try {
      const parsed = JSON.parse(storeGet(storageKey) || '[]');
      if (Array.isArray(parsed)) granted = parsed;
    } catch {}
    if (granted.includes(rewardKey)) return;
    addPoints(points, title, type);
    try {
      storeSet(storageKey, JSON.stringify([...granted, rewardKey]));
    } catch {}
  };

  const redeemPointCode = (rawCode: string): { ok: boolean; message: string } | Promise<{ ok: boolean; message: string }> => {
    if (!currentUser || !currentUser.email) {
      return { ok: false, message: 'コードのご利用にはNIZAKI IDログインが必要です。' };
    }
    if (cloudOnRef.current) return cloud.redeemCode(rawCode); // クラウドが基準の会員: サーバーが判定する
    const code = normalizePointCode(rawCode);
    if (!code) return { ok: false, message: 'コードを入力してください。' };

    const entry = POINT_CODES[code];
    if (!entry) return { ok: false, message: '無効なコードです。' };

    const prefix = getPointStoragePrefix(currentUser.email);
    if (!prefix) return { ok: false, message: '無効なコードです。' };

    const storageKey = `${prefix}_redeemed_codes`;
    let redeemed: string[] = [];
    try {
      const parsed = JSON.parse(storeGet(storageKey) || '[]');
      if (Array.isArray(parsed)) redeemed = parsed;
    } catch {}

    if (redeemed.includes(code)) {
      return { ok: false, message: 'このコードは既に使用済みです。' };
    }

    addPoints(entry.points, entry.title, 'coupon');
    try {
      storeSet(storageKey, JSON.stringify([...redeemed, code]));
    } catch {}
    return { ok: true, message: `${entry.points.toLocaleString()} pt を付与しました。` };
  };

  // デリバリークーポンの使用済み管理(この端末でアカウントごとに1回限り。端末のデータを消すと戻る)
  const getUsedDeliveryCouponsKey = (): string | null => {
    const prefix = getPointStoragePrefix(currentUser?.email);
    return prefix ? `${prefix}_used_delivery_coupons` : null;
  };

  const readUsedDeliveryCoupons = (): string[] => {
    if (cloudOnRef.current) return cloud.account?.usedCoupons ?? []; // クラウドが基準の会員
    const key = getUsedDeliveryCouponsKey();
    if (!key) return [];
    try {
      const parsed = JSON.parse(storeGet(key) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const isDeliveryCouponUsed = (code: string): boolean => readUsedDeliveryCoupons().includes(code);

  const markDeliveryCouponUsed = (code: string) => {
    if (cloudOnRef.current) {
      cloud.markCouponUsed(code);
      return;
    }
    const key = getUsedDeliveryCouponsKey();
    if (!key) return;
    const used = readUsedDeliveryCoupons();
    if (used.includes(code)) return;
    try {
      storeSet(key, JSON.stringify([...used, code]));
    } catch {}
  };

  const handleRequireLogin = (reason: string, onLoggedIn?: () => void) => {
    setLoginReason(reason);
    if (onLoggedIn) {
      setPendingAction(() => onLoggedIn);
    } else {
      setPendingAction(null);
    }
    setIsLoginModalOpen(true);
  };

  React.useEffect(
    () =>
      onSessionExpired((failed, action) => {
        const token = currentUserRef.current?.sessionToken;
        if (!token || latestSessionToken(token) !== failed) return; // ログインし直す前の通信の返事は、無視する
        setExpiredToken(token);
        // 閉じたあとでも、予約や取消がサーバーに届かなかったときは、もう一度出す
        if (action === 'createReservation' || action === 'cancelReservation') setExpiredDismissed(false);
      }),
    [],
  );
  const showSessionExpired = !!currentUser?.sessionToken && expiredToken === currentUser.sessionToken && !expiredDismissed;

  const handleLogin = (user: UserProfile) => {
    setExpiredDismissed(false);
    setCurrentUser(user);
    try {
      localStorage.setItem('kanzaki_current_user', JSON.stringify(user));
    } catch (e) {
      console.warn('Failed to save user in storage:', e);
    }
    if (pendingAction) {
      const action = pendingAction;
      setPendingAction(null);
      setTimeout(() => {
        action();
      }, 100);
    }
  };

  // ログアウト・退会: 画面の状態を、ログイン前に戻し、会員のデータを、この端末から消す(サーバーのデータは、消さない)。
  // 設定ボタンの onClick からも呼ばれる(イベントが渡る)ので、退会かどうかは、true だけを見る
  const handleLogout = (opts?: { accountDeleted?: boolean }) => {
    const accountDeleted = !!opts && (opts as { accountDeleted?: unknown }).accountDeleted === true;
    const leaving = currentUserRef.current;
    const synced = cloudOnRef.current && !!cloud.account && !cloud.error; // サーバーに同期ずみ(端末内のポイントなどを、消してよい)
    setCurrentUser(null);
    setNPointBalance(0);
    setPointHistory([]);
    setOrderHistory([]);
    setSelectedCart({});
    memStoreRef.current.clear(); // デモ会員の、画面を開いているあいだだけの記憶
    try {
      localStorage.removeItem('kanzaki_current_user');
    } catch (e) {
      console.warn('Failed to remove user from storage:', e);
    }
    clearMemberDataFromDevice({ email: leaving?.email, memberId: leaving?.memberId, synced, accountDeleted });
  };

  const orderEmailRef = React.useRef<string | null>(currentUser?.email ?? null);
  // 端末にある予約(出発の早い順)と、選んでいる予約。下の画面へは、選んでいる予約(activeOrder)だけを渡す
  const [orders, setOrders] = useState<ActiveOrder[]>(() => {
    const stored = readStoredOrders(localStorage, currentUser?.email);
    expiredOnLoadRef.current = stored.expired;
    return stored.orders;
  });
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const activeOrder = React.useMemo(() => pickSelectedOrder(orders, selectedOrderId), [orders, selectedOrderId]);
  const ordersRef = React.useRef(orders);
  ordersRef.current = orders;

  // 起動時にすでに終了していた予約を、ログイン中のアカウントの履歴に残す
  React.useEffect(() => {
    const expired = expiredOnLoadRef.current;
    if (expired.length > 0 && currentUser?.email) {
      expiredOnLoadRef.current = [];
      expired.forEach((o) => archiveOrderRef.current(o, 'completed'));
    }
  }, [currentUser?.email]);

  // 到着時刻を過ぎた予約は自動で終了し、新しい予約ができるようにする
  React.useEffect(() => {
    // ログインし直した直後など、別のアカウントの予約が一瞬残っているときは触らない
    const mine = orders.filter((o) => normEmail(o.ownerEmail) === normEmail(currentUser?.email));
    if (mine.length === 0) return;
    const expireIfNeeded = () => {
      const done = mine.filter((o) => isOrderExpired(o));
      if (done.length === 0) return;
      done.forEach((o) => archiveOrderRef.current(o, 'completed'));
      const isDone = (o: ActiveOrder) => done.some((d) => d.orderId === o.orderId);
      const allGone = ordersRef.current.every(isDone);
      setOrders((prev) => prev.filter((o) => !isDone(o)));
      if (allGone) {
        try {
          writeStoredOrders(localStorage, done[0].ownerEmail, []);
        } catch {}
      }
    };
    expireIfNeeded();
    const timer = setInterval(expireIfNeeded, 30000);
    return () => clearInterval(timer);
  }, [orders, currentUser?.email]);

  // Registered My Stations state (Max 3, Default: Tokyo)
  const [registeredStations, setRegisteredStations] = useState<RegisterableStation[]>(() => {
    try {
      const saved = localStorage.getItem(MY_STATIONS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // 駅の名前・並びが変わっても壊れないよう、現在の駅一覧と照合して作り直す(無くなった駅は外す)
          // 同じ駅を路線違いで重ねて登録していた場合は、最初の1つにまとめる
          const normalized: RegisterableStation[] = [];
          parsed.forEach((st) => {
            if (!st || typeof st.name !== 'string' || typeof st.lineName !== 'string') return;
            if (normalized.some((n) => n.name === st.name)) return;
            const line = REGISTERABLE_LINES.find((l) => l.name === st.lineName);
            const found = line?.stations.find((s) => s.name === st.name);
            if (line && found) {
              normalized.push({ id: `${line.id}_${found.id}`, name: found.name, code: found.code, lineName: line.name });
            }
          });
          if (normalized.length > 0) return normalized.slice(0, 3);
        }
      }
    } catch {}
    return [{ id: 'kanzaki_Y01', name: '東京', code: 'Y01', lineName: '1. 神埼線' }];
  });

  React.useEffect(() => {
    try {
      localStorage.setItem(MY_STATIONS_STORAGE_KEY, JSON.stringify(registeredStations));
    } catch {}
  }, [registeredStations]);

  // NIZAKI 2.0(公開後): どのタブを見ていても、全路線の列車の遅れを見張って、知らせる(設定で、選んだ路線だけ・オフにも変えられる)
  const [delayMode] = useDelayNotifyMode();
  const [delayLines] = useDelayNotifyLines();
  const delayWatch = useDelayWatcher({
    enabled: isLaunched() && delayMode !== 'off',
    mode: delayMode,
    lines: delayLines,
  });

  // NIZAKI 2.0(公開後): ご予約の特急の、発車のリマインド・列車の遅れ・デリバリーのお届けを知らせる(アプリを開いているあいだ)
  const reservationWatch = useReservationWatcher({
    enabled: isLaunched() && isLoggedIn,
    orders,
    onStatusChange: (orderId, status) =>
      setOrders((prev) => (prev.some((o) => o.orderId === orderId && o.status !== status) ? prev.map((o) => (o.orderId === orderId ? { ...o, status } : o)) : prev)),
  });

  // Modals state
  const [isEDeliveryModalOpen, setIsEDeliveryModalOpen] = useState(false);
  // 公開記念イベント(公開後だけ)
  const [eventTareOpen, setEventTareOpen] = useState(false);
  const [eventTareTick, setEventTareTick] = useState(0);
  const [newYearPageOpen, setNewYearPageOpen] = useState(startNewYear); // 元日の臨時特急の予約(イベントのタブの中)
  // 告知から来て、まだこの画面にいる(または最初の案内の途中)なら、更新などの読み込み直しのあとも、ここへ
  React.useEffect(() => {
    keepGoOnReload(startNewYear && newYearPageOpen && (activeTab === 'events' || !isLaunchTourSeen()) ? 'hinode' : null);
  }, [startNewYear, newYearPageOpen, activeTab]);
  const [isNPointModalOpen, setIsNPointModalOpen] = useState(false);
  const [isRouteMapModalOpen, setIsRouteMapModalOpen] = useState(false);
  const [isQRCodeModalOpen, setIsQRCodeModalOpen] = useState(false);
  const [isMyPageOpen, setIsMyPageOpen] = useState(false);
  const [reservationPreset, setReservationPreset] = useState<ReservationPreset | null>(null); // 特急の詳細から、予約画面を開くときの指定
  const [welcomeReplayKey, setWelcomeReplayKey] = useState(0); // NIZAKI 2.0 のご案内を、メニューからもう一度見る

  // 公開日の案内が、説明している場所を、実際に開く(マイレージ・ポイントは、クラウドの会員だけ。ほかは、ホームのまま)
  const handleWelcomeStep = (step: WelcomeStep) => {
    const member = cloudOnRef.current;
    setIsMenuOpen(false);
    setIsMyPageOpen(step === 'mileage' && member);
    setIsNPointModalOpen(step === 'save' && member);
    if (step === 'route') {
      // 読み込めなかったときも、時刻表を開く(失敗の表示が出る)
      loadTimetableTab().then((m) => m.presetTimetableMode('route')).catch(() => {}).finally(() => setActiveTab('timetable'));
    } else if (step === 'delay') {
      setActiveTab('settings');
      window.setTimeout(() => document.getElementById('delay-setting')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 200);
    } else {
      setActiveTab('home');
    }
  };
  const [selectedCart, setSelectedCart] = useState<{ [key: string]: number }>({});

  // 予約状態が更新されたらローカルストレージに保存し、ログイン済みの会員ならGAS(予約台帳)にも記録する
  // (LINEの「予約確認」はこの台帳を見る。デモ会員など、ログイン証が無い場合は端末内のみ)
  const sessionToken = currentUser?.sessionToken;
  // サーバーが、この中身で、すでに持っている予約(予約番号 → 中身の印)。同じ中身は、もう一度送らない
  const sentSignatureRef = React.useRef<Record<string, string>>({});
  // この端末で取り消した予約番号(取り消しの直後に、サーバーから取った古い一覧で、よみがえらないように)
  const cancelledIdsRef = React.useRef<Set<string>>(new Set());
  React.useEffect(() => {
    if (orders.length === 0) return;
    const owner = orders[0].ownerEmail;
    try {
      writeStoredOrders(localStorage, owner, orders.filter((o) => normEmail(o.ownerEmail) === normEmail(owner)));
    } catch (e) {
      console.warn('localStorage save failed:', e);
    }

    // いまログインしているアカウントの予約だけを台帳へ送る
    // (クラウドが基準の会員は、最初の同期が済むまで待つ。先に送ると、端末のポイントの引き継ぎより先に、ウェルカムボーナスになってしまうため)
    if (!sessionToken || (cloudOn && !cloud.ready)) return;
    const awardOnServer = cloudOn && !cloud.error; // サーバーがポイントを付ける(同期できなかったときは、付けずに予約だけ送る)
    orders
      .filter((o) => normEmail(o.ownerEmail) === normEmail(currentUser?.email))
      .forEach((order) => {
        // 画像などを含めず、台帳に必要な項目だけを送る
        const { orderId } = order;
        // サーバーから取ってきた予約や、確定の前に送って受け付けられた予約は、同じ中身のまま、もう一度は送らない
        if (sentSignatureRef.current[orderId] === orderSignature(order)) return;
        const full = buildReservationOrder(order);
        const { items: _items, itemDiscount: _discount, pointsUsed: _used, ...base } = full;
        const payload = awardOnServer ? { sessionToken, order: full, awardPoints: true } : { sessionToken, order: base };
        // 送れなかったときは、間をあけて、もう一度送る(やり直しても直らない失敗は、送り直さない)。待っているあいだに、その予約が無くなったら、送り直さない
        void sendReservationWithRetry(() => callGas('createReservation', payload), { shouldContinue: () => ordersRef.current.some((o) => o.orderId === orderId) }).then((r) => {
          if (!r.ok) {
            console.warn('Failed to sync reservation:', r.reason);
            return;
          }
          if (awardOnServer) void cloud.refresh(); // 付いたポイントを、画面に反映する
          // QR乗車券のトークンを、先に受け取って端末に残す(電波の届かない場所でも、QR を出せるように)
          if (isLaunched()) fetchAndCacheTicket(sessionToken, orderId).catch(() => {});
        });
      });
  }, [orders, sessionToken, currentUser?.email, cloudOn, cloud.ready, cloud.error]);

  // サーバーにある自分の予約を、端末の予約として出す(別の端末で予約した会員が、ここで見られるように)。端末にある予約と、この端末で取り消した予約は、出さない
  // デモ会員(ログイン証が無い)は、サーバーに予約が無いので、対象外
  const importServerReservation = (list: ServerReservation[] | null, forToken: string) => {
    const user = currentUserRef.current;
    if (!user?.sessionToken || user.sessionToken !== forToken) return;
    const picks = pickReservationsToImport(list, ordersRef.current, cancelledIdsRef.current);
    if (picks.length === 0) return;
    const imported = picks.map((p) => serverReservationToOrder(p, normEmail(user.email) || undefined, MOCK_EQUIP_ITEMS));
    imported.forEach((order) => {
      sentSignatureRef.current[order.orderId] = orderSignature(order); // サーバーから取ったものは、送り直さない
    });
    setOrders((prev) => sortByDeparture([...prev, ...imported.filter((o) => !prev.some((p) => p.orderId === o.orderId))]));
  };
  const onReservationTab = activeTab === 'reservation';
  const importedForTokenRef = React.useRef<string | null>(null);
  const lastImportAtRef = React.useRef(0);
  React.useEffect(() => {
    if (!isLaunched() || !sessionToken) return;
    const first = importedForTokenRef.current !== sessionToken;
    // ログインした直後と、予約のタブを開いたときに、1回ずつ取る
    if (!first && (!onReservationTab || orders.length > 0)) return;
    importedForTokenRef.current = sessionToken;
    const now = Date.now();
    if (now - lastImportAtRef.current < 15000) return;
    lastImportAtRef.current = now;
    let alive = true;
    void fetchMyReservations((a, p) => callGas(a, p), sessionToken).then((list) => {
      if (alive) importServerReservation(list, sessionToken);
    });
    return () => {
      alive = false;
    };
  }, [sessionToken, onReservationTab]);

  // 予約を確定する前に、サーバーの規則(1人1件・同じ席の重なり)を確かめる。サーバーが規則を見る会員(公開後のクラウドの会員)だけ。
  // 返事が取れなかったとき(通信の失敗など)は、断られたことにせず、いままでどおり確定する(サーバーの返事は、確定のあとの送信で受ける)
  const rulesOnServer = isLaunched() && !!sessionToken && cloudOn && cloud.ready && !cloud.error;
  const bookingGate = rulesOnServer && sessionToken
    ? {
        // ポイントを引く前に、ほかの予約があるか(あれば、端末にも出す)
        precheck: async (candidate: { trainName: string; reservedDate: string }): Promise<RuleRefusal | null> => {
          const list = await fetchMyReservations((a, p) => callGas(a, p), sessionToken);
          if (!list) return null;
          if (hasReachedOrderLimit(list.length)) {
            importServerReservation(list, sessionToken);
            return { code: 'active_exists', message: RULE_MESSAGES.active_exists };
          }
          // 別の端末で取った予約も含めて、同じ日・同じ列車の予約があれば、止める
          if (hasSameTrainOrder(list, candidate.trainName, candidate.reservedDate)) {
            importServerReservation(list, sessionToken);
            return { code: 'same_train', message: RULE_MESSAGES.same_train };
          }
          return null;
        },
        // 確定の前に、サーバーへ送る。受け付けられたら、同じ中身は、確定のあとに、送り直さない
        submit: async (order: ActiveOrder): Promise<RuleRefusal | null> => {
          let res;
          try {
            res = await callGas('createReservation', { sessionToken, order: buildReservationOrder(order), awardPoints: true });
          } catch {
            return null;
          }
          const refusal = refusalOf(res);
          if (refusal) {
            if (refusal.refunded) void cloud.refresh(); // 戻ったポイントを、画面に反映する
            if (refusal.code === 'active_exists') void fetchMyReservations((a, p) => callGas(a, p), sessionToken).then((l) => importServerReservation(l, sessionToken));
            return refusal;
          }
          if (res?.status === 'success') {
            sentSignatureRef.current[order.orderId] = orderSignature(order);
            void cloud.refresh(); // 付いたポイントを、画面に反映する
            fetchAndCacheTicket(sessionToken, order.orderId).catch(() => {});
          }
          return null;
        },
      }
    : undefined;

  // QR乗車券の状態(公開後。予約カードの「利用済み」「一部利用済み」の札に使う)。予約番号ごとに、最初に選んだときに1回だけ取って覚える
  // (予約を切り替えるたびには、取らない)。QR の画面を開いたときに確かめた状態は、その予約の分を更新する
  const [ticketSummaries, setTicketSummaries] = useState<Record<string, TicketSummary>>({});
  const ticketOrderId = activeOrder?.orderId;
  const ticketSummary = ticketOrderId ? (ticketSummaries[ticketOrderId] ?? null) : null;
  const saveTicketSummary = React.useCallback((summary: TicketSummary, orderId: string) => setTicketSummaries((prev) => ({ ...prev, [orderId]: summary })), []);
  const askedTicketRef = React.useRef<Set<string>>(new Set());
  React.useEffect(() => {
    setTicketSummaries({});
    askedTicketRef.current = new Set();
  }, [sessionToken]);
  React.useEffect(() => {
    if (!isLaunched() || !sessionToken || !ticketOrderId) return;
    if (askedTicketRef.current.has(ticketOrderId)) return;
    askedTicketRef.current.add(ticketOrderId);
    fetchAndCacheTicket(sessionToken, ticketOrderId)
      .then((r) => saveTicketSummary(summarizeTicket(r), ticketOrderId))
      .catch(() => askedTicketRef.current.delete(ticketOrderId));
  }, [sessionToken, ticketOrderId, saveTicketSummary]);

  // ログアウト・別のアカウントでのログインのときは、そのアカウントの予約に切り替える
  React.useEffect(() => {
    const email = currentUser?.email ?? null;
    if (orderEmailRef.current === email) return;
    orderEmailRef.current = email;
    const stored = readStoredOrders(localStorage, email);
    setOrders(stored.orders);
    setSelectedOrderId(null);
    setSelectedCart({});
    stored.expired.forEach((o) => archiveOrderRef.current(o, 'completed'));
  }, [currentUser?.email]);

  const handleConfirmOrder = (order: ActiveOrder) => {
    // 特急券・注文金額に応じた N-POINT 還元 (合計金額の3% 還元、最低50pt)
    const owner = normEmail(currentUserRef.current?.email) || undefined;
    // (N-POINTで払った分は、含まない。ぜんぶポイントで払ったときは、付けない)
    const paidAllByPoints = (order.pointsUsed ?? 0) > 0 && order.totalPrice <= 0;
    // (公開後: デリバリーを足したときは、増えた金額の3%だけ。最低50ptは、新しい予約だけ)
    // (同じ予約番号の予約が、すでにあるときは、その予約へのデリバリーの追加)
    const isDeliveryAdd = isLaunched() && ordersRef.current.some((o) => o.orderId === order.orderId);
    const earnedPoints =
      owner && !paidAllByPoints
        ? isDeliveryAdd
          ? calcDeliveryAddPoints(order.totalPrice, pointPercent)
          : calcReservationPoints(order.totalPrice || 2000, pointPercent)
        : 0;

    setOrders((prevOrders) => {
      const prevOrder = prevOrders.find((o) => o.orderId === order.orderId);
      if (!prevOrder) {
        return sortByDeparture([...prevOrders, { ...order, ownerEmail: owner, earnedPoints }]);
      }

      // 既存の購入済みアイテムと今回追加した注文アイテムを統合（マージ）
      const itemMap = new Map<string, { item: EquipItem; quantity: number }>();

      // 1. 既存アイテムをセット
      (prevOrder.items || []).forEach((ci) => {
        itemMap.set(ci.item.id, { item: ci.item, quantity: ci.quantity });
      });

      // 2. 新しいアイテムを加算
      (order.items || []).forEach((ci) => {
        const existing = itemMap.get(ci.item.id);
        if (existing) {
          itemMap.set(ci.item.id, { item: ci.item, quantity: existing.quantity + ci.quantity });
        } else {
          itemMap.set(ci.item.id, { item: ci.item, quantity: ci.quantity });
        }
      });

      const mergedItems = Array.from(itemMap.values());
      const mergedItemTotalPrice = mergedItems.reduce((sum, ci) => sum + ci.item.price * ci.quantity, 0);

      // 基本運賃・特急料金(これまでのクーポン割引は、合計に引いてあるので足し戻して求める)
      const prevDiscount = prevOrder.itemDiscount || 0;
      const baseTicketFee = prevOrder.totalPrice + prevDiscount - (prevOrder.items || []).reduce((sum, ci) => sum + ci.item.price * ci.quantity, 0);
      const itemDiscount = prevDiscount + (order.itemDiscount || 0);

      // 席ごとの届け先(今回の分を、これまでの分に足す)
      const mergedItemSeats: NonNullable<ActiveOrder['itemSeats']> = { ...(prevOrder.itemSeats || {}) };
      Object.entries(order.itemSeats || {}).forEach(([itemId, alloc]) => {
        const merged = { ...(mergedItemSeats[itemId] || {}) };
        Object.entries(alloc).forEach(([seat, n]) => {
          merged[seat] = (merged[seat] || 0) + n;
        });
        mergedItemSeats[itemId] = merged;
      });

      const nextOrder: ActiveOrder = {
        ...prevOrder,
        orderId: prevOrder.orderId,
        items: mergedItems,
        ...(Object.keys(mergedItemSeats).length > 0 ? { itemSeats: mergedItemSeats } : {}),
        itemDiscount,
        // (今回のデリバリーで使った N-POINT は、合計から引き、これまでの分に足す)
        totalPrice: Math.max(0, baseTicketFee + mergedItemTotalPrice - itemDiscount - (order.pointsUsed ?? 0)),
        pointsUsed: (prevOrder.pointsUsed ?? 0) + (order.pointsUsed ?? 0),
        earnedPoints: (prevOrder.earnedPoints || 0) + earnedPoints,
      };

      return prevOrders.map((o) => (o.orderId === nextOrder.orderId ? nextOrder : o));
    });
    setSelectedOrderId(order.orderId);

    const trainTitle = order.trainName ? `${order.trainName} 乗車・デリバリー利用` : '特急列車予約・車内デリバリー利用';
    addPoints(earnedPoints, trainTitle, 'reservation');
    setSelectedCart({}); // 購入確定後にカートを空にする
  };

  const handleCancelOrder = () => {
    // 取り消すのは、選んでいる1件だけ
    const target = activeOrder;
    const cancelId = target?.orderId;
    if (cancelId) cancelledIdsRef.current.add(cancelId);
    if (target) {
      archiveOrder(target, 'cancelled');
      // この予約でもらったポイントは、取り消す(予約と取消を繰り返してポイントが増えないように)
      const earned = target.earnedPoints || 0;
      if (earned > 0) {
        addPoints(-earned, `予約取消によるポイント取消（${target.trainName}）`, 'reservation');
      }
    }
    const ownerEmail = target?.ownerEmail || currentUser?.email;
    const noneLeft = ordersRef.current.every((o) => o.orderId === cancelId);
    setOrders((prev) => prev.filter((o) => o.orderId !== cancelId));
    setSelectedOrderId(null);
    try {
      if (noneLeft) writeStoredOrders(localStorage, ownerEmail, []);
    } catch (e) {}

    // お試し会員の初日の出号は、サーバーで押さえた席を返す
    if (cancelId && !sessionToken && isNewYearTrain(target?.trainName)) void releaseTrialSeats(cancelId);

    if (cancelId && sessionToken) {
      const onCloud = cloudOnRef.current;
      callGas('cancelReservation', { sessionToken, orderId: cancelId, ...(onCloud ? { awardPoints: true } : {}) })
        .then(() => {
          if (onCloud) void cloud.refresh(); // 差し引かれたポイントを、画面に反映する
        })
        .catch((err) => console.warn('Cancel sync failed:', err));
    }
  };

  // マイレージ(公開後のクラウドの会員だけ): 乗車済みの予約から、累計の営業キロ・ランクを求める
  const [mileage, setMileage] = React.useState<Mileage | null>(null);
  const ridesForMileage = cloud.account?.rides;
  const dailyDatesForMileage = cloud.account?.dailyStationDates;
  const serverKmForMileage = cloud.account?.mileageRank?.km;
  React.useEffect(() => {
    if (!cloudOn || !ridesForMileage) {
      setMileage(null);
      return;
    }
    let alive = true;
    computeMileage(ridesForMileage, dailyDatesForMileage, serverKmForMileage)
      .then((m) => {
        if (alive) setMileage(m);
      })
      .catch(() => {
        if (alive) setMileage(null);
      });
    return () => {
      alive = false;
    };
  }, [cloudOn, ridesForMileage, dailyDatesForMileage, serverKmForMileage]);
  // ランクは、マイレージで決まる(公開前や、デモ会員は、これまでの表示のまま)
  const shownUser: UserProfile | null =
    currentUser && cloudOn && mileage ? { ...currentUser, rank: mileage.rank as UserProfile['rank'] } : currentUser;

  // 画面に出す、ポイント・履歴(クラウドが基準の会員は、クラウドの内容)
  const shownBalance = cloudOn ? (cloud.account?.balance ?? 0) : nPointBalance;
  const shownPointHistory = cloudOn ? (cloud.account?.history ?? []) : pointHistory;
  const shownOrderHistory = cloudOn ? (cloud.account?.orders ?? []) : orderHistory;

  // 公開記念イベント(公開後だけ)。デモ会員は、画面の中だけの保存先を使う
  const eventOwner = normEmail(currentUser?.email);
  const eventStore = demoOn ? { get: storeGet, set: storeSet } : undefined;
  const eventOrders = React.useMemo(() => ([...orders, ...shownOrderHistory]), [orders, shownOrderHistory]);
  const eventProgress = isLaunched() ? readEventProgress(eventOwner, eventStore) : { joined: false, cleared: false };
  void eventTareTick; // イベントの画面を閉じたあとに、入口の表示を読み直す
  // サーバーが「ごほうび受け取り済み」と言うとき(別の端末で解決したときなど)は、この端末の印も、解決済みにする
  const serverEventCleared = cloudOn ? !!cloud.account?.eventTareCleared : false;
  React.useEffect(() => {
    if (!isLaunched() || !serverEventCleared || !eventOwner) return;
    if (readEventProgress(eventOwner, eventStore).cleared) return;
    setEventCleared(eventOwner, true, eventStore);
    setEventTareTick((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverEventCleared, eventOwner]);
  // サーバーが覚えている参加の時刻(別の端末で参加したときなど)を、この端末に反映する。
  // サーバーに記録が無いのに、この端末に参加の印があるときは、1回だけ送る(会員ごと)
  const serverEventJoinedAt = cloudOn && cloud.account ? cloud.account.eventTareJoinedAt : undefined;
  const eventJoinSyncedFor = React.useRef('');
  React.useEffect(() => {
    if (!isLaunched() || serverEventJoinedAt === undefined || !eventOwner || !currentUser?.sessionToken) return;
    if (serverEventJoinedAt === null) {
      if (eventJoinSyncedFor.current === eventOwner) return;
      eventJoinSyncedFor.current = eventOwner;
    }
    void syncJoinedFromServer(eventOwner, eventStore, currentUser.sessionToken, serverEventJoinedAt, joinEventTare).then((changed) => {
      if (changed) setEventTareTick((n) => n + 1);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverEventJoinedAt, eventOwner, currentUser?.sessionToken]);
  const openEventTare = () => {
    if (!isLoggedIn) {
      handleRequireLogin('公開記念イベントへの参加には、NIZAKI IDログインが必要です。', () => setEventTareOpen(true));
      return;
    }
    setEventTareOpen(true);
  };

  // 開いているタブを、もう一度タップしたとき: 予約はデリバリー→特急券、列車位置・時刻表は、それぞれの最初の表示へ
  const handleReselect = (tab: TabType) => {
    if (tab === 'reservation') {
      if (reservationView === 'delivery') setReservationView('ticket');
    } else if (tab === 'events') {
      setNewYearPageOpen(false);
    } else if (tab === 'location' || tab === 'timetable') {
      setReselect((r) => ({ tab, n: r.n + 1 }));
    }
  };

  // 今日の一駅
  const today = useJstToday();
  const [dailyStationOpen, setDailyStationOpen] = useState(false);
  const [dailyOpenedDate, setDailyOpenedDate] = useState(() => safeStorage.getItem(DAILY_STATION_OPENED_KEY));
  const dailyStationDot = dailyDot({ member: cloudOn, daily: cloud.account?.dailyStation, today, openedDate: dailyOpenedDate });
  const openDailyStation = () => {
    safeStorage.setItem(DAILY_STATION_OPENED_KEY, today);
    setDailyOpenedDate(today);
    setDailyStationOpen(true);
  };

  // ヘッダーの「神埼線アプリ」: 開いているモーダルを閉じて、ホームへ
  const goHome = () => {
    setIsMenuOpen(false);
    setIsNoticeOpen(false);
    setIsFeedbackOpen(false);
    setIsLoginModalOpen(false);
    setPendingAction(null);
    setIsEDeliveryModalOpen(false);
    setEventTareOpen(false);
    setIsNPointModalOpen(false);
    setIsRouteMapModalOpen(false);
    setIsQRCodeModalOpen(false);
    setIsMyPageOpen(false);
    setDailyStationOpen(false);
    setNewYearPageOpen(false);
    setActiveTab('home');
  };

  return (
    <PhoneContainer>
      {/* 下に引っ張って再読み込み(目印は、引いているあいだだけ) */}
      <PullRefresh />
      {/* 1. Header */}
      <Header
        nPointBalance={shownBalance}
        onOpenNPointModal={() => setIsNPointModalOpen(true)}
        onOpenRouteMapModal={() => setIsRouteMapModalOpen(true)}
        onOpenQRCodeModal={() => setIsQRCodeModalOpen(true)}
        onOpenMyPage={() => setIsMyPageOpen(true)}
        onOpenMenu={() => {
          setIsMenuOpen(true);
          void notice.refresh();
        }}
        hasNewNotice={notice.hasNew}
        onGoHome={goHome}
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        currentStationName={headerStationName}
        currentPlatform={headerPlatform}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
        onOpenLoginModal={() => {
          setLoginReason('NIZAKI IDでログインまたは新規会員登録を行います。');
          setPendingAction(null);
          setIsLoginModalOpen(true);
        }}
      />

      {/* 公開までのカウントダウン(公開前の、ホームだけ) */}
      {activeTab === 'home' && !isLaunched() && <LaunchCountdown />}

      {/* ログインの期限切れ(端末の予約などは、消さない) */}
      {showSessionExpired && (
        <div className="bg-rose-600 text-white text-xs font-bold px-3 py-2 flex items-center justify-between gap-2 shadow-sm animate-fadeIn" role="alert">
          <span className="min-w-0">もう一度ログインしてください</span>
          <span className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => handleRequireLogin('ログインの有効期限が切れました。もう一度ログインしてください。')}
              className="px-3 py-1 rounded-md bg-white text-rose-700 cursor-pointer"
            >
              ログイン
            </button>
            <button type="button" onClick={() => setExpiredDismissed(true)} className="px-1.5 py-0.5 hover:bg-rose-700 rounded cursor-pointer" aria-label="ログインの知らせを閉じる">
              ×
            </button>
          </span>
        </div>
      )}

      {/* 遅れの知らせ(公開後。どのタブでも出る) */}
      {delayWatch.notice && (
        <div
          key={delayWatch.notice.key}
          className="bg-amber-500 text-white text-xs font-bold px-3 py-2 flex items-center justify-between gap-2 shadow-sm animate-fadeIn"
          role="status"
        >
          <span className="min-w-0">{delayWatch.notice.text}</span>
          <button
            type="button"
            onClick={delayWatch.dismiss}
            className="shrink-0 px-1.5 py-0.5 hover:bg-amber-600 rounded text-white cursor-pointer"
            aria-label="遅れの知らせを閉じる"
          >
            ×
          </button>
        </div>
      )}
      {reservationWatch.notice && (
        <div
          key={reservationWatch.notice.key}
          className="bg-[#5B21B6] text-white text-xs font-bold px-3 py-2 flex items-center justify-between gap-2 shadow-sm animate-fadeIn"
          role="status"
        >
          <span className="min-w-0">{reservationWatch.notice.text}</span>
          <button
            type="button"
            onClick={reservationWatch.dismiss}
            className="shrink-0 px-1.5 py-0.5 hover:bg-[#4C1D95] rounded text-white cursor-pointer"
            aria-label="予約の知らせを閉じる"
          >
            ×
          </button>
        </div>
      )}

      {/* Main Responsive View Container */}
      <main className="flex-1 w-full bg-[#F4F3F8] text-[#221C35] overflow-y-auto pc:overflow-y-visible">
        {activeTab === 'home' && (
          <div className="max-w-md mx-auto px-4 py-4 pb-24 space-y-3.5 animate-fadeIn">
            {/* 今日の一駅(入口はここだけ) */}
            <DailyStationEntry today={today} dot={dailyStationDot} onOpen={openDailyStation} />

            {/* 1. Top Operation Status Area (運行情報) */}
            <StatusCard
              lines={MOCK_LINES}
              onOpenRouteMap={() => setActiveTab('location')}
            />

            {/* 2. Main Departure Info Card (発車案内カード) */}
            <MyStationCard
              registeredStations={registeredStations}
              onUpdateRegisteredStations={setRegisteredStations}
              onActiveStationChange={(name, plat) => {
                setHeaderStationName(name);
                setHeaderPlatform(plat);
              }}
            />

            {/* 3. マイ駅登録 */}
            <MyStationRegisterCard
              registeredStations={registeredStations}
              onUpdateRegisteredStations={setRegisteredStations}
            />
          </div>
        )}

        {/* Tab 2: 列車位置 */}
        {activeTab === 'location' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-12">
            <LazyBoundary fallback={<TabFallback />}>
              <TrainLocationTab
                reselectKey={reselect.tab === 'location' ? reselect.n : 0}
                onOpenReservation={(preset) => {
                  setReservationPreset(preset);
                  setReservationView('ticket');
                  setActiveTab('reservation');
                }}
              />
            </LazyBoundary>
          </div>
        )}

        {/* Tab 3: 時刻表 */}
        {activeTab === 'timetable' && (
          <LazyBoundary fallback={<TabFallback />}>
            <TimetableTab
              reselectKey={reselect.tab === 'timetable' ? reselect.n : 0}
              onReserve={
                isLaunched()
                  ? (preset) => {
                      setReservationPreset({ ...preset, key: Date.now() });
                      setReservationView('ticket');
                      setActiveTab('reservation');
                    }
                  : undefined
              }
            />
          </LazyBoundary>
        )}

        {/* Tab 4: 予約(特急券・座席 / デリバリー) */}
        {activeTab === 'reservation' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-28 md:pb-12">
            <div className="max-w-md mx-auto px-4">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#E6E2EE]" role="tablist" aria-label="予約の種類">
                {([
                  ['ticket', '特急券・座席'],
                  ['delivery', 'デリバリー'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={reservationView === id}
                    onClick={() => setReservationView(id)}
                    className={`py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      reservationView === id ? 'bg-white text-[#5B21B6] shadow-xs' : 'text-[#6B6380] hover:text-[#221C35]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {isLaunched() && reservationView === 'ticket' && (
                <div className="mt-2">
                  <EventTareBand joined={eventProgress.joined} cleared={eventProgress.cleared} onOpen={openEventTare} />
                </div>
              )}
            </div>

            <LazyBoundary fallback={<TabFallback />}>
              {reservationView === 'ticket' ? (
                <ReservationTab
                  preset={reservationPreset}
                  activeOrder={activeOrder}
                  orders={orders}
                  onSelectOrder={setSelectedOrderId}
                  orderLimit={orderLimitFor(rulesOnServer)}
                  maxOrders={orderLimitFor(isLaunched() && !!sessionToken)}
                  serverChecking={cloudOn && !cloud.ready && !cloud.error}
                  onOpenDeliveryCatalog={() => setReservationView('delivery')}
                  onConfirmOrder={handleConfirmOrder}
                  onCancelOrder={handleCancelOrder}
                  isLoggedIn={isLoggedIn}
                  onRequireLogin={handleRequireLogin}
                  onCouponUsed={cloudOn ? cloud.markCouponUsed : undefined}
                  pointBalance={cloudOn && cloud.ready && !cloud.error ? shownBalance : undefined}
                  onSpendPoints={cloudOn && cloud.ready && !cloud.error ? cloud.spendPoints : undefined}
                  onOpenQRCode={isLaunched() && sessionToken ? () => setIsQRCodeModalOpen(true) : undefined}
                  ticketSummary={ticketSummary}
                  bookingGate={bookingGate}
                />
              ) : (
                <EquipTab
                  items={MOCK_EQUIP_ITEMS}
                  cart={selectedCart}
                  onUpdateCart={setSelectedCart}
                  activeOrder={activeOrder}
                  orders={orders}
                  onSelectOrder={setSelectedOrderId}
                  isLoggedIn={isLoggedIn}
                  onRequireLogin={handleRequireLogin}
                  onOpenBookingModal={(initialCart) => {
                    if (initialCart) setSelectedCart(initialCart);
                    setIsEDeliveryModalOpen(true);
                  }}
                />
              )}
            </LazyBoundary>
          </div>
        )}

        {/* イベント */}
        {activeTab === 'events' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-12">
            <LazyBoundary fallback={<TabFallback />}>
              {cloudOn && !cloud.ready ? (
                <div className="text-center text-xs text-[#857D99] py-10">読み込み中…</div>
              ) : newYearPageOpen ? (
                <HatsuhinodePage
                  onBack={() => setNewYearPageOpen(false)}
                  onFinish={() => {
                    setNewYearPageOpen(false);
                    setReservationView('ticket');
                    setActiveTab('reservation');
                  }}
                  orders={orders}
                  // お試し会員の初日の出号は、サーバーの決まり(2列車まで)に合わせて、2件まで
                  orderLimit={sessionToken ? orderLimitFor(rulesOnServer) : MAX_ORDERS_PER_MEMBER}
                  maxOrders={sessionToken ? orderLimitFor(isLaunched()) : MAX_ORDERS_PER_MEMBER}
                  trial={!sessionToken}
                  serverChecking={cloudOn && !cloud.ready && !cloud.error}
                  isLoggedIn={isLoggedIn}
                  onRequireLogin={handleRequireLogin}
                  onConfirmOrder={handleConfirmOrder}
                  pointBalance={cloudOn && cloud.ready && !cloud.error ? shownBalance : undefined}
                  onSpendPoints={cloudOn && cloud.ready && !cloud.error ? cloud.spendPoints : undefined}
                  bookingGate={bookingGate}
                />
              ) : (
                <EventsTab
                  onOpenNewYear={isLaunched() && newYearOpen(Date.now()) ? () => setNewYearPageOpen(true) : undefined}
                  onAddNPoints={(points, title, type) => addEventRewardOnce(points, title, type || 'stamp')}
                  isLoggedIn={isLoggedIn}
                  onRequireLogin={handleRequireLogin}
                  cloudMode={cloudOn}
                  eventTare={isLaunched() ? { joined: eventProgress.joined, cleared: eventProgress.cleared, onOpen: openEventTare } : undefined}
                />
              )}
            </LazyBoundary>
          </div>
        )}

        {/* 設定(下のタブには出さず、ヘッダーのメニューから開く) */}
        {activeTab === 'settings' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-12">
            <LazyBoundary fallback={<TabFallback />}>
              <SettingsTab
                nPointBalance={shownBalance}
                registeredStations={registeredStations}
                onUpdateRegisteredStations={setRegisteredStations}
                onOpenNPointModal={() => setIsNPointModalOpen(true)}
                activeOrder={activeOrder}
                isLoggedIn={isLoggedIn}
                currentUser={shownUser}
                onLoginClick={() => {
                  setLoginReason('NIZAKI IDでログインまたは新規会員登録を行います。');
                  setPendingAction(null);
                  setIsLoginModalOpen(true);
                }}
                onLogout={handleLogout}
                onOpenMyPage={() => setIsMyPageOpen(true)}
              />
            </LazyBoundary>
          </div>
        )}
      </main>

      {/* 5. フッターナビゲーション（タブバー: ホーム, 列車位置, 時刻表, 予約, イベント） */}
      <FooterNav
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        onReselect={handleReselect}
        hasActiveOrder={orders.length > 0}
      />

      {/* この端末で初めて開いたときの画面。案内やアンケートは、この画面のあと */}
      {firstLaunch && (
        <FirstLaunchScreen
          onStart={finishFirst}
          onGoogle={(credential) => openLoginFromFirstLaunch(credential)}
          onEmail={() => openLoginFromFirstLaunch()}
        />
      )}

      {/* NIZAKI 2.0 公開後だけ: 初めての案内と、公開記念ポイントの受け取り */}
      {!firstLaunch && <LaunchWelcome
        cloudOn={cloudOn}
        ready={cloud.ready}
        error={cloud.error}
        claimedEvents={cloud.account?.claimedEvents}
        isLoggedIn={isLoggedIn}
        onClaim={() => cloud.earnEvent(LAUNCH_BONUS_ID)}
        onStep={handleWelcomeStep}
        onClosed={() => {
          if (startTabRef.current) setActiveTab(startTabRef.current);
          startTabRef.current = null;
        }}
        onLogin={() => {
          setLoginReason('NIZAKI IDでログインまたは新規会員登録を行います。');
          setPendingAction(null);
          setIsLoginModalOpen(true);
        }}
        loginOpen={isLoginModalOpen}
        replayKey={welcomeReplayKey}
      />}

      <MenuDrawer
        isOpen={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
        onOpenSettings={() => setActiveTab('settings')}
        onOpenMyPage={() => setIsMyPageOpen(true)}
        onOpenNPoint={() => setIsNPointModalOpen(true)}
        onOpenRouteMap={() => setIsRouteMapModalOpen(true)}
        onOpenLogin={() => {
          setLoginReason('NIZAKI IDでログインまたは新規会員登録を行います。');
          setPendingAction(null);
          setIsLoginModalOpen(true);
        }}
        onOpenGuide={isLaunched() ? () => setWelcomeReplayKey((k) => k + 1) : undefined}
        onOpenNotices={() => {
          setIsNoticeOpen(true);
          notice.markRead(); // 開くと、すべて既読
        }}
        hasNewNotice={notice.hasNew}
        onOpenFeedback={() => setIsFeedbackOpen(true)}
      />
      <NoticeSheet isOpen={isNoticeOpen} notices={notice.notices} onClose={() => setIsNoticeOpen(false)} />
      {/* 毎月の満足度アンケート(10日から月末。月に1回だけ) */}
      {!firstLaunch && <MonthlySurveySheet />}
      <FeedbackSheet
        isOpen={isFeedbackOpen}
        onClose={() => setIsFeedbackOpen(false)}
        defaultScreen={screenOfTab(activeTab)}
        currentScreenLabel={screenOfTab(activeTab)}
        sessionToken={currentUser?.sessionToken}
        loggedIn={isLoggedIn}
      />

      {/* 公開記念イベント(公開後だけ) */}
      {isLaunched() && (
        <LazyOnOpen open={eventTareOpen}>
          {eventTareOpen && (
          <EventTarePage
            owner={eventOwner}
            sessionToken={currentUser?.sessionToken}
            store={eventStore}
            orders={eventOrders}
            onClose={() => {
              setEventTareOpen(false);
              setEventTareTick((n) => n + 1);
            }}
            onReserve={() => {
              setEventTareOpen(false);
              setEventTareTick((n) => n + 1);
              setReservationPreset({ key: Date.now(), expressType: 'meguri', boarding: '東京', destination: '日立', trainCode: '' });
              setReservationView('ticket');
              setActiveTab('reservation');
            }}
            onDemoReward={(points) => addPoints(points, '公開記念イベント', 'stamp')}
            onRewarded={() => void cloud.refresh()}
          />
          )}
        </LazyOnOpen>
      )}

      {/* 今日の一駅 */}
      <LazyOnOpen open={dailyStationOpen}>
        {dailyStationOpen && (
          <DailyStationPage
            today={today}
            member={cloudOn}
            ready={cloud.ready}
            error={cloud.error}
            daily={cloud.account?.dailyStation}
            onClaim={cloud.claimDailyStation}
            onRequireLogin={handleRequireLogin}
            onClose={() => setDailyStationOpen(false)}
          />
        )}
      </LazyOnOpen>

      {/* Interactive Modals */}
      <LazyOnOpen open={isEDeliveryModalOpen}>
        <EDeliveryModal
          isOpen={isEDeliveryModalOpen}
          onClose={() => setIsEDeliveryModalOpen(false)}
          onFinish={() => setReservationView('ticket')}
          equipItems={MOCK_EQUIP_ITEMS}
          onConfirmOrder={handleConfirmOrder}
          initialCart={selectedCart}
          onCartChange={setSelectedCart}
          activeOrder={activeOrder}
          isLoggedIn={isLoggedIn}
          onRequireLogin={handleRequireLogin}
          isCouponUsed={isDeliveryCouponUsed}
          onCouponUsed={markDeliveryCouponUsed}
          pointBalance={cloudOn && cloud.ready && !cloud.error ? shownBalance : undefined}
          onSpendPoints={cloudOn && cloud.ready && !cloud.error ? cloud.spendPoints : undefined}
          pointState={cloudOn ? (cloud.error ? 'unverified' : cloud.ready ? 'ok' : 'checking') : undefined}
          awardsPoints={demoOn || (cloudOn && cloud.ready && !cloud.error)}
          pointPercent={pointPercent}
        />
      </LazyOnOpen>

      {/* 初めての画面の上に出すときは、重なりの順を、その画面より上にする */}
      <div className={firstLaunch ? 'relative z-[85]' : undefined}>
        <LazyOnOpen open={isLoginModalOpen}>
          <LoginModal
            isOpen={isLoginModalOpen}
            onClose={() => {
              setIsLoginModalOpen(false);
              setPendingAction(null);
            }}
            onLogin={handleLogin}
            reason={loginReason}
            startMode={firstLaunch ? 'login' : undefined}
            googleCredential={firstGoogleCredential}
            onGoogleCredentialUsed={() => setFirstGoogleCredential(undefined)}
          />
        </LazyOnOpen>
      </div>

      <LazyOnOpen open={isMyPageOpen}>
        <MyPageModal
          isOpen={isMyPageOpen}
          onClose={() => setIsMyPageOpen(false)}
          currentUser={shownUser}
          balance={shownBalance}
          pointHistory={shownPointHistory}
          activeOrder={activeOrder}
          activeOrders={orders}
          orderHistory={shownOrderHistory}
          hideDeleteAccount={demoOn}
          cloudMode={cloudOn}
          cloudSynced={cloudOn && !!cloud.account && !cloud.error}
          mileage={mileage}
          pointPercent={pointPercent}
          eventCleared={isLaunched() && eventProgress.cleared}
          ticketSummary={ticketSummary}
          onLogout={handleLogout}
          onOpenNPointModal={() => {
            setIsMyPageOpen(false);
            setIsNPointModalOpen(true);
          }}
          onOpenQRCodeModal={() => {
            setIsMyPageOpen(false);
            setIsQRCodeModalOpen(true);
          }}
        />
      </LazyOnOpen>

      <LazyOnOpen open={isNPointModalOpen}>
        <NPointModal
          isOpen={isNPointModalOpen}
          onClose={() => setIsNPointModalOpen(false)}
          balance={shownBalance}
          pointHistory={shownPointHistory}
          currentUser={shownUser}
          onRedeemCode={redeemPointCode}
        />
      </LazyOnOpen>

      <LazyOnOpen open={isRouteMapModalOpen}>
        <RouteMapModal
          isOpen={isRouteMapModalOpen}
          onClose={() => setIsRouteMapModalOpen(false)}
        />
      </LazyOnOpen>

      <LazyOnOpen open={isQRCodeModalOpen}>
        {isLaunched() ? (
          <TicketQRModal
            isOpen={isQRCodeModalOpen}
            onClose={() => setIsQRCodeModalOpen(false)}
            activeOrder={activeOrder}
            orders={orders}
            onSelectOrder={setSelectedOrderId}
            sessionToken={sessionToken}
            onTicketSummary={saveTicketSummary}
          />
        ) : (
          <QRCodeModal
            isOpen={isQRCodeModalOpen}
            onClose={() => setIsQRCodeModalOpen(false)}
            activeOrder={activeOrder}
          />
        )}
      </LazyOnOpen>
    </PhoneContainer>
  );
}
