// 予約カードに出す、乗車時間と「あと○分」の計算。
import type { ActiveOrder } from '../types';

const minutesOf = (time: string | undefined): number | undefined => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
};

// 乗車時間(分)。時刻が無ければ undefined。到着が翌日になる列車は、24時間を足す
export const rideMinutes = (departure?: string, arrival?: string): number | undefined => {
  const d = minutesOf(departure);
  const a = minutesOf(arrival);
  return d === undefined || a === undefined ? undefined : (a - d + 1440) % 1440;
};

// 発車までの「あと○分」(60分以上は「あと○時間○分」)。発車したあと・24時間より先・日時が分からないときは undefined
export const untilDeparture = (order: Pick<ActiveOrder, 'reservedDate' | 'departureTime'>, nowMs: number): string | undefined => {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(order.reservedDate ?? '');
  const dep = minutesOf(order.departureTime);
  if (!date || dep === undefined) return undefined;
  const mins = Math.ceil((new Date(Number(date[1]), Number(date[2]) - 1, Number(date[3]), 0, dep).getTime() - nowMs) / 60_000);
  if (mins <= 0 || mins >= 24 * 60) return undefined;
  if (mins < 60) return `あと${mins}分`;
  return `あと${Math.floor(mins / 60)}時間${mins % 60 ? `${mins % 60}分` : ''}`;
};
