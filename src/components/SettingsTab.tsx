import React, { lazy, useState, useEffect } from 'react';
import {
  User,
  CreditCard,
  Award,
  Bell,
  Barcode,
  Smartphone,
  Sliders,
  Send,
  ShieldCheck,
  AlertCircle,
  Train,
  ShoppingBag,
  Clock,
  Terminal,
  KeyRound,
  Wrench,
  Bug,
  ShieldAlert,
  LogOut,
  ChevronRight,
} from 'lucide-react';
import { UserAvatar } from './UserAvatar';
import { MyStationRegisterCard, RegisterableStation } from './MyStationRegisterCard';
import { LazyOnOpen } from './LazyOnOpen';
import { LocationSetting } from './LocationSetting';
import { PrivacyPolicyModal } from './PrivacyPolicyModal';
import {
  isNotificationSupported,
  getNotificationPermissionState,
  requestNotificationPermission,
  sendLocalPushNotification,
  isIOSBrowser,
  isStandaloneMode,
} from '../utils/pushNotification';

import { ActiveOrder, UserProfile } from '../types';
import { isLaunched } from '../utils/launch';
import { formatSeats } from '../utils/seatUtils';

// 管理者の画面は大きいので、開くときに読み込む
const AdminConsoleModal = lazy(() => import('./AdminConsoleModal').then((m) => ({ default: m.AdminConsoleModal })));
import { usePushEnabled } from '../utils/notifySettings';
import { useDelayNotifyMode, useDelayNotifyLines, useDelayNotifyMinutes, DELAY_NOTIFY_LINES, DELAY_NOTIFY_MINUTES, DelayNotifyMode } from '../utils/delayNotifySettings';

interface SettingsTabProps {
  nPointBalance: number;
  registeredStations: RegisterableStation[];
  onUpdateRegisteredStations: (stations: RegisterableStation[]) => void;
  onOpenNPointModal: () => void;
  activeOrder?: ActiveOrder | null;
  isLoggedIn?: boolean;
  currentUser?: UserProfile | null;
  onLoginClick?: () => void;
  onLogout?: () => void;
  onOpenMyPage?: () => void;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  nPointBalance,
  registeredStations,
  onUpdateRegisteredStations,
  onOpenNPointModal,
  activeOrder,
  isLoggedIn = false,
  currentUser = null,
  onLoginClick,
  onLogout,
  onOpenMyPage,
}) => {
  // 3. Push Notification Permission State
  const [notifyService, setNotifyService] = usePushEnabled(); // 保存して、遅れの見張りなどにも反映する(マイページのスイッチと同じ設定)
  const [permissionState, setPermissionState] = useState<string>('default');
  const [lastSentTime, setLastSentTime] = useState<string | null>(null);
  // 遅れの知らせ(NIZAKI 2.0。公開後だけ出す)
  const [delayMode, setDelayMode] = useDelayNotifyMode();
  const [delayLines, setDelayLines] = useDelayNotifyLines();
  const [delayMinutes, setDelayMinutes] = useDelayNotifyMinutes();
  const showDelaySetting = isLaunched();

  // 4. Admin Console Modal State
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [isPolicyOpen, setIsPolicyOpen] = useState(false);

  useEffect(() => {
    setPermissionState(getNotificationPermissionState());
  }, []);

  const handleTogglePush = async (enable: boolean) => {
    setNotifyService(enable);

    if (enable) {
      const result = await requestNotificationPermission();
      setPermissionState(result);

      if (result === 'granted') {
        sendLocalPushNotification({
          title: '神埼線アプリ Web Push通知',
          body: '実端末へのプッシュ通知連携が有効化されました！運行遅延や車内注文の通知が届きます。',
          tag: 'kanzaki-welcome',
        }).catch((err) => {
          console.warn('Push notification error:', err);
        });
        setLastSentTime(new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      }
    }
  };

  const handleRequestPermissionManually = async () => {
    const result = await requestNotificationPermission();
    setPermissionState(result);
    if (result === 'granted') {
      setNotifyService(true);
      sendLocalPushNotification({
        title: '神埼線アプリ 通知許可完了',
        body: '端末への通知送信テストに成功しました！',
        tag: 'kanzaki-permission',
      }).catch((err) => {
        console.warn('Push notification error:', err);
      });
      setLastSentTime(new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    }
  };

  // 通知のテスト。見本の内容は、すべて「テスト」と分かる文面にする(実際の運行情報・注文ではない)
  const handleSendTestNotification = (type: 'delay' | 'delivery' | 'express') => {
    let title = '';
    let body = '';
    let tag = '';

    const stationLabel = registeredStations[0]?.name ? `${registeredStations[0].name}駅` : 'マイ駅';

    if (type === 'delay') {
      title = '【テスト通知】遅延情報のお知らせ';
      body = `通知のテストです（${stationLabel}）。実際の運行情報ではありません。`;
      tag = 'kanzaki-delay-alert';
    } else if (type === 'delivery') {
      title = '【テスト通知】車内デリバリーのお知らせ';
      body = activeOrder
        ? `通知のテストです。ご予約席（${activeOrder.carNo}号車 ${formatSeats(activeOrder.seatNo)}）へのお届けの通知は、このように表示されます。`
        : '通知のテストです。お届けの通知は、ご予約のお客様に表示されます。';
      tag = 'kanzaki-delivery-alert';
    } else {
      title = '【テスト通知】発車のお知らせ';
      body = activeOrder
        ? `通知のテストです。ご予約の${activeOrder.trainName}の発車の通知は、このように表示されます。`
        : '通知のテストです。発車の通知は、ご予約のお客様に表示されます。';
      tag = 'kanzaki-express-alert';
    }

    sendLocalPushNotification({ title, body, tag }).catch((err) => {
      console.warn('Test push notification error:', err);
    });
    setLastSentTime(new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  };

  return (
    <div className="space-y-4 text-[#221C35] max-w-xl pc:max-w-[960px] mx-auto p-4 pb-28 animate-fadeIn">
      {/* Compact Header Banner */}
      <div className="bg-gradient-to-r from-[#221C35] via-[#3B1966] to-[#5B21B6] text-white rounded-2xl p-4 shadow-md border border-white/10 relative overflow-hidden">
        <div className="absolute top-0 right-0 -mt-6 -mr-6 w-28 h-28 bg-[#FBBF24]/10 rounded-full blur-2xl pointer-events-none" />
        <div className="relative z-10 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-white leading-snug">
              アプリ設定
            </h2>
            <p className="text-xs text-[#E9D5FF] mt-0.5">
              マイ駅・会員情報・通知を管理
            </p>
          </div>
          <div className="w-8 h-8 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
            <Sliders className="w-4 h-4 text-[#FBBF24]" />
          </div>
        </div>
      </div>

      {/* SECTION 1: マイ駅設定 (最重要) */}
      <section className="space-y-2">
        <div className="flex items-center gap-2 px-1">
          <div className="w-5 h-5 rounded-md bg-[#EFE8FA] flex items-center justify-center shrink-0">
            <User className="w-3.5 h-3.5 text-[#5B21B6]" />
          </div>
          <h3 className="text-xs font-black text-[#221C35]">
            1. マイ駅設定
          </h3>
        </div>

        <div className="bg-white rounded-2xl border border-[#E6E2EE] shadow-xs p-1">
          <MyStationRegisterCard
            registeredStations={registeredStations}
            onUpdateRegisteredStations={(updated) => {
              onUpdateRegisteredStations(updated);
            }}
          />
        </div>
      </section>

      {/* SECTION 2: 会員情報 */}
      <section className="space-y-2">
        <div className="flex items-center gap-2 px-1">
          <div className="w-5 h-5 rounded-md bg-[#EFE8FA] flex items-center justify-center shrink-0">
            <CreditCard className="w-3.5 h-3.5 text-[#5B21B6]" />
          </div>
          <h3 className="text-xs font-black text-[#221C35]">
            2. 会員ステータス
          </h3>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-[#E6E2EE] shadow-xs space-y-3.5">
          {/* NIZAKI ID ログインステータス */}
          {isLoggedIn && currentUser ? (
            <div className="bg-[#F8F7FC] rounded-xl p-3 border border-[#EDE9FE] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0 flex-1 basis-60">
                <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 shadow-2xs ring-2 ring-[#708BD6]/40">
                  <UserAvatar className="w-full h-full" />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                    <span className="text-xs font-bold text-[#221C35] truncate min-w-0">{currentUser.name} 様</span>
                    <span className="text-[10px] bg-[#5B21B6] text-white font-bold px-1.5 py-0.5 rounded font-mono whitespace-nowrap shrink-0">
                      {currentUser.rank}
                    </span>
                  </div>
                  <div className="text-[10px] text-[#6B6380] font-mono truncate">
                    ID: {currentUser.memberId} ・ {currentUser.email}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {onOpenMyPage && (
                  <button
                    type="button"
                    onClick={onOpenMyPage}
                    className="px-2.5 py-1.5 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-bold transition-all cursor-pointer flex items-center gap-1 shadow-2xs"
                    title="マイページ（利用履歴・各種設定）"
                  >
                    <span>マイページ</span>
                    <ChevronRight className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onLogout}
                  className="px-2 py-1.5 rounded-lg border border-[#E5E2EE] hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 text-[#857D99] text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                  title="ログアウト"
                >
                  <LogOut className="w-3.5 h-3.5 text-rose-500" />
                  <span className="hidden sm:inline">ログアウト</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-amber-50/60 rounded-xl p-3 border border-amber-200/80 flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-amber-900 flex items-center gap-1">
                  <User className="w-3.5 h-3.5 text-amber-700" />
                  <span>NIZAKI ID 未ログイン（ゲスト）</span>
                </div>
                <div className="text-[10px] text-amber-800">
                  特急券予約・車内デリバリー・イベントの利用に必須
                </div>
              </div>
              <button
                type="button"
                onClick={onLoginClick}
                className="px-3 py-1.5 rounded-xl bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-bold shadow-xs transition-all cursor-pointer shrink-0"
              >
                ログイン
              </button>
            </div>
          )}

          {/* 会員証 & ポイント - ログインしている時のみ表示 */}
          {isLoggedIn && (
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#F0EEF6]">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-[#5B21B6] shrink-0" />
                <div>
                  <span className="text-xs font-bold text-[#221C35]">N-POINT 会員</span>
                  <span className="ml-1.5 text-xs font-mono font-bold text-[#5B21B6]">
                    ({nPointBalance.toLocaleString()} pt)
                  </span>
                  <span className="ml-2 text-[10px] bg-[#EFE8FA] text-[#5B21B6] font-bold px-2 py-0.5 rounded-full border border-[#DDD6FE]">
                    {currentUser?.rank ?? ''}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenNPointModal}
                className="px-3 py-1.5 rounded-xl bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
              >
                <Barcode className="w-3.5 h-3.5" />
                <span>デジタル会員証</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* SECTION 3: Web Push API / Service Worker 運行情報・お知らせ通知 */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <div className="w-5 h-5 rounded-md bg-[#EFE8FA] flex items-center justify-center shrink-0">
              <Bell className="w-3.5 h-3.5 text-[#5B21B6]" />
            </div>
            <h3 className="text-xs font-black text-[#221C35]">
              3. Web Push API / 実端末通知設定
            </h3>
          </div>

          {/* Browser Notification Status Badge */}
          {permissionState === 'granted' ? (
            <span className="text-[10px] font-bold px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-emerald-600" />
              <span>通知許可済み (Service Worker有効)</span>
            </span>
          ) : permissionState === 'denied' ? (
            <span className="text-[10px] font-bold px-2 py-0.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-full flex items-center gap-1">
              <AlertCircle className="w-3 h-3 text-rose-600" />
              <span>ブラウザでブロック中</span>
            </span>
          ) : (
            <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded-full">
              未許可 (タップして許可)
            </span>
          )}
        </div>

        <div className="bg-white rounded-2xl p-4 border border-[#E6E2EE] shadow-xs space-y-3.5">
          {/* Push Switch Row */}
          <div className="flex items-center justify-between gap-3 border-b border-[#F0EEF6] pb-3">
            <div>
              <div className="text-xs font-bold text-[#221C35]">
                運行遅延・お知らせリアルタイム通知
              </div>
            </div>

            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={notifyService && permissionState === 'granted'}
                onChange={(e) => handleTogglePush(e.target.checked)}
                aria-label="運行遅延・お知らせリアルタイム通知"
                className="sr-only peer"
              />
              <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#5B21B6]"></div>
            </label>
          </div>

          {/* 遅れの知らせ(公開後): 見張る範囲を選ぶ */}
          {showDelaySetting && (
            <div id="delay-setting" className="space-y-1.5 border-b border-[#F0EEF6] pb-3">
              <div className="text-xs font-bold text-[#221C35]">列車の遅れの知らせ</div>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#E6E2EE]" role="radiogroup" aria-label="列車の遅れの知らせ">
                {([
                  ['all', 'すべて'],
                  ['lines', '路線'],
                  ['off', 'オフ'],
                ] as [DelayNotifyMode, string][]).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={delayMode === value}
                    onClick={() => setDelayMode(value)}
                    className={`py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      delayMode === value ? 'bg-white text-[#5B21B6] shadow-xs' : 'text-[#6B6380] hover:text-[#221C35]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {delayMode === 'lines' && (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="知らせる路線">
                  {DELAY_NOTIFY_LINES.map((l) => {
                    const on = delayLines.includes(l.id);
                    return (
                      <button
                        key={l.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setDelayLines(on ? delayLines.filter((id) => id !== l.id) : [...delayLines, l.id])}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-bold cursor-pointer transition-all ${
                          on ? 'border-[#5B21B6] bg-[#F3EEFC] text-[#221C35]' : 'border-[#E6E2EE] bg-white text-[#6B6380]'
                        }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: l.color }} />
                        {l.name}
                      </button>
                    );
                  })}
                </div>
              )}
              {delayMode !== 'off' && (
                <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#E6E2EE]" role="radiogroup" aria-label="何分以上の遅れを知らせるか">
                  {DELAY_NOTIFY_MINUTES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={delayMinutes === m}
                      onClick={() => setDelayMinutes(m)}
                      className={`py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        delayMinutes === m ? 'bg-white text-[#5B21B6] shadow-xs' : 'text-[#6B6380] hover:text-[#221C35]'
                      }`}
                    >
                      {m}分以上
                    </button>
                  ))}
                </div>
              )}
              <p className="text-[10px] text-[#857D99] leading-relaxed">
                アプリを開いているあいだ、どの画面を見ていても、遅れを知らせます。アプリを閉じているあいだは、知らせられません。
              </p>
            </div>
          )}

          {/* iOS Safari Guidance Box */}
          {isIOSBrowser() && !isStandaloneMode() && (
            <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-3 text-xs text-[#92400E] space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <Smartphone className="w-4 h-4 text-[#D97706]" />
                <span>iPhone Safariをご利用の場合</span>
              </div>
              <p className="text-[11px] leading-relaxed">
                iOSの仕様上、通知の受取にはSafari共有ボタン（↑）から「ホーム画面に追加」を行ってアプリを起動してください。
              </p>
            </div>
          )}

          {/* Request Permission Button if not granted */}
          {permissionState !== 'granted' && (
            <div className="bg-[#FAF8FE] border border-[#DDD6FE] rounded-xl p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
              <div className="text-xs text-[#4C1D95] font-medium">
                通知の受信許可が必要です
              </div>
              <button
                onClick={handleRequestPermissionManually}
                className="px-3 py-1.5 bg-[#5B21B6] hover:bg-[#4C1D95] text-white font-bold text-xs rounded-lg shrink-0 flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5 text-[#FBBF24]" />
                <span>端末の通知を許可する</span>
              </button>
            </div>
          )}

          {/* Real Device Test Push Buttons */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#221C35] flex items-center gap-1.5">
                <Send className="w-3.5 h-3.5 text-[#5B21B6]" />
                <span>通知テスト送信</span>
              </span>
              {lastSentTime && (
                <span className="text-[10px] font-mono text-emerald-600 font-bold">
                  送信完了: {lastSentTime}
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                onClick={() => handleSendTestNotification('delay')}
                className="p-2.5 rounded-xl border border-[#E6E2EE] hover:border-[#5B21B6] bg-[#F4F3F8] hover:bg-[#EFE8FA] text-[#221C35] hover:text-[#5B21B6] transition-all text-xs font-bold flex flex-col items-center text-center gap-1 cursor-pointer"
              >
                <Train className="w-4 h-4 text-rose-500" />
                <span>遅延速報テスト</span>
              </button>

              <button
                onClick={() => handleSendTestNotification('delivery')}
                className="p-2.5 rounded-xl border border-[#E6E2EE] hover:border-[#5B21B6] bg-[#F4F3F8] hover:bg-[#EFE8FA] text-[#221C35] hover:text-[#5B21B6] transition-all text-xs font-bold flex flex-col items-center text-center gap-1 cursor-pointer"
              >
                <ShoppingBag className="w-4 h-4 text-emerald-600" />
                <span>お届け完了テスト</span>
              </button>

              <button
                onClick={() => handleSendTestNotification('express')}
                className="p-2.5 rounded-xl border border-[#E6E2EE] hover:border-[#5B21B6] bg-[#F4F3F8] hover:bg-[#EFE8FA] text-[#221C35] hover:text-[#5B21B6] transition-all text-xs font-bold flex flex-col items-center text-center gap-1 cursor-pointer"
              >
                <Clock className="w-4 h-4 text-amber-500" />
                <span>特急発車リマインド</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 4: 位置情報(最寄り駅に使う。許可の状態と、許可するボタン) */}
      <LocationSetting />

      {/* SECTION 5: 規約(ログインしていなくても読める) */}
      <section className="space-y-2">
        <div className="flex items-center gap-2 px-1">
          <div className="w-5 h-5 rounded-md bg-[#EFE8FA] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 text-[#5B21B6]" />
          </div>
          <h3 className="text-xs font-black text-[#221C35]">5. 規約</h3>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-[#E6E2EE] shadow-xs">
          <button
            type="button"
            onClick={() => setIsPolicyOpen(true)}
            className="w-full px-3 py-2 bg-[#5B21B6] hover:bg-[#4C1D95] text-white font-bold text-xs rounded-lg flex items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#FBBF24]" />
            <span>プライバシーポリシー・会員規約</span>
          </button>
        </div>
      </section>
      <PrivacyPolicyModal isOpen={isPolicyOpen} onClose={() => setIsPolicyOpen(false)} />

      {/* 管理者用設定・システム診断を開くボタン (公開後は出さない。入口は、下のバージョン表示のタップだけ) */}
      {!isLaunched() && (
        <div className="pt-2">
          <button
            onClick={() => setIsAdminModalOpen(true)}
            className="w-full py-2.5 px-3 bg-[#F6F5FA] hover:bg-[#EFE8FA] border border-[#E3DFED] hover:border-[#CBD5E1] text-[#475569] hover:text-[#1E293B] font-medium text-xs rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99]"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#64748B]" />
            <span>管理者用設定・システム診断（パスコード保護）</span>
          </button>
        </div>
      )}

      {/* App Version Info (Clickable for Admin Mode) */}
      <div className="text-center pt-2 space-y-0.5">
        <button
          onClick={() => setIsAdminModalOpen(true)}
          className="text-[10px] font-medium text-[#6B6380] hover:text-[#5B21B6] transition-colors cursor-pointer"
          title="管理者コンソールを開く"
        >
          神埼線アプリ v{__APP_VERSION__}
        </button>
        <p className="text-[9px] text-[#857D99]">© Nizaki Electric Railway Co., Ltd.</p>
      </div>

      {/* 管理者用システムコンソールモーダル */}
      <LazyOnOpen open={isAdminModalOpen}>
        <AdminConsoleModal
          isOpen={isAdminModalOpen}
          onClose={() => setIsAdminModalOpen(false)}
        />
      </LazyOnOpen>
    </div>
  );
};
