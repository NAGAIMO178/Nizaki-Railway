// ホームの「今日の一駅」。駅は日付(日本時間)で決まり、全員に同じ駅が出る。
// 10pt は、ログインした会員が1日1回。付けるかどうかは、サーバー(gas/Code.gs)が、サーバーの日付で決める。
// ここは、画面の表示(どの駅か・点を付けるか・ボタンの状態)の計算だけ。
import { useEffect, useState } from 'react';

export const DAILY_STATION_POINTS = 10;
// この端末で、今日の画面を開いた日(ログインしていない人の点に使う)
export const DAILY_STATION_OPENED_KEY = 'nizaki_daily_station_opened';

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

// 日本時間の今日('2026-12-19')。端末の時間帯には左右されない
export const jstToday = (now = Date.now()): string => new Date(now + JST_OFFSET_MS).toISOString().slice(0, 10);

const parts = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  return { month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: WEEKDAYS[d.getUTCDay()], serial: Math.floor(d.getTime() / 86_400_000) };
};

export const dailyEntryDate = (date: string): string => {
  const p = parts(date);
  return `${p.month}/${p.day}(${p.weekday})`;
};

export const dailyPageDate = (date: string): string => {
  const p = parts(date);
  return `${p.month}.${p.day} ${p.weekday}曜日`;
};

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

// 路線の一覧の全駅から、その日の1駅を選ぶ。乗り入れ駅は1駅として数え、通る路線を全部返す。
// 駅の数と割り切れない間隔で進むので、全駅が1回ずつ出てから、次の一巡に入る。隣の駅が続くことも避ける
export const dailyStationOf = <L extends { stations: { name: string }[] }>(date: string, lines: L[]): { station: L['stations'][number]; lines: L[] } => {
  const byName = new Map<string, { station: L['stations'][number]; lines: L[] }>();
  for (const line of lines) {
    for (const station of line.stations) {
      const found = byName.get(station.name);
      if (found) found.lines.push(line);
      else byName.set(station.name, { station, lines: [line] });
    }
  }
  const all = [...byName.values()];
  let step = 37;
  while (gcd(step, all.length) !== 1) step++;
  return all[(parts(date).serial * step) % all.length];
};

export interface DailyStationStatus {
  date: string; // サーバーの日付(日本時間)
  claimed: boolean;
}

// claim=受け取れる(ログインしていない人は、押すとログインを促す) / received=受け取り済み /
// loading=同期の前 / unavailable=サーバー(GAS)が、まだ対応していない
export type DailyClaimState = 'claim' | 'received' | 'loading' | 'unavailable';

const claimedToday = (daily: DailyStationStatus | undefined, today: string): boolean => !!daily && daily.claimed && daily.date >= today;

export const dailyClaimState = (s: {
  member: boolean; // クラウドが基準の会員(ログイン証がある)
  ready: boolean;
  error: boolean;
  daily: DailyStationStatus | undefined;
  today: string;
}): DailyClaimState => {
  if (!s.member) return 'claim';
  if (claimedToday(s.daily, s.today)) return 'received';
  if (!s.ready) return 'loading';
  if (s.error) return 'claim'; // 同期できていないだけかもしれないので、押せるようにする(結果は、サーバーが決める)
  return s.daily ? 'claim' : 'unavailable';
};

// ホームの入口の点: 会員は「今日まだ受け取っていない」、ログインしていない人は「今日まだ開いていない」
export const dailyDot = (s: { member: boolean; daily: DailyStationStatus | undefined; today: string; openedDate: string | null }): boolean =>
  s.member && s.daily ? !claimedToday(s.daily, s.today) : s.openedDate !== s.today;

// 日本時間の今日。開いたまま0時をまたいでも、切り替わる
export const useJstToday = (): string => {
  const [today, setToday] = useState(() => jstToday());
  useEffect(() => {
    const tick = () => setToday(jstToday());
    const id = window.setInterval(tick, 30_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return today;
};
