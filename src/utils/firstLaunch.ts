// アプリを、その端末で初めて開いたときの画面(会員登録せずに始める・会員登録する・ログイン)を、出すかどうか。
//  - 「すでに使っている端末」は、人の操作で残る記録がある端末。起動や URL の指定だけで作られる値は、数えない
//    (端末の乱数ID・アクセス記録の印・システムログ・運行情報の写し・初期値のマイ駅・遅れのお知らせ済み・毎月のアンケートの記録・PC表示などの指定)。
//  - 判定は、はじめの1回だけ。結果を FIRST_LAUNCH_KEY に残す('pending' = まだ選んでいない、'done' = もう出さない)。
//    選ばずに閉じたあとは、自動で作られた値が増えていても、'pending' のままなので、また出る。
import { useSyncExternalStore } from 'react';

export const FIRST_LAUNCH_KEY = 'nizaki_first_launch';

const CURRENT_USER_KEY = 'kanzaki_current_user';

// 人の操作でだけ書かれるキー
const USE_KEYS = [
  CURRENT_USER_KEY, // ログイン中
  'nizaki_v2_tour_seen', // 使い方の案内を閉じた
  'nizaki_device_owner', // 会員がログインした
  'kanzaki_active_order', // 予約(古い形)
  'kanzaki_used_coupons',
  'kanzaki_mystery_stage',
  'kanzaki_current_selected_event',
  'nizaki_daily_station_opened',
  'nizaki_notice_opened_at',
  'nizaki_push_enabled',
  'nizaki_delay_notify_mode',
  'nizaki_delay_notify_lines',
  'nizaki_route_options',
  'nizaki_route_query',
  'nizaki_route_recent_stations',
  'nizaki_feedback_device',
  'nizaki_admin_token',
];
// ポイント・予約・履歴(アカウントごと)、会員の内容の写し、イベントの進み具合
const USE_PREFIXES = ['kanzaki_npoint_', 'nizaki_cloud_cache_', 'nizaki_event_', 'nizaki_tare_seen:'];

const MY_STATIONS_KEY = 'kanzaki_my_stations';
const DEFAULT_MY_STATION = '東京'; // 起動しただけで、この1駅が保存される

type Store = Pick<Storage, 'getItem' | 'setItem' | 'key' | 'length'>;

const registeredOwnStation = (storage: Store): boolean => {
  try {
    const list = JSON.parse(storage.getItem(MY_STATIONS_KEY) || '[]');
    return Array.isArray(list) && list.length > 0 && !(list.length === 1 && list[0]?.name === DEFAULT_MY_STATION);
  } catch {
    return false;
  }
};

export const hasUseRecord = (storage: Store): boolean => {
  if (USE_KEYS.some((k) => storage.getItem(k) !== null)) return true;
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key && USE_PREFIXES.some((p) => key.startsWith(p))) return true;
  }
  return registeredOwnStation(storage);
};

// この端末で、初めて開いたときの画面を出すか。ほかの画面が端末に何かを書く前(App の最初の描画)に呼ぶ
export const needsFirstLaunch = (storage?: Store): boolean => {
  try {
    const s = storage ?? localStorage;
    const mark = s.getItem(FIRST_LAUNCH_KEY);
    if (mark === 'done') return false;
    const used = mark === 'pending' ? s.getItem(CURRENT_USER_KEY) !== null : hasUseRecord(s);
    s.setItem(FIRST_LAUNCH_KEY, used ? 'done' : 'pending');
    return !used;
  } catch {
    // 端末に何も残せない環境では、開くたびに出る画面にしない
    return false;
  }
};

export const finishFirstLaunch = (storage?: Store): void => {
  try {
    (storage ?? localStorage).setItem(FIRST_LAUNCH_KEY, 'done');
  } catch {
    // 保存できなくても、この画面を開いているあいだは、また出ない
  }
};

// いま、この画面が出ているか(App の外にある「更新のお知らせ」が、重ならないようにする)
let showing = false;
const listeners = new Set<() => void>();
export const setFirstLaunchShowing = (next: boolean): void => {
  if (showing === next) return;
  showing = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useFirstLaunchShowing = (): boolean =>
  useSyncExternalStore(subscribe, () => showing, () => showing);
