// マイレージ(NIZAKI 2.0。公開後だけ使う): 乗車済みの予約から、累計の営業キロ・乗車回数を求めて、ランクを決める。
// 訪れた駅は、乗った駅・降りた駅と、「今日の一駅」で受け取った駅(重ねて数えない)。
// 営業キロは、予約のときの運賃と同じ計算(ダイヤの駅間距離)。環状線は、短く着く向きの距離。
import { EXPRESS_TYPES, ExpressKey, getTripDistanceKm, loadExpressData, loadLineData, LineData, normalizeStationName, visibleExpressKeys } from './diaTimetable';
import { dailyStationOf } from './dailyStation';
import { loadRouteStations } from './routeSearch';
import { RideRecord } from './cloudAccount';
import { visibleLineCodes } from './tkLine';
import { isNewYearTrain, KM_TO_OARAI } from './newYearTrain';

// ランクは、累計の営業キロだけで決める。境目と還元率は、サーバー(gas/Code.gs の MEMBER_RANKS)と同じにする
export const RANKS = [
  { name: 'レギュラー', km: 0, percent: 3 },
  { name: 'シルバー', km: 300, percent: 4 },
  { name: 'ゴールド', km: 800, percent: 5 },
  { name: 'プラチナ', km: 2000, percent: 6 },
  { name: 'ダイヤモンド', km: 5000, percent: 7 },
] as const;
export type RankName = (typeof RANKS)[number]['name'];

export interface RideLog {
  orderId: string;
  date: string;
  trainName: string;
  from: string;
  to: string;
  km: number;
  fare: number;
}

// 駅の一覧(路線ごと)。訪れた駅には印が付く
export interface VisitedLine {
  code: string;
  name: string;
  color: string;
  stations: { code: string; name: string; visited: boolean }[];
}

export interface Mileage {
  totalKm: number;
  rides: number;
  stationCount: number;
  totalStations: number;
  lines: VisitedLine[];
  rank: string;
  nextRank: string | null;
  kmToNext: number; // 次のランクまでの営業キロ(いちばん上のランクなら 0)
  progress: number; // 今のランクから次のランクまでの、進み具合(0〜1。いちばん上は 1)
  log: RideLog[]; // 新しい順
}

// 高宮線(TK)は、tkLine.ts のスイッチが入るまで、入れない
const ALL_LINE_CODES = ['Y', 'NI', 'SC', 'TC', 'TK'];

const stripEki = (name: string) => name.replace(/駅$/, '').trim();

export const rankFor = (totalKm: number) => {
  let idx = 0;
  RANKS.forEach((r, i) => {
    if (totalKm >= r.km) idx = i;
  });
  const next = RANKS[idx + 1];
  const base = RANKS[idx].km;
  return {
    rank: RANKS[idx].name as string,
    nextRank: next ? (next.name as string) : null,
    kmToNext: next ? Math.max(0, Math.round((next.km - totalKm) * 10) / 10) : 0,
    progress: next ? Math.min(1, Math.max(0, (totalKm - base) / (next.km - base))) : 1,
  };
};

// serverKm があれば、累計の営業キロとランクは、サーバーが数えた値を出す(還元率と、表示のランクを、そろえる)
export const computeMileage = async (rides: RideRecord[], dailyDates: string[] = [], serverKm?: number): Promise<Mileage> => {
  const lines: Record<string, LineData> = {};
  const LINE_CODES = visibleLineCodes(ALL_LINE_CODES);
  for (const code of LINE_CODES) lines[code] = await loadLineData(code);
  // 特急は、直通(めぐり: 東京〜日立)なら、2つの路線をつないだデータで、営業キロを通しで求める
  const expressKeys = visibleExpressKeys();
  const expressData = {} as Record<ExpressKey, LineData>;
  for (const k of expressKeys) expressData[k] = await loadExpressData(k);
  const totalStations = (await loadRouteStations()).length;

  const stations = new Set<string>();
  const log: RideLog[] = [];
  let total = 0;

  rides.forEach((ride) => {
    const from = stripEki(ride.boardingStation);
    const to = stripEki(ride.destinationStation);
    // 列車名の頭(特急あやみ・特急Nライナー・特急めぐり)で、路線が分かる。分からないときは、2つの駅がある路線を探す
    const expressKey = expressKeys.find((k) => ride.trainName.startsWith(EXPRESS_TYPES[k].label));
    // 元日の臨時特急は、ダイヤに無いので、その列車の経路の営業キロ
    let km = isNewYearTrain(ride.trainName) ? (KM_TO_OARAI[from] ?? 0) : expressKey ? getTripDistanceKm(expressData[expressKey], from, to) : 0;
    if (!km) {
      for (const code of LINE_CODES) {
        km = getTripDistanceKm(lines[code], from, to);
        if (km > 0) break;
      }
    }
    km = Math.round(km * 10) / 10;
    total += km;
    if (km > 0) {
      stations.add(from);
      stations.add(to);
    }
    log.push({ orderId: ride.orderId, date: ride.reservedDate, trainName: ride.trainName, from, to, km, fare: ride.totalPrice });
  });

  total = serverKm ?? Math.round(total * 10) / 10;

  // 駅の並び(駅ナンバー・路線の色)は、列車位置の画面と同じもの。起動を重くしないよう、ここで読み込む
  const { LINES_DATA } = await import('../components/TrainLocationTab');
  for (const date of dailyDates) stations.add(dailyStationOf(date, LINES_DATA).station.name);
  const visited = new Set([...stations].map(normalizeStationName));
  const stationList: VisitedLine[] = LINES_DATA.map((l) => ({
    code: l.code,
    name: l.name,
    color: l.color,
    stations: l.stations.map((s) => ({ code: s.code ?? s.id, name: s.name, visited: visited.has(normalizeStationName(s.name)) })),
  }));
  return {
    totalKm: total,
    rides: rides.length,
    // 一覧で色が付く駅の数と、同じにする
    stationCount: new Set(stationList.flatMap((l) => l.stations.filter((s) => s.visited).map((s) => s.name))).size,
    totalStations,
    lines: stationList,
    ...rankFor(total),
    log,
  };
};
