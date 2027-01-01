// 遅れの見張り(NIZAKI 2.0。公開後だけ働く)。
// 列車位置タブを開いていなくても、アプリを開いていれば、全路線・両方面の列車の遅れを見張って、知らせる。
//  - 知らせるのは、設定の分数以上の遅れだけ(届かない遅れは、知らせ済みにもしない。あとで増えたら知らせる)。
//  - 同じ列車は、同じ遅れ分数なら、同じ日に1回だけ知らせる(再読み込みしても、重ねて知らせない)。遅れの分数が変われば、知らせ直す。
//  - 路線・種別・行き先・遅れ分数が同じ列車は、1本にまとめて知らせる(文面が同じ知らせを、重ねて出さない)。決まりは delayNotifyPlan.ts。
//  - 路線ごとに、続けて知らせない時間(クールダウン)を置く。
//  - アプリを開いた直後に、すでに遅れている列車が2本以上あるときは、まとめて1回だけ知らせる。
//  - アプリを閉じているあいだは、知らせられない(ブラウザの仕組みによる)。
import { useCallback, useEffect, useRef, useState } from 'react';
import { safeStorage } from './safeStorage';
import { computeLiveTrains, getCachedLineData, loadLineData } from './diaTimetable';
import { DelayNotifyMode, getDelayNotifyMinutes } from './delayNotifySettings';
import { getNotificationPermissionState, sendLocalPushNotification } from './pushNotification';
import { isPushEnabled } from './notifySettings';
import { withTk } from './tkLine';
import { serviceDayKey, serviceDayStartOf } from './serviceDay';
import { filterByLines, markNotified, NotifiedState, NotifyCandidate, planNotification } from './delayNotifyPlan';

const SCAN_INTERVAL_MS = 30 * 1000;
const NOTICE_SHOW_MS = 20 * 1000; // 画面の帯を出しておく時間
const SUSPENDED_DELAY = 99; // 運転見合わせの印(列車位置と同じ)
const STORAGE_KEY = 'nizaki_delay_notified';

// 路線(画面の路線ID・ダイヤの路線コード・路線名)
// 高宮線は、見せるのは、tkLine.ts のスイッチが入ってから
const LINES = withTk(
  [
    { id: 'kanzaki', code: 'Y', name: '神埼線' },
    { id: 'kanzaki_kosoku', code: 'NI', name: '神埼高速線' },
    { id: 'saichi_loop', code: 'SC', name: '埼千環状線' },
    { id: 'tsuchiura', code: 'TC', name: '土浦線' },
  ],
  { id: 'takamiya', code: 'TK', name: '高宮線' }
);

export interface DelayNotice {
  key: number;
  text: string;
}

type DelayedTrain = NotifyCandidate;

// 通知済みの記録の区切りは、ダイヤの日(0:00〜3:59 は前日の続き)。23:55 に知らせた遅れを、0:00 を過ぎて、また知らせない
const todayKey = (now: Date): string => serviceDayKey(serviceDayStartOf(now.getTime()));

const readNotified = (day: string): NotifiedState => {
  const state: NotifiedState = { keys: new Set<string>(), contents: new Map<string, number>() };
  try {
    const raw = JSON.parse(safeStorage.getItem(STORAGE_KEY) || 'null');
    if (raw && raw.day === day) {
      if (Array.isArray(raw.keys)) raw.keys.forEach((k: unknown) => typeof k === 'string' && state.keys.add(k));
      if (raw.contents && typeof raw.contents === 'object') {
        Object.entries(raw.contents as Record<string, unknown>).forEach(([k, v]) => typeof v === 'number' && state.contents.set(k, v));
      }
    }
  } catch {
    // 読めなければ、なし
  }
  return state;
};

const writeNotified = (day: string, state: NotifiedState) => {
  try {
    safeStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        day,
        keys: Array.from(state.keys).slice(-300),
        contents: Object.fromEntries(Array.from(state.contents).slice(-100)),
      })
    );
  } catch {
    // 保存できなくても、この画面を開いているあいだは、重ねて知らせない
  }
};

export function useDelayWatcher(opts: {
  enabled: boolean; // 公開後 かつ 設定が「オフ」でない
  mode: DelayNotifyMode;
  lines: string[]; // 「路線」のとき、知らせる路線のID
}): { notice: DelayNotice | null; dismiss: () => void } {
  const { enabled, mode, lines } = opts;
  const [notice, setNotice] = useState<DelayNotice | null>(null);
  const noticeTimerRef = useRef<number | undefined>(undefined);
  const noticeKeyRef = useRef(0);
  const firstScanDoneRef = useRef(false);
  const lastByLineRef = useRef<Record<string, number>>({});
  // 最新の設定を、タイマーの中から読む
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const linesRef = useRef(lines);
  linesRef.current = lines;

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

  useEffect(() => {
    if (!enabled) {
      setNotice(null);
      firstScanDoneRef.current = false;
      return;
    }
    let alive = true;

    const notify = (title: string, body: string, tag: string) => {
      show(body);
      // 通知の許可がすでにあるときだけ、端末の通知を出す(ここで、許可を求めるお願いは出さない)
      if (isPushEnabled() && getNotificationPermissionState() === 'granted') {
        sendLocalPushNotification({ title, body, tag }).catch(() => undefined);
      }
    };

    const scan = () => {
      const now = new Date();
      const nowMs = now.getTime();
      const day = todayKey(now);
      const notified = readNotified(day);

      // いま遅れている列車を、全路線・両方面から集める
      const delayed: DelayedTrain[] = [];
      const minDelay = getDelayNotifyMinutes();
      for (const line of LINES) {
        const data = getCachedLineData(line.code);
        if (!data) continue;
        for (const direction of [1, 2] as const) {
          for (const t of computeLiveTrains(data, line.id, direction, nowMs)) {
            if (t.delayMinutes < minDelay || t.delayMinutes >= SUSPENDED_DELAY) continue;
            delayed.push({
              key: `${day}|${t.id}|${t.delayMinutes}`,
              contentKey: `${line.id}|${t.trainType}|${t.destination}|${t.delayMinutes}`,
              lineId: line.id,
              lineName: line.name,
              text: `${line.name} ${t.trainType}（${t.destination}行）で約 ${t.delayMinutes} 分の遅れが発生しています。`,
            });
          }
        }
      }

      // 設定が「路線」のときは、選んだ路線の遅れだけにする
      const candidates = modeRef.current === 'lines' ? filterByLines(delayed, linesRef.current) : delayed;
      const plan = planNotification({
        candidates,
        state: notified,
        lastByLine: lastByLineRef.current,
        nowMs,
        firstScan: !firstScanDoneRef.current,
      });
      firstScanDoneRef.current = true;
      if (plan.kind === 'none') return;

      if (plan.kind === 'summary') {
        markNotified(notified, plan.trains, nowMs);
        writeNotified(day, notified);
        notify('【列車遅延】', `現在、${plan.trains.length}本の列車で遅れが出ています（${plan.lineNames.join('・')}）。`, 'delay-summary');
        plan.trains.forEach((d) => (lastByLineRef.current[d.lineId] = nowMs));
        return;
      }

      markNotified(notified, plan.group, nowMs);
      writeNotified(day, notified);
      lastByLineRef.current[plan.train.lineId] = nowMs;
      notify(`【列車遅延発生】${plan.train.lineName}`, plan.train.text, `delay-${plan.train.contentKey}`);
    };

    // 4路線のダイヤを読み込んでから、見張りを始める
    Promise.all(LINES.map((l) => loadLineData(l.code)))
      .then(() => {
        if (!alive) return;
        scan();
      })
      .catch(() => undefined);
    const timer = window.setInterval(() => {
      if (alive) scan();
    }, SCAN_INTERVAL_MS);

    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [enabled, show]);

  useEffect(() => () => window.clearTimeout(noticeTimerRef.current), []);

  return { notice, dismiss };
}
