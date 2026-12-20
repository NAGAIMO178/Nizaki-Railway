// 元日の臨時特急「初日の出号」(2027年1月1日だけ・大洗行きの片道)。時刻表のデータには入れない(列車位置・時刻表・経路検索に出さないため)。
// 車両と座席は、特急めぐりと同じ(6両。1号車がめぐシート、2〜6号車が普通指定席)。デリバリーはない。
// 列車名は「特急めぐり」で始めない(公開記念イベント・デリバリー・料金の表などで、めぐりと混ざらないように)。
import { calculateFare } from './fare';

export const NEW_YEAR_DATE = '2027-01-01';
export const NEW_YEAR_DATE_LABEL = '1月1日';
export const NEW_YEAR_DESTINATION = '大洗';
const NAME_PREFIX = '臨時特急 初日の出';

export const NEW_YEAR_EXPRESS_FEE = { reserved: 1250, megu: 2050 } as const;
export type NewYearSeatType = keyof typeof NEW_YEAR_EXPRESS_FEE;

// 大洗までの営業キロ(この列車が通る経路: 高宮線・神埼高速線・埼千環状線で来て、松戸から土浦線)
export const KM_TO_OARAI: Record<string, number> = {
  宇都宮: 254.7,
  古河: 178.6,
  大宮: 141.6,
  春日部: 126.8,
  柏: 101,
  横浜: 138.1,
  川崎: 127.9,
  品川: 115.9,
  新宿: 115.6,
  東京: 109.4,
  北千住: 101,
  松戸: 90.4,
  土浦: 44.5,
};

export interface NewYearTrain {
  no: number;
  name: string;
  stops: { station: string; time: string }[]; // 乗れる駅と、その駅の発車時刻(HH:mm)
  arrival: string; // 大洗の到着時刻
}

const train = (no: number, arrival: string, ...stops: [string, string][]): NewYearTrain => ({
  no,
  name: `${NAME_PREFIX}${no}号`,
  stops: stops.map(([station, time]) => ({ station, time })),
  arrival,
});

export const NEW_YEAR_TRAINS: NewYearTrain[] = [
  train(1, '05:40', ['宇都宮', '03:10'], ['古河', '03:46'], ['大宮', '04:15'], ['柏', '04:38'], ['松戸', '04:53'], ['土浦', '05:17']),
  train(3, '05:48', ['大宮', '04:23'], ['春日部', '04:32'], ['柏', '04:46'], ['松戸', '05:01'], ['土浦', '05:25']),
  train(5, '05:56', ['横浜', '04:36'], ['川崎', '04:43'], ['品川', '04:51'], ['東京', '04:57'], ['松戸', '05:09'], ['土浦', '05:33']),
  train(7, '06:04', ['新宿', '04:59'], ['東京', '05:05'], ['北千住', '05:11'], ['松戸', '05:17'], ['土浦', '05:41']),
  train(9, '06:12', ['東京', '05:12'], ['北千住', '05:18'], ['松戸', '05:25'], ['土浦', '05:49']),
];

export const isNewYearTrain = (trainName: string | undefined): boolean => String(trainName ?? '').startsWith(NAME_PREFIX);
export const findNewYearTrain = (trainName: string): NewYearTrain | undefined => NEW_YEAR_TRAINS.find((t) => t.name === trainName);

// 元日の、その時刻(端末の時計)
export const newYearTimeMs = (hhmm: string): number => {
  const [y, mo, d] = NEW_YEAR_DATE.split('-').map(Number);
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(y, mo - 1, d, h, m).getTime();
};

// 受付の開始と終了は、日本時間で決める(端末のタイムゾーンに左右されない)
export const NEW_YEAR_BOOKING_OPENS_MS = Date.parse('2026-12-20T10:00:00+09:00');
export const NEW_YEAR_BOOKING_CLOSES_MS = Date.parse('2026-12-30T00:00:00+09:00'); // 12/29の23:59まで
export const NEW_YEAR_BOOKING_PERIOD_LABEL = '12/20(日) 10:00〜12/29(火) 受付';
export const NEW_YEAR_BOOKING_CLOSED_LABEL = '受付は終了しました';
export const newYearBookingStarted = (nowMs: number): boolean => nowMs >= NEW_YEAR_BOOKING_OPENS_MS;
export const newYearBookingClosed = (nowMs: number): boolean => nowMs >= NEW_YEAR_BOOKING_CLOSES_MS;
export const newYearAccepting = (nowMs: number): boolean => newYearBookingStarted(nowMs) && !newYearBookingClosed(nowMs);
// 乗る駅の発車時刻を、過ぎたか
export const newYearDeparted = (hhmm: string, nowMs: number): boolean => nowMs >= Date.parse(`${NEW_YEAR_DATE}T${hhmm}:00+09:00`);

// まだ発車していない乗車駅(予約できるのは、受付の期間の中で、乗る駅の発車時刻まで)
export const openStops = (t: NewYearTrain, nowMs: number) => t.stops.filter((s) => !newYearDeparted(s.time, nowMs));

// 一覧の閉じている行に出す、乗る駅と発車時刻。選んだ駅に止まる列車(その駅がまだ発車前)は、その駅と時刻。
// 止まらない列車(と、その駅が発車ずみの列車)は、いつもの始発駅のまま、offRoute(薄くする)
export const listStop = (t: NewYearTrain, boarding: string, nowMs: number): { station: string; time: string; offRoute: boolean } => {
  const picked = boarding ? openStops(t, nowMs).find((s) => s.station === boarding) : undefined;
  return { ...(picked ?? t.stops[0]), offRoute: !!boarding && !picked };
};

// 入口を出すか(どれか1本でも、発車前のあいだ。受付の開始前と、締め切りのあとも出す)
export const newYearOpen = (nowMs: number): boolean => NEW_YEAR_TRAINS.some((t) => openStops(t, nowMs).length > 0);

// 1席の運賃と特急料金
export const newYearPrice = (boarding: string, seatType: NewYearSeatType) => {
  const dist = KM_TO_OARAI[boarding.replace(/駅$/, '')] ?? 0;
  const fare = calculateFare(dist);
  const expressFee = NEW_YEAR_EXPRESS_FEE[seatType];
  return { dist, fare, expressFee, total: fare + expressFee };
};
