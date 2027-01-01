// 予約の見守り(NIZAKI 2.0。公開後だけ働く)。ご予約の特急について、アプリを開いているあいだ、次を知らせる。
//  - 発車のリマインド: 発車の30分前と10分前(遅れていれば、遅れた発車の時刻を基準にする)。
//  - 列車の遅れ: 予約した特急が、設定の分数(delayNotifySettings.ts)以上遅れているとき、1回だけ。
//  - お届け完了: デリバリーを注文していれば、乗車駅の発車の5分後(遅れていれば、その分あと)。注文の状態も進める。
//  - 同じ予約の同じ知らせは、1回だけ(再読み込みしても重ねない)。アプリを閉じているあいだは、知らせられない。
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ActiveOrder } from '../types';
import { EXPRESS_TYPES, expressSourceLines, findExpressTrips, getCachedLineData, loadExpressData, resolveTrainDelay, visibleExpressKeys } from './diaTimetable';
import { departurePlatform, platformLabel } from './platform';
import { findNewYearTrain, isNewYearTrain, newYearTimeMs } from './newYearTrain';
import { getNotificationPermissionState, sendLocalPushNotification } from './pushNotification';
import { isPushEnabled } from './notifySettings';
import { getDelayNotifyMinutes } from './delayNotifySettings';
import { formatSeats, shortTrainName } from './seatUtils';

const SCAN_INTERVAL_MS = 30 * 1000;
const NOTICE_SHOW_MS = 20 * 1000;
const REMIND_MIN = [30, 10]; // 発車の何分前に知らせるか
export const DELIVERY_AFTER_DEPARTURE_MIN = 5; // 乗車駅の発車の何分後に、お届けとするか
const STORAGE_KEY = 'nizaki_reservation_notified';

export interface ReservationNotice {
  key: number;
  text: string;
}

interface Resolved {
  orderId: string;
  lineCode: string;
  code: string;
  dirIdx: 0 | 1;
  trainStartSec: number;
  depSec: number; // 乗車駅の発車(時刻表どおり。0時からの秒数)
  arrSec: number;
  dayStartMs: number;
  boarding: string;
  trainName: string;
  carNo: number;
  seatNo: string;
  platform?: string; // 乗る駅の番線(ダイヤに無ければ、なし)
  hasItems: boolean;
  special?: boolean; // ダイヤに無い臨時の列車(遅れを出さない)
}

const stripEki = (name: string): string => name.replace(/駅$/, '');
const hhmm = (ms: number): string => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

// 知らせた印は、予約番号ごとに残す({ orders: { 予約番号: [印…] } })。古い形({ orderId, keys }: 1件だけ)も読める。残すのは新しい MAX_NOTIFIED_ORDERS 件まで
const MAX_NOTIFIED_ORDERS = 10;

const readNotifiedMap = (): Record<string, string[]> => {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      if (raw.orders && typeof raw.orders === 'object' && !Array.isArray(raw.orders)) {
        const out: Record<string, string[]> = {};
        for (const [id, keys] of Object.entries(raw.orders as Record<string, unknown>)) if (Array.isArray(keys)) out[id] = keys.map(String);
        return out;
      }
      if (typeof raw.orderId === 'string' && Array.isArray(raw.keys)) return { [raw.orderId]: raw.keys.map(String) };
    }
  } catch {
    // 読めなければ、なし
  }
  return {};
};

export const readNotified = (orderId: string): Set<string> => new Set<string>(readNotifiedMap()[orderId] ?? []);

export const writeNotified = (orderId: string, keys: Set<string>) => {
  try {
    const map = readNotifiedMap();
    delete map[orderId]; // 書き直した予約を、いちばん新しい側へ
    map[orderId] = Array.from(keys);
    const ids = Object.keys(map);
    for (const old of ids.slice(0, Math.max(0, ids.length - MAX_NOTIFIED_ORDERS))) delete map[old];
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ orders: map }));
  } catch {
    // 保存できなくても、この画面を開いているあいだは、重ねて知らせない
  }
};

// 発車のリマインドの文(画面の帯と端末の通知で同じ文。通知は、題が「発車のお知らせ」)。番線が分かるときは、後ろに「・2番線」を付ける
export const remindText = (r: { trainName: string; platform?: string }, mins: number): string =>
  [`${shortTrainName(r.trainName)} あと${mins}分`, platformLabel(r.platform)].filter((x) => x).join('・');

// 予約から、ダイヤ上の列車を探す(特急の名前・乗る駅・降りる駅・日付から)
export const resolveOrder = async (order: ActiveOrder): Promise<Resolved | null> => {
  // 元日の臨時特急は、ダイヤに無いので、予約の時刻から作る(番線・遅れ・お届けは、ない)
  if (isNewYearTrain(order.trainName)) {
    const train = findNewYearTrain(order.trainName);
    const boarding = stripEki(order.boardingStation || '');
    const stop = train?.stops.find((s) => s.station === boarding);
    if (!train || !stop) return null;
    const dayStartMs = newYearTimeMs('00:00');
    const secOf = (hhmmText: string) => (newYearTimeMs(hhmmText) - dayStartMs) / 1000;
    return {
      orderId: order.orderId,
      lineCode: '',
      code: String(train.no),
      dirIdx: 0,
      trainStartSec: secOf(train.stops[0].time),
      depSec: secOf(stop.time),
      arrSec: secOf(train.arrival),
      dayStartMs,
      boarding,
      trainName: order.trainName,
      carNo: order.carNo,
      seatNo: order.seatNo,
      hasItems: false,
      special: true,
    };
  }
  const key = visibleExpressKeys().find((k) => order.trainName.startsWith(EXPRESS_TYPES[k].label));
  if (!key || !order.boardingStation || !order.destinationStation) return null;
  const cfg = EXPRESS_TYPES[key];
  const data = await loadExpressData(key); // 直通の特急(めぐり)は、2つの路線をつないだデータ
  const boarding = stripEki(order.boardingStation);
  const trip = findExpressTrips(data, cfg.typeName, boarding, stripEki(order.destinationStation)).find((t) => t.trainName === order.trainName);
  if (!trip) return null;
  const train = data.trains.find((t) => t[0] === trip.code);
  if (!train) return null;
  let dayStartMs: number;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(order.reservedDate || '');
  if (m) dayStartMs = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  else {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    dayStartMs = d.getTime();
  }
  // 乗る駅の番線: 直通の特急は、つないだ2つの路線のうち、その駅から発車する側の行を読む
  let platform: string | undefined;
  for (const code of expressSourceLines(key)) {
    platform = departurePlatform(getCachedLineData(code), trip.code, boarding);
    if (platform) break;
  }
  return {
    orderId: order.orderId,
    lineCode: trip.boardLine ?? cfg.lineCode,
    code: trip.code,
    dirIdx: (data.master.dirs.indexOf(train[2]) === 1 ? 1 : 0) as 0 | 1,
    trainStartSec: train[4],
    depSec: trip.depSec,
    arrSec: trip.arrSec,
    dayStartMs,
    boarding,
    trainName: order.trainName,
    carNo: order.carNo,
    seatNo: order.seatNo,
    platform,
    hasItems: !!order.items && order.items.length > 0,
  };
};

export function useReservationWatcher(opts: {
  enabled: boolean; // 公開後 かつ ログイン中
  orders: ActiveOrder[]; // 見守る予約(ぜんぶ)
  onStatusChange: (orderId: string, status: ActiveOrder['status']) => void;
}): { notice: ReservationNotice | null; dismiss: () => void } {
  const { enabled, orders } = opts;
  const [notice, setNotice] = useState<ReservationNotice | null>(null);
  const noticeTimerRef = useRef<number | undefined>(undefined);
  const noticeKeyRef = useRef(0);
  const onStatusRef = useRef(opts.onStatusChange);
  onStatusRef.current = opts.onStatusChange;
  const ordersRef = useRef(orders);
  ordersRef.current = orders;
  const statusRef = useRef<Record<string, ActiveOrder['status'] | undefined>>({});
  for (const o of orders) statusRef.current[o.orderId] = o.status;

  const dismiss = useCallback(() => {
    window.clearTimeout(noticeTimerRef.current);
    setNotice(null);
  }, []);

  const show = useCallback((text: string) => {
    window.clearTimeout(noticeTimerRef.current);
    noticeKeyRef.current += 1;
    setNotice({ key: noticeKeyRef.current, text });
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), NOTICE_SHOW_MS);
  }, []);

  // 予約の中身が変わったときだけ、やり直すための印(状態の変化では、やり直さない)
  const watchKey = orders.map((o) => [o.orderId, o.trainName, o.boardingStation, o.destinationStation, o.reservedDate].join('|')).join(';');

  useEffect(() => {
    const list = ordersRef.current;
    if (!enabled || list.length === 0) {
      setNotice(null);
      return;
    }
    let alive = true;
    const timers: number[] = [];

    const notify = (title: string, body: string, tag: string) => {
      show(body);
      // 通知の許可がすでにあるときだけ、端末の通知も出す(ここで、許可を求めるお願いは出さない)
      if (isPushEnabled() && getNotificationPermissionState() === 'granted') {
        sendLocalPushNotification({ title, body, tag }).catch(() => undefined);
      }
    };

    list.forEach((order) => {
      resolveOrder(order)
        .then((r) => {
          if (!alive || !r) return;
          const notified = readNotified(r.orderId);
          const mark = (k: string) => {
            notified.add(k);
            writeNotified(r.orderId, notified);
          };

          const scan = () => {
            const now = Date.now();
            const schedDepMs = r.dayStartMs + r.depSec * 1000;
            const arrMs = r.dayStartMs + r.arrSec * 1000;
            const delay = r.special ? { delayMinutes: 0, isSuspended: false } : resolveTrainDelay(r.lineCode, r.code, r.dayStartMs, r.dirIdx, r.boarding, r.trainStartSec);
            const delayMin = delay.isSuspended ? 0 : delay.delayMinutes;
            const depMs = schedDepMs + delayMin * 60 * 1000;
            const minsToDep = (depMs - now) / 60000;
            const tag = (kind: string) => `reservation-${r.orderId}-${kind}`;

            // 発車のリマインド(発車の前だけ。近いほうだけを、1回知らせる)
            if (minsToDep > 0) {
              const [far, near] = REMIND_MIN;
              if (minsToDep <= near && !notified.has(`remind${near}`)) {
                mark(`remind${far}`);
                mark(`remind${near}`);
                notify('【発車のお知らせ】', remindText(r, Math.max(1, Math.ceil(minsToDep))), tag('remind'));
              } else if (minsToDep <= far && !notified.has(`remind${far}`) && !notified.has(`remind${near}`)) {
                mark(`remind${far}`);
                notify('【発車のお知らせ】', remindText(r, Math.ceil(minsToDep)), tag('remind'));
              }
            }

            // 列車の遅れ(到着までのあいだに、1回)
            if (delayMin >= getDelayNotifyMinutes() && now < arrMs && !notified.has('delay')) {
              mark('delay');
              notify('【列車の遅れ】', `ご予約の${r.trainName}は、約${delayMin}分遅れています。${r.boarding}駅の発車は${hhmm(depMs)}の見込みです。`, tag('delay'));
            }

            // お届け: 発車したら「配達中」、発車の5分後に「お届け済み」(注文があるときだけ)
            if (r.hasItems && now >= depMs && now < arrMs) {
              if (statusRef.current[r.orderId] === 'confirmed' || statusRef.current[r.orderId] === 'preparing') {
                onStatusRef.current(r.orderId, 'delivering');
                statusRef.current[r.orderId] = 'delivering';
              }
              if (now >= depMs + DELIVERY_AFTER_DEPARTURE_MIN * 60 * 1000) {
                if (statusRef.current[r.orderId] !== 'delivered') {
                  onStatusRef.current(r.orderId, 'delivered');
                  statusRef.current[r.orderId] = 'delivered';
                }
                if (!notified.has('delivered')) {
                  mark('delivered');
                  notify('【お届け完了】', `ご予約席(${r.carNo}号車 ${formatSeats(r.seatNo)})へ、ご注文のデリバリーをお届けしました。`, tag('delivered'));
                }
              }
            }
          };

          scan();
          timers.push(
            window.setInterval(() => {
              if (alive) scan();
            }, SCAN_INTERVAL_MS),
          );
        })
        .catch(() => undefined);
    });

    return () => {
      alive = false;
      timers.forEach((t) => window.clearInterval(t));
    };
  }, [enabled, watchKey, show]);

  useEffect(() => () => window.clearTimeout(noticeTimerRef.current), []);

  return { notice, dismiss };
}
