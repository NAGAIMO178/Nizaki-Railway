import React, { useEffect, useState } from 'react';
import { FoldButton, foldList } from './FoldButton';
import {
  X,
  LogOut,
  Train,
  ShoppingBag,
  Sparkles,
  Coins,
  ShieldCheck,
  Bell,
  ChevronRight,
  QrCode,
  Calendar,
  Clock,
  Ticket,
  CheckCircle2,
  AlertCircle,
  Award,
  Trash2,
} from 'lucide-react';
import { UserAvatar } from './UserAvatar';
import { PasswordInput } from './PasswordInput';
import { UserProfile, ActiveOrder, PointHistoryItem, AccountActivityItem, OrderHistoryItem } from '../types';
import { isNewYearTrain, NEW_YEAR_DATE_LABEL } from '../utils/newYearTrain';
import { logoutNoticeText } from '../utils/logoutNotice';
import { deleteAccount, deleteAccountWithGoogle } from '../utils/accountApi';
import { GoogleSignInButton } from './GoogleSignInButton';
import { isLineBrowser } from '../utils/googleIdentity';
import { MileageCard } from './MileageCard';
import type { Mileage } from '../utils/mileage';
import { formatSeats, getSeatClassLabel, seatTitle } from '../utils/seatUtils';
import { usePushEnabled } from '../utils/notifySettings';
import { parseActivityTime, sortNewestFirst, UPCOMING_AT } from '../utils/activityOrder';
import { isLaunched } from '../utils/launch';
import { EVENT_TARE } from '../utils/eventTare';
import { TicketSummary, ticketBadgeLabel } from '../utils/ticketApi';
import { calcReservationPoints } from '../utils/points';
import { formatJoinDate } from '../utils/joinDate';
import { ledgerDateText, ledgerDateTimeText, otherDayLabel } from '../utils/jstDate';
import { pointTitleText } from '../utils/pointTitle';
import { PrivacyPolicyModal } from './PrivacyPolicyModal';

import { useBackClose } from '../utils/backClose';
interface MyPageModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile | null;
  balance: number;
  pointHistory: PointHistoryItem[];
  activeOrder: ActiveOrder | null;
  activeOrders?: ActiveOrder[]; // 持っている予約すべて(利用履歴に並べる)。無ければ、activeOrder だけ
  orderHistory: OrderHistoryItem[];
  onLogout: (opts?: { accountDeleted?: boolean }) => void;
  onOpenNPointModal: () => void;
  onOpenQRCodeModal: () => void;
  // 公開後のデモ会員は、アカウント削除を出さない
  hideDeleteAccount?: boolean;
  // 公開後で、ログイン証のある会員(記録はサーバーが持つ)
  cloudMode?: boolean;
  // 公開後で、サーバーとの同期が済んでいる(ログアウトで、端末の控えが消え、ログインし直すと、サーバーから戻る)
  cloudSynced?: boolean;
  // マイレージと乗車記録(公開後のクラウドの会員だけ)
  mileage?: Mileage | null;
  pointPercent?: number; // 還元率(ランクで決まる。省くと3%)
  // QR乗車券の状態(公開後。予約のバナーに、「利用済み」の札を出す)
  ticketSummary?: TicketSummary | null;
  // 公開記念イベント「幻のタレ事件」を、クリア済みの会員か(クリア済みのときだけ、上のカードに名札を出す。判定は、イベントの画面と同じ印)
  eventCleared?: boolean;
}

export const MyPageModal: React.FC<MyPageModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  balance,
  pointHistory,
  activeOrder,
  activeOrders,
  orderHistory,
  onLogout,
  onOpenNPointModal,
  onOpenQRCodeModal,
  hideDeleteAccount = false,
  cloudMode = false,
  cloudSynced = false,
  mileage = null,
  pointPercent,
  eventCleared = false,
  ticketSummary = null,
}) => {
  const ticketLabel = ticketBadgeLabel(ticketSummary);
  const [activeHistoryTab, setActiveHistoryTab] = useState<'all' | 'ticket' | 'delivery' | 'event' | 'point'>('all');
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [isPolicyOpen, setIsPolicyOpen] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = usePushEnabled(); // 保存して、通知の見張りに反映する(設定のスイッチと同じ設定)

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [googleCredential, setGoogleCredential] = useState(''); // パスワードのない会員の、削除の本人確認
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // 利用履歴は、最初は5件。分類を切り替えたとき・画面を閉じたときは、畳んだ状態に戻す
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => {
    if (!isOpen) setHistoryOpen(false);
  }, [isOpen]);

  useBackClose(isOpen && !!currentUser, onClose, 'mypage');
  if (!isOpen || !currentUser) return null;

  const handleDeleteAccount = async () => {
    // Google で登録した会員は、パスワードの代わりに、Google で本人確認する
    const byGoogle = !!currentUser.noPassword;
    if (byGoogle ? !googleCredential : !deletePassword) {
      setDeleteError(byGoogle ? '確認のため、Googleアカウントを選んでください。' : '確認のため、パスワードを入力してください。');
      return;
    }

    setIsDeleting(true);
    setDeleteError(null);
    try {
      const result = byGoogle
        ? await deleteAccountWithGoogle(googleCredential, currentUser.sessionToken ?? '')
        : await deleteAccount(currentUser.email, deletePassword);
      if (result.status === 'success') {
        onLogout({ accountDeleted: true });
        setShowDeleteConfirm(false);
        setDeletePassword('');
        setGoogleCredential('');
        onClose();
      } else {
        setDeleteError(result.message || 'パスワードが正しくありません。');
      }
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : '削除中にエラーが発生しました。');
    } finally {
      setIsDeleting(false);
    }
  };

  // これからの予約の日。乗車日が今日でなければ日付を出す(例: 1/1 乗車予定)。今日と、乗車日の無い古い予約は「本日」
  const upcomingText = (reservedDate: string | undefined, what: string) => {
    const day = otherDayLabel(reservedDate);
    return day ? `${day} ${what}` : `本日${what}`;
  };

  // 動的なアカウント利用履歴データの生成
  const liveOrders = activeOrders ?? (activeOrder ? [activeOrder] : []);
  const unsortedActivities: AccountActivityItem[] = [
    // 1. アクティブな特急券予約
    ...liveOrders.map((o) => ({
        id: `act_ticket_${o.orderId}`,
        category: 'ticket' as const,
        title: `${o.trainName} ${seatTitle(o.carNo, o.seatNo)}`,
        subtitle: `${o.boardingStation || '—'} (${o.departureTime || '—'}) → ${o.destinationStation || '—'} (${o.arrivalTime || '—'})`,
        date: upcomingText(o.reservedDate, '乗車予定'),
        at: UPCOMING_AT,
        status: '予約確定・乗車前',
        statusColor: 'emerald',
        amount: `¥${o.totalPrice.toLocaleString()}`,
        // 公開後: 付いたポイント(予約全体。デリバリーの分も含む)を出す。公開前は、これまでの表示
        pointsEarned: isLaunched()
          ? (o.earnedPoints ?? (o.totalPrice > 0 ? calcReservationPoints(o.totalPrice, pointPercent) : 0))
          : Math.floor(o.totalPrice * 0.03),
        details: {
          座席種別: getSeatClassLabel(o.seatType),
          予約番号: o.orderId,
        },
    })),
    // 2. 直近の車内デリバリー
    ...liveOrders
      .filter((o) => o.items && o.items.length > 0)
      .map((o) => ({
          id: `act_del_${o.orderId}`,
          category: 'delivery' as const,
          title: `車内デリバリー注文 (${o.items.length}商品)`,
          subtitle: `${o.items.map((i) => i.item.name).join('、')} (${o.deliveryStation}発車後にお届け)`,
          date: upcomingText(o.reservedDate, 'デリバリー予定'),
          at: UPCOMING_AT,
          status: o.status === 'delivered' ? 'お届け済み' : o.status === 'delivering' ? '配達中' : '準備中',
          statusColor: 'purple',
          amount: `¥${Math.max(0, o.items.reduce((sum, i) => sum + i.item.price * i.quantity, 0) - (o.itemDiscount || 0)).toLocaleString()}`,
          pointsEarned: isLaunched() ? undefined : 50, // 公開後は、予約の行にまとめて出す
      })),
    // 3. 終了した予約(乗車済み・キャンセル)。特急券とデリバリーに分けて表示する
    ...orderHistory.flatMap((h): AccountActivityItem[] => {
      const done = h.result === 'completed';
      const date = h.reservedDate ? String(ledgerDateText(h.reservedDate, '/')).replace(/-/g, '/') : '';
      const deliveryTotal = Math.max(0, h.items.reduce((sum, i) => sum + i.price * i.quantity, 0) - (h.itemDiscount || 0));
      const list: AccountActivityItem[] = [
        {
          id: `act_hist_ticket_${h.orderId}`,
          category: 'ticket',
          title: `${h.trainName} ${seatTitle(h.carNo, h.seatNo)}`,
          subtitle: `${h.boardingStation || ''} (${h.departureTime || ''}) → ${h.destinationStation || ''} (${h.arrivalTime || ''})`,
          date,
          at: parseActivityTime(h.reservedDate, h.departureTime),
          status: done ? '乗車済み' : 'キャンセル',
          statusColor: done ? 'indigo' : 'slate',
          amount: `¥${h.ticketPrice.toLocaleString()}`,
          details: { 予約番号: h.orderId },
        },
      ];
      if (h.items.length > 0) {
        list.push({
          id: `act_hist_del_${h.orderId}`,
          category: 'delivery',
          title: `車内デリバリー注文 (${h.items.length}商品)`,
          subtitle: h.items.map((i) => i.name).join('、'),
          date,
          at: parseActivityTime(h.reservedDate, h.departureTime),
          status: done ? '利用済み' : 'キャンセル',
          statusColor: done ? 'indigo' : 'slate',
          amount: `¥${deliveryTotal.toLocaleString()}`,
        });
      }
      return list;
    }),
    // 4. N-POINT獲得・登録ボーナス(謎解きイベントの報酬・制覇コードは「イベント」にも表示。登録ボーナスは対象外)
    ...pointHistory.map((p) => {
      const isEventReward = (p.type === 'stamp' || p.type === 'coupon') && !String(p.id || '').startsWith('pt_init_');
      return {
        id: `act_pt_${p.id}`,
        category: (isEventReward ? 'event' : 'point') as 'event' | 'point',
        title: pointTitleText(p.title),
        subtitle: isEventReward ? 'イベント報酬 (N-POINT付与)' : p.points < 0 ? 'N-POINT 取消' : `N-POINT 獲得・付与`,
        date: ledgerDateTimeText(p.date),
        at: parseActivityTime(p.date),
        status: p.points < 0 ? '取消' : '付与済',
        statusColor: p.points < 0 ? 'slate' : isEventReward ? 'indigo' : 'amber',
        amount: `${p.points < 0 ? '−' : '+'}${Math.abs(p.points)} pt`,
      };
    }),
  ];

  // 予約・デリバリー・ポイントを、まとめて、日時の新しい順に(これから乗る予約は、いちばん上)
  const activities = sortNewestFirst(unsortedActivities);

  // 「ポイント」タブにはイベント報酬のポイントも含める
  const filteredActivities = activities.filter((act) => {
    if (activeHistoryTab === 'all') return true;
    if (activeHistoryTab === 'point') return act.category === 'point' || act.category === 'event';
    return act.category === activeHistoryTab;
  });
  const history = foldList(filteredActivities, historyOpen);

  const getRankBadgeStyle = (rank: string) => {
    switch (rank) {
      case 'ダイヤモンド':
        return 'bg-gradient-to-r from-sky-500 to-indigo-600 text-white shadow-xs';
      case 'プラチナ':
        return 'bg-gradient-to-r from-cyan-100 to-slate-300 text-slate-800 shadow-xs';
      case 'ゴールド':
        return 'bg-gradient-to-r from-amber-500 to-amber-700 text-white shadow-xs';
      case 'シルバー':
        return 'bg-gradient-to-r from-[#5B21B6] to-[#7C3AED] text-white shadow-xs';
      default:
        return 'bg-slate-200 text-slate-700';
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-fadeIn">
      <div
        className="w-full max-w-lg bg-[#F8F7FB] rounded-3xl shadow-2xl border border-white/60 overflow-hidden flex flex-col max-h-[90vh] animate-scaleUp pc:max-w-[640px] pc:max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Top Header */}
        <div className="bg-white px-5 py-4 border-b border-[#E8E4F0] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <UserAvatar className="w-7 h-7 shrink-0" />
            <div>
              <h2 className="text-base font-extrabold text-[#221C35] tracking-tight">
                NIZAKI ID マイページ
              </h2>
              <p className="text-[11px] text-[#6B6380]">
                会員情報・アカウント利用履歴・各種設定
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 transition-all flex items-center justify-center cursor-pointer"
            title="閉じる"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* 1. Profile Hero Card */}
          <div className="bg-gradient-to-br from-[#2D1B69] via-[#3B207D] to-[#1E1145] text-white p-5 rounded-2xl shadow-md relative overflow-hidden">
            {/* Background Accent Gradients */}
            <div className="absolute -top-12 -right-12 w-40 h-40 bg-purple-500/20 rounded-full blur-2xl pointer-events-none" />
            <div className="absolute -bottom-8 -left-8 w-32 h-32 bg-amber-500/15 rounded-full blur-xl pointer-events-none" />

            <div className="relative z-10 flex flex-col sm:flex-row items-center sm:items-start gap-4">
              {/* User Avatar with Ring */}
              <div className="relative shrink-0">
                <div className="w-18 h-18 rounded-full ring-4 ring-white/20 p-0.5 bg-white/10 shadow-lg flex items-center justify-center overflow-hidden">
                  <UserAvatar className="w-full h-full" size={72} />
                </div>
                <div className="absolute bottom-0 right-0 w-5 h-5 bg-emerald-500 ring-2 ring-[#2D1B69] rounded-full flex items-center justify-center">
                  <ShieldCheck className="w-3 h-3 text-white" />
                </div>
              </div>

              {/* User Details */}
              <div className="flex-1 text-center sm:text-left min-w-0">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <span className="text-lg font-black tracking-tight truncate max-w-[200px]">
                    {currentUser.name}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ${getRankBadgeStyle(
                      currentUser.rank
                    )}`}
                  >
                    {currentUser.rank}会員
                  </span>
                </div>

                <div className="text-xs text-purple-200/90 font-mono mt-1 truncate">
                  {currentUser.email}
                </div>

                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-1 text-[11px] text-purple-300/80 font-mono mt-2">
                  <div>会員番号: <span className="text-white font-bold">{currentUser.memberId}</span></div>
                  <div>入会日: <span className="text-white">{formatJoinDate(currentUser.joinDate)}</span></div>
                </div>
                {eventCleared && (
                  // イベントの特設ページの名札と、同じ色・形の小さな札。会員番号・入会日のすぐ下(上の文字・アバターの位置は、動かない)
                  <div className="mt-2">
                    <span className="inline-block whitespace-nowrap rounded-full border border-amber-500/50 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-400">{EVENT_TARE.tagName}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 2. N-POINT */}
          <div className="grid grid-cols-1 gap-2.5">
            {/* N-POINT */}
            <button
              type="button"
              onClick={onOpenNPointModal}
              className="bg-white p-3 rounded-xl border border-[#E6E2EE] hover:border-[#5B21B6] transition-all text-left shadow-2xs cursor-pointer group"
            >
              <div className="flex items-center justify-between text-[#857B98] text-[10px] font-bold">
                <span>N-POINT</span>
                <Coins className="w-3.5 h-3.5 text-amber-500" />
              </div>
              <div className="text-lg font-extrabold text-[#221C35] font-mono mt-1 group-hover:text-[#5B21B6] transition-colors">
                {balance.toLocaleString()}
                <span className="text-xs font-normal text-slate-500 ml-0.5">pt</span>
              </div>
              <div className="text-[10px] text-[#5B21B6] font-bold mt-1 flex items-center gap-0.5">
                <span>会員証表示</span>
                <ChevronRight className="w-2.5 h-2.5" />
              </div>
            </button>
          </div>

          {/* マイレージ・乗車記録(公開後) */}
          {mileage && <MileageCard mileage={mileage} />}

          {/* Active Order Quick Banner if available */}
          {activeOrder && (
            <div className="bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 rounded-xl p-3 flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Ticket className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-xs font-extrabold text-emerald-950 truncate">{activeOrder.trainName}</div>
                <div className="text-[11px] text-emerald-800 font-medium truncate">
                  {activeOrder.boardingStation} → {activeOrder.destinationStation} ({isNewYearTrain(activeOrder.trainName) && `${NEW_YEAR_DATE_LABEL} `}{activeOrder.departureTime}発)
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-800 font-medium">
                  <span className="truncate">
                    {activeOrder.carNo}号車 {formatSeats(activeOrder.seatNo)}
                  </span>
                  {ticketLabel ? (
                    <span className="shrink-0 text-[11px] bg-[#3F3A4D] text-white font-bold px-1.5 py-0.5 rounded">{ticketLabel}</span>
                  ) : (
                    <span className="shrink-0 text-[11px] bg-emerald-600 text-white font-bold px-1.5 py-0.5 rounded">{otherDayLabel(activeOrder.reservedDate) ?? '本日'}有効</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenQRCodeModal}
                className="shrink-0 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all shadow-xs flex items-center gap-1 cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>QR特急券</span>
              </button>
            </div>
          )}

          {/* 3. Account Activity & History Section (アカウント利用履歴) */}
          <div className="bg-white rounded-2xl border border-[#E6E2EE] p-4 shadow-2xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-[#221C35] flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-[#5B21B6]" />
                  <span>アカウント利用履歴</span>
                </h3>
                <p className="text-[11px] text-[#716986]">
                  特急予約、車内デリバリー、イベント参加、ポイント履歴
                </p>
              </div>

              {/* Tab Filter Chips */}
              <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
                {[
                  { key: 'all', label: 'すべて' },
                  { key: 'ticket', label: '特急券' },
                  { key: 'delivery', label: 'デリバリー' },
                  { key: 'event', label: 'イベント' },
                  { key: 'point', label: 'ポイント' },
                ].map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => {
                      setActiveHistoryTab(t.key as any);
                      setHistoryOpen(false);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                      activeHistoryTab === t.key
                        ? 'bg-[#5B21B6] text-white shadow-2xs'
                        : 'bg-slate-100 hover:bg-slate-200 text-[#6B6380]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Activities List */}
            <div className="space-y-2.5 pt-1">
              {filteredActivities.length === 0 ? (
                <div className="py-8 text-center text-slate-400 text-xs">
                  該当する履歴はありません
                </div>
              ) : (
                history.shown.map((act) => {
                  const getIcon = () => {
                    switch (act.category) {
                      case 'ticket':
                        return <Train className="w-4 h-4 text-[#5B21B6]" />;
                      case 'delivery':
                        return <ShoppingBag className="w-4 h-4 text-purple-600" />;
                      case 'event':
                        return <Award className="w-4 h-4 text-indigo-600" />;
                      case 'point':
                        return <Coins className="w-4 h-4 text-amber-500" />;
                    }
                  };

                  const getBadgeColor = () => {
                    switch (act.statusColor) {
                      case 'emerald':
                        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
                      case 'purple':
                        return 'bg-purple-100 text-purple-800 border-purple-200';
                      case 'indigo':
                        return 'bg-indigo-100 text-indigo-800 border-indigo-200';
                      case 'amber':
                        return 'bg-amber-100 text-amber-800 border-amber-200';
                      default:
                        return 'bg-slate-100 text-slate-700 border-slate-200';
                    }
                  };

                  return (
                    <div
                      key={act.id}
                      className="p-3 rounded-xl bg-[#FBFBFE] hover:bg-[#F3EFFC] border border-[#EAE6F2] transition-colors flex items-start justify-between gap-3"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-white border border-[#E0DAEB] flex items-center justify-center shrink-0 shadow-2xs mt-0.5">
                          {getIcon()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-[#221C35] truncate max-w-[200px] sm:max-w-xs">
                              {act.title}
                            </span>
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.2 rounded border ${getBadgeColor()}`}
                            >
                              {act.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#716986] truncate mt-0.5">
                            {act.subtitle}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono mt-1">
                            {act.date}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        {act.amount && (
                          <div className="text-xs font-black text-[#221C35] font-mono">
                            {act.amount}
                          </div>
                        )}
                        {act.pointsEarned && (
                          <div className="text-[10px] text-amber-600 font-bold mt-0.5">
                            +{act.pointsEarned} pt獲得
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              {history.foldable && <FoldButton open={historyOpen} rest={history.rest} onToggle={() => setHistoryOpen((v) => !v)} />}
            </div>
          </div>

          {/* 4. Account Settings & Security Details */}
          <div className="bg-white rounded-2xl border border-[#E6E2EE] p-4 shadow-2xs space-y-3">
            <h3 className="text-sm font-extrabold text-[#221C35] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>アカウント設定・連携サービス</span>
            </h3>

            <div className="space-y-2 text-xs">
              {/* Notifications */}
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#F9F8FC] border border-[#ECE8F4]">
                <div className="flex items-center gap-2.5">
                  <Bell className="w-4 h-4 text-amber-600" />
                  <div>
                    <div className="font-bold text-[#221C35]">運行情報・デリバリーお届け通知</div>
                    <div className="text-[10px] text-[#716986]">発車5分前案内・車内座席お届け通知</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setNotificationsEnabled(!notificationsEnabled)}
                  aria-pressed={notificationsEnabled}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-all cursor-pointer ${
                    notificationsEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {notificationsEnabled ? '受信中' : '停止中'}
                </button>
              </div>

              {/* Password Manager */}
              <div className="p-2.5 rounded-xl bg-[#F9F8FC] border border-[#ECE8F4] flex items-center justify-between">
                <div>
                  <div className="font-bold text-[#221C35] flex items-center gap-1.5">
                    <span>パスワードマネージャー</span>
                  </div>
                  <div className="text-[10px] text-[#716986] mt-0.5">
                    ログイン画面はブラウザのパスワード自動入力に対応しています
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 5. Logout Section (マイページ内で選択可能) */}
          <div className="pt-2">
            {!showLogoutConfirm ? (
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(true)}
                className="w-full py-3.5 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 hover:border-rose-300 text-rose-700 font-bold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer shadow-2xs"
              >
                <LogOut className="w-4 h-4 text-rose-600" />
                <span>NIZAKI IDからログアウト</span>
              </button>
            ) : (
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 space-y-3 animate-fadeIn">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-xs font-bold text-rose-950">
                      ログアウトの確認
                    </h4>
                    <p className="text-[11px] text-rose-800 mt-1 leading-relaxed">
                      {logoutNoticeText(cloudSynced, balance, currentUser.email)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowLogoutConfirm(false)}
                    className="flex-1 py-2 px-3 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold text-xs transition-all cursor-pointer"
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onLogout();
                      setShowLogoutConfirm(false);
                      onClose();
                    }}
                    className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>ログアウトする</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 6. Delete Account Section */}
          {!hideDeleteAccount && (
          <div className="pt-2">
            {!showDeleteConfirm ? (
              <button
                type="button"
                onClick={() => {
                  setShowDeleteConfirm(true);
                  setDeleteError(null);
                  setDeletePassword('');
                  setGoogleCredential('');
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-transparent hover:bg-rose-50 border border-transparent hover:border-rose-200 text-rose-400 hover:text-rose-600 font-bold text-[11px] transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>NIZAKI IDを削除する</span>
              </button>
            ) : (
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-300 space-y-3 animate-fadeIn">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-xs font-bold text-rose-950">
                      アカウント削除の確認
                    </h4>
                    <p className="text-[11px] text-rose-800 mt-1 leading-relaxed">
                      {cloudMode
                        ? 'この操作は取り消せません。メールアドレスやパスワードなどの会員情報に加えて、N-POINT（' + balance.toLocaleString() + 'pt）・ポイントの履歴・使用済みクーポン・ミステリーの記録が、サーバーから削除されます。'
                        : 'この操作は取り消せません。メールアドレスやパスワードなどの会員情報がサーバーから削除されます。この端末に保存されているN-POINT（' + balance.toLocaleString() + 'pt）や予約の記録は端末内に残ります（ブラウザのデータ削除で消えます）。'}
                      {!currentUser.noPassword
                        ? '続行するには、確認のためパスワードを入力してください。'
                        : isLineBrowser(typeof navigator !== 'undefined' ? navigator.userAgent : '')
                        ? 'LINEの画面では削除できません。SafariやChromeで開いてください。'
                        : '続行するには、下のボタンでGoogleアカウントを選んでから、削除してください。'}
                    </p>
                  </div>
                </div>

                {deleteError && (
                  <div className="p-2 rounded-lg bg-rose-100 border border-rose-300 text-rose-700 text-[11px] font-medium">
                    {deleteError}
                  </div>
                )}

                {currentUser.noPassword ? (
                  <GoogleSignInButton
                    text="continue_with"
                    onCredential={(credential) => {
                      setGoogleCredential(credential);
                      setDeleteError(null);
                    }}
                  />
                ) : (
                  <PasswordInput
                    tone="rose"
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    placeholder="パスワードを入力"
                  />
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowDeleteConfirm(false);
                      setDeletePassword('');
                      setGoogleCredential('');
                      setDeleteError(null);
                    }}
                    disabled={isDeleting}
                    className="flex-1 py-2 px-3 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold text-xs transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteAccount}
                    disabled={isDeleting || (!!currentUser.noPassword && !googleCredential)}
                    className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isDeleting ? '削除中...' : '完全に削除する'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="bg-white px-5 py-3 border-t border-[#E8E4F0] flex items-center justify-between text-xs text-[#8A829D] shrink-0">
          <div className="flex items-center gap-3">
            <span className="font-mono text-[10px]">NIZAKI ID SERVICE ver {__APP_VERSION__.split('.').slice(0, 2).join('.')}</span>
            <button
              type="button"
              onClick={() => setIsPolicyOpen(true)}
              className="text-[10px] text-[#5B21B6] font-bold underline cursor-pointer"
            >
              プライバシーポリシー
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-all cursor-pointer"
          >
            閉じる
          </button>
        </div>
      </div>
      <PrivacyPolicyModal isOpen={isPolicyOpen} onClose={() => setIsPolicyOpen(false)} />
    </div>
  );
};
