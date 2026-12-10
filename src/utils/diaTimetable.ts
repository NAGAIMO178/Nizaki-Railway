// 全駅ダイヤ(public/data/dia/ の小分けJSON)から、駅の発車案内を作る。
// データの仕様は public/data/dia/README.md を参照。
// 時刻は「0時0分0秒からの経過秒」で、86400以上は翌日(24時以降)。
import { disruptionManager } from './disruptionManager';
import { isLaunched } from './launch';
import { trainCarCount } from './carCount';
import { bumpForDelay, crowdDelayRate, dayTypeOf, loadAllCrowdTrains, trainMaxLevelAnyLine, trainSegmentLevel } from './crowd';
import type { DynamicDeparture } from '../components/MyStationCard';
import { platformAtStop, departurePlatformOfRow } from './platform';
import { adminDelaySeed } from './serviceDay';
import { isTkLaunched, MASTER_FILE, MASTER_TK_FILE, TK_CODE } from './tkLine';
import { departsFrom, rearrangeDelayAt, rearrangeView, type RearrangeView } from './rearrangeOverlay';

type MasterLine = {
  name: string;
  loop: boolean;
  loopKm?: number; // 環状線の一周の営業キロ(最後に起点へ戻る距離)。無いときは最後の駅間の長さで見積もる
  dirs: [string, string];
  stations: [string, number][];
  types: [string, string, number][];
};
type Master = Record<string, MasterLine>;
// [列車番号(6桁), 種別番号, 方向, 運用番号, 始発の発車秒, [駅番号, 着, 発, ...3つずつ(始発秒からの差。-1は無し)], 運行番号(例: 61K)]
// 公開前のダイヤ(data/dia/)には、運行番号が無い
// 7つ目の次に、列車全体の「行先の駅名」「始発の駅名」が入る(直通の列車は、路線をまたいだ全体。公開前のダイヤには無い)
// 10番目に、停車駅ごとの番線(停車駅の並び 5番目 と同じ順。公開後のダイヤだけ)。読むのは platform.ts
export type TrainRow = [string, number, string, string, number, number[], string?, string?, string?, string[]?];
// {方向: [[発車秒, 種別番号, 列車の添字], ...]}
type StationFile = Record<string, [number, number, number][]>;

// ダイヤは、公開前は data/dia/、公開後(NIZAKI 2.0 のダイヤ改正)は data/dia-2/ を読む。
// 公開前の本家には、新しいダイヤを見せない。作業用の確認でも、公開後と同じ新しいダイヤを読む。
const diaBaseUrl = (): string => `${import.meta.env.BASE_URL}data/${isLaunched() ? 'dia-2' : 'dia'}/`;

const LINE_IDS: Record<string, string> = {
  Y: 'kanzaki',
  NI: 'kanzaki_kosoku',
  SC: 'saichi',
  TC: 'tsuchiura',
  TK: 'takamiya', // 高宮線(見せるのは、tkLine.ts のスイッチが入ってから)
};

const DAY = 86400;
// この時間(秒)より先の列車は表示せず、「運行終了」の案内にする(昼間の最大の間隔は約68分)
const WINDOW_SEC = 90 * 60;
// 発車後もこの秒数までは表示に残す
const GRACE_SEC = 30;

// ---------------------------------------------------------------------------
// 遅れ
// 運行指令(管理者の設定)があればそれを優先し、無い列車には「日付+列車番号」で決まる遅れを、
// ごく一部の列車に付ける。同じ列車は同じ日なら、どの画面でも同じ遅れになる(模擬)。
// ---------------------------------------------------------------------------
const AUTO_DELAY_RATE = 0.02; // 全列車のうち、遅れる割合
// 朝夕のラッシュ(NIZAKI 2.0。公開後だけ): 始発駅を出る時刻がこの範囲の列車は、遅れる割合を上げる。
// 範囲は、ダイヤの本数が増える時間帯に合わせた(7〜10時・17〜20時)。1時間に遅れる列車は、2本ほどから5〜6本ほどになる。
const RUSH_DELAY_RATE = 0.04;
const RUSH_HOURS: [number, number][] = [[7, 10], [17, 20]];
const AUTO_DELAY_MAX_MIN = 5; // 遅れの最大(分)

const hash32 = (text: string): number => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // 最後に混ぜ直して、似た文字列でも値が偏らないようにする
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
};

const isRushStart = (trainStartSec: number): boolean => {
  const h = (((trainStartSec % DAY) + DAY) % DAY) / 3600;
  return RUSH_HOURS.some(([from, to]) => h >= from && h < to);
};

export const autoDelayMinutes = (lineCode: string, trainNo: string, serviceDayStartMs: number, trainStartSec?: number): number => {
  const d = new Date(serviceDayStartMs);
  const launched = isLaunched();
  // 公開後: 直通の列車は、同じ番号が2つの路線にあって、同じ列車なので、路線によらず同じ遅れにする(公開前は、これまでどおり路線ごと)
  const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}|${launched ? '' : `${lineCode}|`}${trainNo}`;
  // 公開後: 混雑レベルの高い列車ほど遅れやすい。混雑のデータが無いとき(読み込み前・失敗)は、朝夕の時間帯で決める
  const level = launched ? trainMaxLevelAnyLine(dayTypeOf(serviceDayStartMs), trainNo) : undefined;
  const rate =
    level !== undefined
      ? crowdDelayRate(level)
      : trainStartSec !== undefined && isRushStart(trainStartSec) && launched
        ? RUSH_DELAY_RATE
        : AUTO_DELAY_RATE;
  if (hash32(`a|${key}`) / 4294967296 >= rate) return 0;
  return 1 + Math.floor((hash32(`b|${key}`) / 4294967296) * AUTO_DELAY_MAX_MIN);
};

export interface ResolvedDelay {
  delayMinutes: number;
  isSuspended: boolean;
}

const resolveDelay = (
  disruptionLineId: string,
  lineCode: string,
  trainNo: string,
  serviceDayStartMs: number,
  direction: 1 | 2,
  position: { stationName: string; isBetween?: boolean },
  trainStartSec?: number, // その列車が始発駅を出る時刻(0時からの秒)。ラッシュの判定に使う
  rearranged?: { view: RearrangeView; stopIdx: number } // 運転整理の結果があるとき: 管理者の設定の代わりに、この結果を使う(停車駅 stopIdx での遅れ・運休)
): ResolvedDelay => {
  if (rearranged) {
    const r = rearrangeDelayAt(rearranged.view, trainNo, rearranged.stopIdx);
    if (r.suspended) return { delayMinutes: 0, isSuspended: true };
    if (r.minutes > 0) return { delayMinutes: r.minutes, isSuspended: false };
    // 乱数の遅れまで整理した結果なら、0分は定時(乱数の遅れに戻さない)
    if (rearranged.view.includesAutoDelay) return { delayMinutes: 0, isSuspended: false };
    return { delayMinutes: autoDelayMinutes(lineCode, trainNo, serviceDayStartMs, trainStartSec), isSuspended: false };
  }
  // 管理者設定の遅れ・運休の種は、ダイヤの日+列車番号(どの画面でも、同じ列車は同じ結果になる)
  const eff = disruptionManager.getEffectiveDelayForTrain(disruptionLineId, adminDelaySeed(serviceDayStartMs, trainNo), direction, position);
  if (eff.isSuspended) return { delayMinutes: 0, isSuspended: true };
  if (eff.delayMinutes > 0) return { delayMinutes: eff.delayMinutes, isSuspended: false };
  return { delayMinutes: autoDelayMinutes(lineCode, trainNo, serviceDayStartMs, trainStartSec), isSuspended: false };
};

// 運転整理の結果があるとき、この列車の、この駅の停車駅の番号を引く。
//  undefined = 整理の対象でない(いままでどおり) / 'gone' = 打ち切りなどで、この駅には来なくなった
const rearrangedStop = (
  lineCode: string,
  trainNo: string,
  serviceDayStartMs: number,
  stationName: string
): { view: RearrangeView; stopIdx: number; departs: boolean } | 'gone' | undefined => {
  if (lineCode !== TK_CODE) return undefined;
  const data = lineCache.get(TK_CODE);
  if (!data) return undefined;
  const view = rearrangeView(TK_CODE, data.master, data.trains, serviceDayStartMs);
  if (!view) return undefined;
  const i = data.trains.findIndex((t) => t[0] === trainNo);
  if (i < 0) return undefined;
  const name = normalizeName(stationName);
  const find = (row: TrainRow): number => {
    for (let k = 0; k * 3 < row[5].length; k++) if (normalizeName(data.master.stations[row[5][k * 3]][0]) === name) return k;
    return -1;
  };
  const before = find(data.trains[i]);
  if (before < 0) return undefined; // もともと停まらない駅
  const row = view.rows[i];
  const k = find(row);
  if (view.cancelled.has(trainNo)) return { view, stopIdx: 0, departs: true };
  if (k < 0) return 'gone';
  // もとは発車する駅が、打ち切りで終点になった: この駅からは出ない
  return { view, stopIdx: k, departs: row[5][k * 3 + 2] !== -1 || data.trains[i][5][before * 3 + 2] === -1 };
};

// 経路検索・予約の見張りなど: ある列車が、その駅を出るときの遅れ。
// 運転整理の結果があれば、それ(発車案内・列車位置と同じ分数)。無ければ、運行指令があれば優先、無ければ、日付と列車番号で決まる自動の遅れ
export const resolveTrainDelay = (
  lineCode: string,
  trainNo: string,
  serviceDayStartMs: number,
  dirIdx: 0 | 1,
  stationName: string,
  trainStartSec?: number
): ResolvedDelay => {
  const at = rearrangedStop(lineCode, trainNo, serviceDayStartMs, stationName);
  if (at === 'gone' || (at && !at.departs)) return { delayMinutes: 0, isSuspended: true };
  return resolveDelay(LINE_IDS[lineCode] || 'kanzaki', lineCode, trainNo, serviceDayStartMs, dirIdx === 0 ? 1 : 2, { stationName }, trainStartSec, at || undefined);
};

/**
 * 運転整理の結果がある列車が、その駅に着くときの遅れ(分)。終点が手前に変わって着かないときは null。
 * 整理の対象でなければ undefined(経路検索は、いままでどおり、乗る駅の遅れのまま)
 */
export const rearrangedArrivalDelay = (lineCode: string, trainNo: string, serviceDayStartMs: number, stationName: string, trainStartSec?: number): number | null | undefined => {
  const at = rearrangedStop(lineCode, trainNo, serviceDayStartMs, stationName);
  if (at === undefined) return undefined;
  if (at === 'gone') return null;
  const r = resolveDelay(LINE_IDS[lineCode] || 'kanzaki', lineCode, trainNo, serviceDayStartMs, 1, { stationName }, trainStartSec, at);
  return r.isSuspended ? null : r.delayMinutes;
};

const normalizeName = (name: string): string => name.replace(/（.*?）/g, '').trim();

// 駅名の読み(カッコ書き)を除いた形。画面側の駅名との照合に使う
export const normalizeStationName = normalizeName;

const fetchJson = async <T>(file: string): Promise<T> => {
  // ダイヤを更新したときに、古いデータがブラウザに残らないよう、アプリの版数を付ける
  const res = await fetch(`${diaBaseUrl()}${file}?v=${__APP_VERSION__}`);
  if (!res.ok) throw new Error(`ダイヤの読み込みに失敗しました (${file}: ${res.status})`);
  return res.json();
};

// 同じファイルは1度しか読まない(失敗したときは次回やり直す)
// 混雑のデータ(公開後だけ)。自動の遅れが、混雑レベルで決まるので、遅れを計算する前に読み込んでおく(読めなくても、進める)
const ensureCrowd = (): Promise<void> => (isLaunched() ? loadAllCrowdTrains().catch(() => undefined) : Promise.resolve());

const promiseCache = new Map<string, Promise<unknown>>();
const loadOnce = <T>(file: string): Promise<T> => {
  // どちらのダイヤを読んでいるかも、キャッシュの名前に入れる(公開の時刻をまたいでも、混ざらない)
  const key = `${diaBaseUrl()}${file}`;
  let p = promiseCache.get(key) as Promise<T> | undefined;
  if (!p) {
    p = fetchJson<T>(file);
    promiseCache.set(key, p);
    p.catch(() => promiseCache.delete(key));
  }
  return p;
};

// 管理者の運転整理が、配線など、ダイヤの別のファイルを読むための入口(読み込みは、同じキャッシュを使う)
export const loadDiaFile = <T>(file: string): Promise<T> => loadOnce<T>(file);

// 路線の一覧(master.json)。高宮線は、見せないあいだは、一覧に入れない(読むのは、4路線の master.json のまま。念のため、TK を取り除く)
const loadMaster = async (): Promise<Master> => {
  const master = await loadOnce<Master>(isTkLaunched() ? MASTER_TK_FILE : MASTER_FILE);
  if (isTkLaunched()) return master;
  return Object.fromEntries(Object.entries(master).filter(([code]) => code !== TK_CODE));
};

export interface BoardLine {
  code: string;
  master: MasterLine;
  trains: TrainRow[];
  file: StationFile;
  stationIdx: number;
}

export interface BoardData {
  stationName: string;
  lines: BoardLine[];
}

const boardCache = new Map<string, BoardData>();

export const getCachedBoardData = (stationName: string): BoardData | undefined =>
  boardCache.get(normalizeName(stationName));

// その駅に乗り入れる路線のデータを読み込む(駅のファイルと、その路線の列車データだけ)
export const loadBoardData = async (stationName: string): Promise<BoardData> => {
  const name = normalizeName(stationName);
  const cached = boardCache.get(name);
  if (cached) return cached;

  const master = await loadMaster();
  await ensureCrowd();
  const lines: BoardLine[] = [];
  for (const [code, cfg] of Object.entries(master)) {
    const stationIdx = cfg.stations.findIndex((s) => s[0] === name);
    if (stationIdx < 0) continue;
    const [trains, file] = await Promise.all([
      loadOnce<TrainRow[]>(`${code}_trains.json`),
      loadOnce<StationFile>(`${code}_st${stationIdx}.json`),
    ]);
    lines.push({ code, master: cfg, trains, file, stationIdx });
  }

  const data: BoardData = { stationName: name, lines };
  boardCache.set(name, data);
  return data;
};

export type BoardStatus = 'ok' | 'ended' | 'terminal';

export interface BoardResult {
  status: BoardStatus;
  departures: DynamicDeparture[];
  // 運行終了のとき用: 次の初電・この方向の終電(0時からの秒数。86400以上は24時以降)
  firstSec?: number;
  lastSec?: number;
  // 次の初電までの秒数
  untilFirstSec?: number;
}

// 列車全体の行先・始発の駅名。「○○行き」「当駅始発」の表示は、これを使う(直通の列車は、この路線の最後・最初の駅ではなく、路線をまたいだ全体の行先・始発)。
// データに無いとき(公開前のダイヤ)は、この路線の最後・最初の駅
export const trainDestName = (master: MasterLine, t: TrainRow): string => t[7] ?? master.stations[t[5][t[5].length - 3]]?.[0] ?? '';
export const trainOriginName = (master: MasterLine, t: TrainRow): string => t[8] ?? master.stations[t[5][0]]?.[0] ?? '';

// 画面の種別の名前: 各停は「各停」。直通の種別の「(越谷経由)」や、快速の「(松戸-土浦)」などは、はずす(「急行」「快速」と同じ色・同じ名前で見せる)
export const displayType = (typeName: string): string =>
  typeName.startsWith('各停') ? '各停' : typeName.replace(/\((越谷経由|柏経由|東京直通|松戸-土浦|土浦-日立)\)$/, '');

// platform: 1=下り(各路線の1つ目の方向 / 環状線は外回り) 2=上り(内回り)
export const computeBoard = (data: BoardData, platform: 1 | 2, nowMs: number, limit = 3): BoardResult => {
  const dirIdx = platform === 1 ? 0 : 1;

  const dayStart = new Date(nowMs);
  dayStart.setHours(0, 0, 0, 0);
  const base = dayStart.getTime();
  const s = (nowMs - base) / 1000;

  type Cand = { eff: number; dayMs: number; line: BoardLine; dep: number; ty: number; ti: number; first: boolean; last: boolean };
  const cands: Cand[] = [];
  let hasAnyDeparture = false;
  let firstSec: number | undefined;
  let lastSec: number | undefined;

  for (const line of data.lines) {
    const list = line.file[line.master.dirs[dirIdx]] || [];
    if (list.length === 0) continue;
    hasAnyDeparture = true;
    firstSec = firstSec === undefined ? list[0][0] : Math.min(firstSec, list[0][0]);
    lastSec = lastSec === undefined ? list[list.length - 1][0] : Math.max(lastSec, list[list.length - 1][0]);

    list.forEach(([dep, ty, ti], i) => {
      // 24時以降の発車は、前日のダイヤの続き(0時台)としても扱う
      let eff: number | null = null;
      let dayMs = base;
      if (dep >= DAY && dep - DAY >= s - GRACE_SEC) {
        eff = dep - DAY;
        dayMs = base - DAY * 1000; // 前日のダイヤの続き
      } else if (dep >= s - GRACE_SEC) {
        eff = dep;
      }
      if (eff === null) return;
      cands.push({ eff, dayMs, line, dep, ty, ti, first: i === 0, last: i === list.length - 1 });
    });
  }

  if (!hasAnyDeparture) {
    return { status: 'terminal', departures: [] };
  }

  cands.sort((a, b) => a.eff - b.eff);
  const upcoming = cands.filter((c) => c.eff - s <= WINDOW_SEC).slice(0, limit);

  if (upcoming.length === 0) {
    const f = firstSec ?? 0;
    return {
      status: 'ended',
      departures: [],
      firstSec: f,
      lastSec,
      untilFirstSec: f > s ? f - s : f + DAY - s,
    };
  }

  const departures: DynamicDeparture[] = upcoming.map((c) => {
    const view = rearrangeView(c.line.code, c.line.master, c.line.trains, c.dayMs);
    // 運転整理で、この駅から出なくなった列車(終点が手前に変わった・始発が先に変わった)は、もとの行のまま、運転見合わせとして出す(区間が止まっているため)
    const rearrangedRow = view?.rows[c.ti];
    const departs = !rearrangedRow || departsFrom(rearrangedRow, c.line.stationIdx);
    const train = (departs ? rearrangedRow : undefined) ?? c.line.trains[c.ti];
    const stops = train[5];
    const depTs = base + c.eff * 1000;
    // この駅を出る停車駅の番号(混雑・運転整理の遅れの位置)
    let k = -1;
    for (let i = 0; i * 3 < stops.length; i++) {
      if (stops[i * 3] === c.line.stationIdx && stops[i * 3 + 2] !== -1) {
        k = i;
        break;
      }
    }
    let eff = resolveDelay(LINE_IDS[c.line.code] || 'kanzaki', c.line.code, train[0], c.dayMs, platform, {
      stationName: data.stationName,
    }, train[4], view && departs && k >= 0 ? { view, stopIdx: k } : undefined);
    if (!departs) eff = { delayMinutes: 0, isSuspended: true };
    const hh = String(Math.floor(c.eff / 3600) % 24).padStart(2, '0');
    const mm = String(Math.floor((c.eff % 3600) / 60)).padStart(2, '0');
    // 今の混雑の目安(公開後だけ): この駅を出た直後の区間。遅れて3分以上なら1つ上げる。データが無いときは、なし
    let crowd: number | undefined;
    if (isLaunched()) {
      const lv = k >= 0 ? trainSegmentLevel(dayTypeOf(c.dayMs), c.line.code, train[0], k + (view?.offset.get(train[0]) ?? 0)) : undefined;
      crowd = lv === undefined ? undefined : bumpForDelay(lv, eff.delayMinutes);
    }
    return {
      id: `dia-${c.line.code}-${train[0]}-${depTs}`,
      lineName: c.line.master.name,
      trainType: displayType(c.line.master.types[train[1]]?.[0] ?? '各停'),
      destination: trainDestName(c.line.master, train),
      departureTime: `${hh}:${mm}`,
      departureTimestamp: depTs,
      isFirstTrain: c.first,
      isLastTrain: c.last,
      isOrigin: normalizeName(trainOriginName(c.line.master, train)) === normalizeName(c.line.master.stations[c.line.stationIdx]?.[0] ?? ''),
      originalDestination: departs ? view?.origDest.get(train[0]) : undefined,
      delayMinutes: eff.delayMinutes,
      isSuspended: eff.isSuspended,
      platform: departurePlatformOfRow(train, c.line.stationIdx),
      crowd,
    };
  });

  return { status: 'ok', departures };
};

// 0時からの秒数を "HH:MM" にする(24時以降は0時台に戻す)
export const formatDiaTime = (sec: number): string => {
  const h = Math.floor(sec / 3600) % 24;
  const m = Math.floor((sec % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};


// ---------------------------------------------------------------------------
// 列車位置(いまどの駅・どの駅間にいるか)
// ---------------------------------------------------------------------------

export interface LineData {
  code: string;
  master: MasterLine;
  trains: TrainRow[];
  // 直通の特急を、1本の路線として扱うために、2つの路線をつないだ仮のデータのとき: 駅ごとの、もとの路線(接続の駅は、前の路線)
  stationLines?: string[];
}

const lineCache = new Map<string, LineData>();

// 環状線の一周の営業キロ(埼千環状線は、ダイヤ作成時の駅間距離の合計)
const LOOP_LENGTH_KM: Record<string, number> = { SC: 108.1 };

// 最後の起点までの距離
const loopEndKm = (master: MasterLine): number => {
  const km = master.stations.map((st) => st[1]);
  const n = km.length;
  return master.loopKm ?? km[n - 1] + (km[n - 1] - km[n - 2]);
};

export const getCachedLineData = (code: string): LineData | undefined => lineCache.get(code);

// 直通の特急(公開後の特急めぐり)は、前後の2つの路線にまたがるので、片方を読むときは、もう片方もいっしょに読む
// (つないだ時刻・号数に、両方の路線が要るため)。公開前は、これまでどおり、1路線だけ
const JOINED_PARTNER: Record<string, string> = { SC: 'TC', TC: 'SC' };

// 1路線ぶんの全列車を読み込む(列車位置の表示用)
export const loadLineData = async (code: string): Promise<LineData> => {
  const partner = isLaunched() ? JOINED_PARTNER[code] : undefined;
  const [data] = await Promise.all([loadOneLine(code), partner ? loadOneLine(partner) : undefined]);
  return data;
};

const loadOneLine = async (code: string): Promise<LineData> => {
  const cached = lineCache.get(code);
  if (cached) return cached;
  const master = await loadMaster();
  await ensureCrowd();
  const found = master[code];
  if (!found) throw new Error(`路線が見つかりません (${code})`);
  // 環状線の一周の距離は、ダイヤのデータに無いので、作成時の値を補う(データに loopKm があればそちらを使う)
  const cfg: MasterLine = found.loop && found.loopKm == null && LOOP_LENGTH_KM[code] ? { ...found, loopKm: LOOP_LENGTH_KM[code] } : found;
  const trains = await loadOnce<TrainRow[]>(`${code}_trains.json`);
  const data: LineData = { code, master: cfg, trains };
  lineCache.set(code, data);
  return data;
};

export interface DiaLiveTrain {
  id: string;
  direction: 1 | 2;
  trainType: string;
  destination: string;
  originalDestination?: string; // 運転整理で行き先が変わった列車の、もとの行き先
  carCount: number;
  // 表示用の駅の並びで「この駅の行(isBetweenなら、この駅と次の駅の間)」に置く駅名
  stationName: string;
  isBetween: boolean;
  isStopStation: boolean;
  endStationName: string; // この路線の中での、最後の停車駅(行先がこれと違えば、ほかの路線へ直通)
  delayMinutes: number;
  // 混雑レベル(1〜6。公開後で、データを読み込み済みのときだけ)。crowd は、その駅を出たあとの区間。遅れて(3分以上)いれば、1つ上げてある
  crowdNow?: number;
  timetable: { stationName: string; scheduledTime: string; estimatedTime: string; crowd?: number }[];
  // 列車の詳細(公開後の新しい画面)用
  trainNo: string;
  runNo?: string; // 運行番号(例: 61K。電車の前面に出す番号。新しいダイヤだけ)
  typeName: string; // ダイヤ上の種別名(例: 特急(Nライナー))
  paid: boolean; // 有料の特急
  expressBand?: string; // 有料の特急の、見出しの名前(例: Nライナー)
  expressName?: string; // 有料の特急の、号つきの名前(例: Nライナー5号)
  // これから通る駅(止まる駅と、通過する駅)。通過する駅は、時刻なし
  // platform: その駅の番線(公開後のダイヤだけ。止まる駅だけ。無いときは、なし)
  rows: { stationName: string; pass: boolean; scheduledTime?: string; estimatedTime?: string; platform?: string }[];
}

// 有料の特急の、見出しの名前と、号つきの名前(予約の画面と、同じ番号の付け方)
export const expressNames = (data: LineData, train: TrainRow): { band: string; name: string } | undefined => {
  // 直通の特急は、2つの路線をつないだ番号の付け方(予約の画面と同じ)。つないだデータが、まだ読めていなければ、名前なし
  const joined = joinedKeyOf(data, train);
  if (joined) {
    const jd = getCachedExpressData(joined);
    const jt = jd?.trains.find((t) => t[0] === train[0]);
    if (!jd || !jt) return undefined;
    const e = EXPRESS_TYPES[joined];
    const jDir = jd.master.dirs.indexOf(jt[2]) === 1 ? 1 : 0;
    const ofJoined = jd.trains.filter((t) => t[1] === jt[1] && t[2] === jt[2]).sort((a, b) => a[4] - b[4]);
    const n = ofJoined.findIndex((t) => t[0] === train[0]);
    if (n < 0) return undefined;
    const band = e.label.replace(/^特急/, '');
    return { band, name: `${band}${e.numberBase + n * 2 + 1 + jDir}号` };
  }
  const key = Object.values(EXPRESS_TYPES).find((e) => e.lineCode === data.code && data.master.types[train[1]]?.[0] === e.typeName);
  if (!key) return undefined;
  const typeIdx = train[1];
  const dirIdx = data.master.dirs.indexOf(train[2]) === 1 ? 1 : 0;
  const ofType = data.trains.filter((t) => t[1] === typeIdx && t[2] === train[2]).sort((a, b) => a[4] - b[4]);
  const i = ofType.findIndex((t) => t[0] === train[0]);
  if (i < 0) return undefined;
  const band = key.label.replace(/^特急/, '');
  return { band, name: `${band}${key.numberBase + i * 2 + 1 + dirIdx}号` };
};

// direction: 1=各路線の1つ目の方向(下り/外回り) 2=もう一方
// lineId: 運行指令(遅延・見合わせ)の路線ID。運転見合わせの列車は含めない
export const computeLiveTrains = (data: LineData, lineId: string, direction: 1 | 2, nowMs: number): DiaLiveTrain[] => {
  const { master } = data;
  const n = master.stations.length;
  const loop = master.loop;
  const dirCode = master.dirs[direction - 1];
  const km = master.stations.map((st) => st[1]);

  const dayStart = new Date(nowMs);
  dayStart.setHours(0, 0, 0, 0);
  const base = dayStart.getTime();
  const s = (nowMs - base) / 1000;

  // 進行方向に沿った位置(pos)と、表示用の駅の番号(idx)の対応
  // 環状線は、最後に起点の東京へ戻るぶんを pos = n として持つ
  const lastPos = loop ? n : n - 1;
  const idxOfPos = (pos: number): number => {
    if (loop) return direction === 1 ? pos % n : (n - pos) % n;
    return direction === 1 ? pos : n - 1 - pos;
  };
  const posOfStop = (idx: number, isFirst: boolean): number => {
    if (loop) {
      if (idx === 0) return isFirst ? 0 : lastPos;
      return direction === 1 ? idx : n - idx;
    }
    return direction === 1 ? idx : n - 1 - idx;
  };
  // 起点側からの距離(km)。環状線の最後の東京までの距離は、最後の駅間の長さで見積もる
  const kmEnd = loopEndKm(master);
  const kmOfPos = (pos: number): number => {
    if (loop) {
      if (direction === 1) return pos < n ? km[pos] : kmEnd;
      return pos === 0 ? 0 : kmEnd - km[idxOfPos(pos)];
    }
    return direction === 1 ? km[pos] : km[n - 1] - km[idxOfPos(pos)];
  };

  const result: DiaLiveTrain[] = [];
  for (let ti = 0; ti < data.trains.length; ti++) {
    if (data.trains[ti][2] !== dirCode) continue;

    // 24時以降も走る列車があるので、「今日の秒数」と「翌日の秒数(24時間足す)」の両方で調べる。
    // 運転整理の結果は、ダイヤの日ごとに違うので、調べる日の分を重ねた行で確かめる
    let found: { t: TrainRow; view: RearrangeView | null; nowSec: number } | undefined;
    for (const x of [s, s + DAY]) {
      const view = rearrangeView(data.code, master, data.trains, x === s ? base : base - DAY * 1000);
      const row = view?.rows[ti] ?? data.trains[ti];
      if (x >= row[4] && x <= row[4] + row[5][row[5].length - 2]) {
        found = { t: row, view, nowSec: x };
        break;
      }
    }
    if (!found) continue;
    const { t, view, nowSec } = found;
    const t0 = t[4];
    const arr = t[5];

    const stops: { pos: number; A: number; D: number }[] = [];
    for (let i = 0; i < arr.length; i += 3) {
      const a = arr[i + 1];
      const d = arr[i + 2];
      stops.push({
        pos: posOfStop(arr[i], i === 0),
        A: t0 + (a === -1 ? d : a),
        D: t0 + (d === -1 ? a : d),
      });
    }

    let atStop = -1;
    let segment = -1;
    for (let k = 0; k < stops.length; k++) {
      if (nowSec >= stops[k].A && nowSec <= stops[k].D) {
        atStop = k;
        break;
      }
      if (k < stops.length - 1 && nowSec > stops[k].D && nowSec < stops[k + 1].A) {
        segment = k;
        break;
      }
    }
    if (atStop < 0 && segment < 0) continue;

    let stationName: string;
    let isBetween: boolean;
    let isStopStation: boolean;
    let futureFrom: number;
    let passedFrom = -1; // 駅間を走っているとき、次の停車駅の前の、これから通過する駅の最初の位置(停車中は、なし)

    if (atStop >= 0) {
      stationName = master.stations[idxOfPos(stops[atStop].pos)][0];
      isBetween = false;
      isStopStation = true;
      futureFrom = atStop;
    } else {
      // 停車駅の間: 通過する駅の時刻は、距離に比例して見積もる(ダイヤ作成時と同じ考え方)
      const from = stops[segment];
      const to = stops[segment + 1];
      const kmFrom = kmOfPos(from.pos);
      const kmTo = kmOfPos(to.pos);
      let passed = from.pos;
      passedFrom = -1; // (下で決める)
      for (let r = from.pos + 1; r < to.pos; r++) {
        const frac = kmTo === kmFrom ? 0 : (kmOfPos(r) - kmFrom) / (kmTo - kmFrom);
        if (from.D + frac * (to.A - from.D) <= nowSec) passed = r;
      }
      const i1 = idxOfPos(passed);
      const i2 = idxOfPos(passed + 1);
      // 環状線の新宿〜東京(最後の東京へ戻る区間)は、駅の並びの一番下(新宿の下)に、つなぎの区間として表示する
      const isLoopClosure = master.loop && Math.min(i1, i2) === 0 && Math.max(i1, i2) === n - 1;
      if (Math.abs(i1 - i2) !== 1 && !isLoopClosure) continue;
      stationName = master.stations[isLoopClosure ? n - 1 : Math.min(i1, i2)][0];
      isBetween = true;
      isStopStation = stops.some((st) => st.pos === passed);
      futureFrom = segment + 1;
      passedFrom = passed + 1; // すでに通りすぎた駅のあとから、次の停車駅までの、通過する駅
    }

    const serviceDayMs = nowSec === s ? base : base - DAY * 1000;
    const eff = resolveDelay(lineId, data.code, t[0], serviceDayMs, direction, {
      stationName,
      isBetween,
    }, t0, view ? { view, stopIdx: atStop >= 0 ? atStop : segment } : undefined);
    if (eff.isSuspended) continue;
    const delay = eff.delayMinutes;

    // k番目の停車駅の遅れ。運転整理の結果があれば、駅ごと(発車案内と同じ分数)。無ければ、いまの遅れをそのまま
    const delayAt = (k: number): number =>
      view ? resolveDelay(lineId, data.code, t[0], serviceDayMs, direction, { stationName: master.stations[t[5][k * 3]][0] }, t0, { view, stopIdx: k }).delayMinutes : delay;

    // 混雑(公開後だけ): k番目の停車駅を出たあとの区間のレベル。遅れていれば、人がたまるので、1つ上げる
    const crowdDay = dayTypeOf(serviceDayMs);
    const crowdAt = (k: number, delayThere: number = delay): number | undefined => {
      if (!isLaunched()) return undefined;
      const base = trainSegmentLevel(crowdDay, data.code, t[0], k + (view?.offset.get(t[0]) ?? 0));
      return base === undefined ? undefined : bumpForDelay(base, delayThere);
    };
    const timetable = stops.slice(futureFrom).map((st, i) => ({
      stationName: master.stations[idxOfPos(st.pos)][0],
      scheduledTime: formatDiaTime(st.A),
      estimatedTime: formatDiaTime(st.A + delayAt(futureFrom + i) * 60),
      crowd: crowdAt(futureFrom + i, delayAt(futureFrom + i)),
    }));

    // これから通る駅の一覧(通過する駅も入れる)
    const rows: DiaLiveTrain['rows'] = [];
    const pushPass = (fromPos: number, toPos: number) => {
      for (let r = fromPos; r < toPos; r++) {
        const nm = master.stations[idxOfPos(r)]?.[0];
        if (nm) rows.push({ stationName: nm, pass: true });
      }
    };
    if (passedFrom >= 0 && futureFrom < stops.length) pushPass(passedFrom, stops[futureFrom].pos);
    for (let k = futureFrom; k < stops.length; k++) {
      rows.push({
        stationName: master.stations[idxOfPos(stops[k].pos)][0],
        pass: false,
        scheduledTime: formatDiaTime(stops[k].A),
        estimatedTime: formatDiaTime(stops[k].A + delayAt(k) * 60),
        platform: platformAtStop(t, k),
      });
      if (k + 1 < stops.length) pushPass(stops[k].pos + 1, stops[k + 1].pos);
    }
    const names = expressNames(data, t);

    const typeName = master.types[t[1]]?.[0] ?? '各停';
    result.push({
      id: `dia-${data.code}-${t[0]}`,
      direction,
      trainType: displayType(typeName),
      destination: trainDestName(master, t),
      originalDestination: view?.origDest.get(t[0]),
      carCount: trainCarCount(data.code, typeName, t[0]),
      stationName,
      isBetween,
      isStopStation,
      endStationName: master.stations[idxOfPos(stops[stops.length - 1].pos)]?.[0] ?? '',
      delayMinutes: delay,
      crowdNow: crowdAt(atStop >= 0 ? atStop : segment),
      timetable,
      trainNo: t[0],
      runNo: t[6],
      typeName,
      paid: master.types[t[1]]?.[2] === 1,
      expressBand: names?.band,
      expressName: names?.name,
      rows,
    });
  }

  return result;
};


// ---------------------------------------------------------------------------
// 特急の予約(予約画面で使う)
// ---------------------------------------------------------------------------

export const EXPRESS_TYPES = {
  ayami: { lineCode: 'SC', typeName: '特急あやみ', label: '特急あやみ', numberBase: 100 },
  nliner: { lineCode: 'Y', typeName: '特急(Nライナー)', label: '特急Nライナー', numberBase: 0 },
  meguri: { lineCode: 'TC', typeName: '特急めぐり', label: '特急めぐり', numberBase: 0 },
  sumikaze: { lineCode: 'TK', typeName: '特急すみかぜ', label: '特急すみかぜ', numberBase: 0 }, // 高宮線(非表示のあいだは、予約に出さない)
} as const;

export type ExpressKey = keyof typeof EXPRESS_TYPES;

// その特急を、いま見せてよいか。高宮線の特急(すみかぜ)は、tkLine.ts のスイッチが入るまで、どの画面にも出さない・読み込まない
export const isExpressVisible = (key: ExpressKey): boolean => EXPRESS_TYPES[key].lineCode !== TK_CODE || isTkLaunched();
export const visibleExpressKeys = (): ExpressKey[] => (Object.keys(EXPRESS_TYPES) as ExpressKey[]).filter(isExpressVisible);

// 特急の予約で使う、もとの路線のコード(直通の特急は、つないだ2つの路線。ほかは、その路線だけ)
export const expressSourceLines = (key: ExpressKey): string[] => {
  const j = JOINED_EXPRESS[key as keyof typeof JOINED_EXPRESS];
  return j && isLaunched() ? [...j.lines] : [EXPRESS_TYPES[key].lineCode];
};

// 直通の特急(公開後の特急めぐり: 東京〜日立)は、前の路線と後の路線にまたがる。予約では、2つの路線を、駅の並びと時刻をつないだ
// 1本の仮の路線として扱う(号数・乗る駅・降りる駅・営業キロが、東京〜日立で通しになる)。接続の駅で、前の部分の着と、後の部分の発を、1つの駅にまとめる
const JOINED_EXPRESS = {
  meguri: { lines: ['SC', 'TC'] as const, junction: '松戸' },
} as const;

const joinedKeyOf = (data: LineData, train: TrainRow): keyof typeof JOINED_EXPRESS | undefined => {
  if (!isLaunched()) return undefined;
  return (Object.keys(JOINED_EXPRESS) as (keyof typeof JOINED_EXPRESS)[]).find(
    (k) => (JOINED_EXPRESS[k].lines as readonly string[]).includes(data.code) && data.master.types[train[1]]?.[0] === EXPRESS_TYPES[k].typeName
  );
};

const joinedCache = new Map<string, LineData>();

const buildJoined = (key: keyof typeof JOINED_EXPRESS, a: LineData, b: LineData): LineData | undefined => {
  const typeName = EXPRESS_TYPES[key].typeName;
  const junction = JOINED_EXPRESS[key].junction;
  const jA = a.master.stations.findIndex((s) => normalizeName(s[0]) === junction);
  const jB = b.master.stations.findIndex((s) => normalizeName(s[0]) === junction);
  if (jA < 0 || jB < 0) return undefined;
  const kmA = a.master.stations[jA][1];
  const kmB = b.master.stations[jB][1];
  // 仮の路線の駅: a の起点から接続駅まで + b の接続駅の次から終点まで(営業キロは、つづけて足す)
  const stations: [string, number][] = [
    ...a.master.stations.slice(0, jA + 1).map(([n, km]) => [n, km] as [string, number]),
    ...b.master.stations.slice(jB + 1).map(([n, km]) => [n, km - kmB + kmA] as [string, number]),
  ];
  const stationLines = [...a.master.stations.slice(0, jA + 1).map(() => a.code), ...b.master.stations.slice(jB + 1).map(() => b.code)];
  const mapA = (i: number) => (i <= jA ? i : -1);
  const mapB = (i: number) => (i === jB ? jA : i > jB ? jA + (i - jB) : -1);

  const typeA = a.master.types.findIndex((t) => t[0] === typeName);
  const typeB = b.master.types.findIndex((t) => t[0] === typeName);
  const rowsB = new Map(b.trains.filter((t) => t[1] === typeB).map((t) => [t[0], t]));
  const trains: TrainRow[] = [];
  a.trains
    .filter((t) => t[1] === typeA && rowsB.has(t[0]))
    .forEach((ta) => {
      const tb = rowsB.get(ta[0])!;
      // 前の部分(早く始まるほう)と、後の部分
      const aFirst = ta[4] <= tb[4];
      const [t1, t2] = aFirst ? [ta, tb] : [tb, ta];
      const [m1, m2] = aFirst ? [mapA, mapB] : [mapB, mapA];
      const read = (t: TrainRow, m: (i: number) => number) => {
        const out: { st: number; arr: number; dep: number }[] = [];
        for (let k = 0; k < t[5].length; k += 3) out.push({ st: m(t[5][k]), arr: t[5][k + 1], dep: t[5][k + 2] });
        return out;
      };
      const s1 = read(t1, m1);
      const s2 = read(t2, m2);
      if (s1.some((s) => s.st < 0) || s2.some((s) => s.st < 0)) return; // 路線の範囲の外の駅がある列車は、つながない
      const off = t2[4] - t1[4];
      const last1 = s1[s1.length - 1];
      const first2 = s2[0];
      if (last1.st !== first2.st) return; // 接続の駅が合わない列車は、つながない
      const merged = [
        ...s1.slice(0, -1),
        { st: last1.st, arr: last1.arr, dep: first2.dep + off },
        ...s2.slice(1).map((s) => ({ st: s.st, arr: s.arr === -1 ? -1 : s.arr + off, dep: s.dep === -1 ? -1 : s.dep + off })),
      ];
      // 仮の路線では、東京側から日立側へ向かうのが下り(D)
      trains.push([ta[0], 0, aFirst ? 'D' : 'U', ta[3], t1[4], merged.flatMap((s) => [s.st, s.arr, s.dep]), ta[6]]);
    });
  return {
    code: `${a.code}+${b.code}`,
    master: { name: typeName, loop: false, stations, types: [[typeName, '特', 1]], dirs: ['D', 'U'] },
    trains,
    stationLines,
  };
};

// 予約で使う路線のデータ: 直通の特急は、2つの路線をつないだもの。ほかは、その路線のまま。まだ読み込んでいなければ undefined
export const getCachedExpressData = (key: ExpressKey): LineData | undefined => {
  const j = JOINED_EXPRESS[key as keyof typeof JOINED_EXPRESS];
  if (!j || !isLaunched()) return lineCache.get(EXPRESS_TYPES[key].lineCode);
  const hit = joinedCache.get(key);
  if (hit) return hit;
  const a = lineCache.get(j.lines[0]);
  const b = lineCache.get(j.lines[1]);
  if (!a || !b) return undefined;
  const built = buildJoined(key as keyof typeof JOINED_EXPRESS, a, b);
  if (built) joinedCache.set(key, built);
  return built;
};

export const loadExpressData = async (key: ExpressKey): Promise<LineData> => {
  const j = JOINED_EXPRESS[key as keyof typeof JOINED_EXPRESS];
  if (!j || !isLaunched()) return loadLineData(EXPRESS_TYPES[key].lineCode);
  await Promise.all(j.lines.map((l) => loadLineData(l)));
  const data = getCachedExpressData(key);
  if (!data) throw new Error('特急のダイヤをつなげませんでした');
  return data;
};

// その特急の列車の、始発駅と終着駅(直通なら、2つの路線をつないだ全体)。まだ読み込んでいなければ undefined
export const getExpressTrainEnds = (key: ExpressKey, trainNo: string): { from: string; to: string } | undefined => {
  const data = getCachedExpressData(key);
  const t = data?.trains.find((x) => x[0] === trainNo);
  if (!data || !t) return undefined;
  const s = t[5];
  return { from: data.master.stations[s[0]][0], to: data.master.stations[s[s.length - 3]][0] };
};

export interface ExpressTrip {
  code: string; // ダイヤ上の列車番号(例: 185051)
  trainName: string; // 例: 特急あやみ 101号
  directionLabel: string; // 下り / 上り / 外回り / 内回り
  depSec: number; // 乗車駅の発車(0時からの秒数)
  arrSec: number; // 降車駅の到着
  depTime: string; // HH:mm
  arrTime: string; // HH:mm
  minutes: number; // 乗車時間(分)
  destination: string; // この列車の終点
  distanceKm: number; // 乗車区間の営業キロ(運賃の計算に使う)
  boardLine?: string; // 乗車駅の、もとの路線(直通の特急をつないだデータのときだけ)
}

const findTypeIdx = (data: LineData, typeName: string): number =>
  data.master.types.findIndex((t) => t[0] === typeName);

// 乗車駅から降車駅まで、進行方向(dirIdx: 0か1)に乗ったときの営業キロ。環状線は一周のうち進行方向に進む分
export const tripDistance = (master: MasterLine, bIdx: number, dIdx: number, dirIdx: 0 | 1): number => {
  const km = master.stations.map((st) => st[1]);
  const n = km.length;
  if (!master.loop) return Math.abs(km[dIdx] - km[bIdx]);
  const kmEnd = loopEndKm(master);
  if (dirIdx === 0) return dIdx > bIdx ? km[dIdx] - km[bIdx] : kmEnd - km[bIdx] + km[dIdx];
  return dIdx < bIdx ? km[bIdx] - km[dIdx] : km[bIdx] + (kmEnd - km[dIdx]);
};

// 乗る方向: 一方向にしか進まない路線は駅の並びで決める。環状線は、短く着く方向にする
const chooseDirection = (master: MasterLine, bIdx: number, dIdx: number): 0 | 1 => {
  if (!master.loop) return dIdx > bIdx ? 0 : 1;
  return tripDistance(master, bIdx, dIdx, 0) <= tripDistance(master, bIdx, dIdx, 1) ? 0 : 1;
};

const stationIndexOf = (data: LineData, name: string): number =>
  data.master.stations.findIndex((st) => st[0] === normalizeName(name));

// その種別(特急)が停車する駅を、路線の並び順で返す(環状線の最後の東京は含めない)
export const getExpressStations = (data: LineData, typeName: string): string[] => {
  const typeIdx = findTypeIdx(data, typeName);
  const dirCode = data.master.dirs[0];
  const sample = data.trains.find((t) => t[1] === typeIdx && t[2] === dirCode);
  if (!sample) return [];
  const names: string[] = [];
  for (let i = 0; i < sample[5].length; i += 3) {
    const name = data.master.stations[sample[5][i]][0];
    if (!names.includes(name)) names.push(name);
  }
  // 列車によって停まる駅の並びが違う路線(高宮線のすみかぜ: 宇都宮〜高根沢だけの列車がある)は、どの列車かが停まる駅を、すべて出す(路線の並び順)。
  // 停まる駅の並びが1通りの路線(これまでの特急)は、上の並びのまま
  if (!data.master.loop) {
    const extra = new Set<number>();
    data.trains.forEach((t) => {
      if (t[1] !== typeIdx || t[2] !== dirCode) return;
      for (let i = 0; i < t[5].length; i += 3) if (!names.includes(data.master.stations[t[5][i]][0])) extra.add(t[5][i]);
    });
    if (extra.size > 0) {
      const idx = new Set<number>([...extra, ...names.map((n) => data.master.stations.findIndex((s) => s[0] === n))]);
      return [...idx].sort((a, b) => a - b).map((i) => data.master.stations[i][0]);
    }
  }
  return names;
};

// 乗車区間の営業キロ(列車がなくても運賃が出せるように、列車とは別に求める)
export const getTripDistanceKm = (data: LineData, boarding: string, destination: string): number => {
  const bIdx = stationIndexOf(data, boarding);
  const dIdx = stationIndexOf(data, destination);
  if (bIdx < 0 || dIdx < 0 || bIdx === dIdx) return 0;
  return tripDistance(data.master, bIdx, dIdx, chooseDirection(data.master, bIdx, dIdx));
};

// 乗車駅から降車駅まで乗れる特急を、発車の早い順に返す(24時以降に発車する列車は含めない)
export const findExpressTrips = (data: LineData, typeName: string, boarding: string, destination: string): ExpressTrip[] => {
  const { master } = data;
  const typeIdx = findTypeIdx(data, typeName);
  const bIdx = stationIndexOf(data, boarding);
  const dIdx = stationIndexOf(data, destination);
  if (typeIdx < 0 || bIdx < 0 || dIdx < 0 || bIdx === dIdx) return [];

  const dirIdx = chooseDirection(master, bIdx, dIdx);
  const dirCode = master.dirs[dirIdx];
  const distanceKm = tripDistance(master, bIdx, dIdx, dirIdx);
  const key = Object.values(EXPRESS_TYPES).find((e) => e.typeName === typeName);
  const label = key?.label ?? typeName;
  const base = key?.numberBase ?? 0;

  // 号数: 路線の1つ目の方向が奇数、もう一方が偶数。方向ごとに発車の早い順に 1,3,5… / 2,4,6…
  const ofType = data.trains.filter((t) => t[1] === typeIdx && t[2] === dirCode).sort((a, b) => a[4] - b[4]);
  const numberOf = new Map<string, number>();
  ofType.forEach((t, i) => numberOf.set(t[0], base + i * 2 + 1 + dirIdx));

  const trips: ExpressTrip[] = [];
  for (const t of ofType) {
    const stops: { idx: number; a: number; d: number }[] = [];
    for (let i = 0; i < t[5].length; i += 3) stops.push({ idx: t[5][i], a: t[5][i + 1], d: t[5][i + 2] });
    const i = stops.findIndex((st) => st.idx === bIdx);
    if (i < 0) continue;
    const j = stops.findIndex((st, k) => k > i && st.idx === dIdx);
    if (j < 0) continue;

    const depSec = t[4] + (stops[i].d !== -1 ? stops[i].d : stops[i].a);
    const arrSec = t[4] + (stops[j].a !== -1 ? stops[j].a : stops[j].d);
    if (depSec >= DAY) continue;

    trips.push({
      code: t[0],
      trainName: `${label} ${numberOf.get(t[0])}号`,
      directionLabel: master.loop ? (dirIdx === 0 ? '外回り' : '内回り') : dirIdx === 0 ? '下り' : '上り',
      depSec,
      arrSec,
      depTime: formatDiaTime(depSec),
      arrTime: formatDiaTime(arrSec),
      minutes: Math.round((arrSec - depSec) / 60),
      destination: master.stations[stops[stops.length - 1].idx][0],
      distanceKm,
      boardLine: data.stationLines?.[bIdx],
    });
  }
  return trips.sort((a, b) => a.depSec - b.depSec);
};

// ---------------------------------------------------------------------------
// 駅の時刻表(路線ごとの駅一覧と、駅ごとの1日の発車時刻)
// ---------------------------------------------------------------------------
export interface TimetableLine {
  code: string;
  name: string;
  loop: boolean;
  stations: string[];
}

export interface TimetableDeparture {
  sec: number;
  typeAbbr: string;
  typeName: string;
  paid: boolean;
  dest: string;
}

export interface TimetableDirection {
  code: string;
  label: string;
  // この方向で、いちばん多い行き先(表では、これと違う行き先だけ書く)
  mainDest: string;
  departures: TimetableDeparture[];
}

export interface StationTimetable {
  lineCode: string;
  lineName: string;
  stationName: string;
  directions: TimetableDirection[];
  types: { name: string; abbr: string; paid: boolean }[];
}

// 路線図用: 路線ごとの名前・駅の並び・営業キロ(master.json だけを読む。列車のデータは読まない)
export interface MasterSummary {
  name: string;
  loop: boolean;
  stations: [string, number][];
}
export const loadMasterSummary = async (): Promise<Record<string, MasterSummary>> => {
  const master = await loadMaster();
  const out: Record<string, MasterSummary> = {};
  Object.entries(master).forEach(([code, cfg]) => {
    out[code] = { name: cfg.name, loop: cfg.loop, stations: cfg.stations.map(([n, km]) => [n, km] as [string, number]) };
  });
  return out;
};

export const loadTimetableLines = async (): Promise<TimetableLine[]> => {
  const master = await loadMaster();
  // アプリ内の路線の並び(神埼線・神埼高速線・埼千環状線・土浦線)にそろえる
  const order = Object.keys(LINE_IDS);
  return Object.entries(master)
    .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
    .map(([code, cfg]) => ({
      code,
      name: cfg.name,
      loop: cfg.loop,
      stations: cfg.stations.map((s) => s[0]),
    }));
};

export const loadStationTimetable = async (lineCode: string, stationIdx: number): Promise<StationTimetable> => {
  const master = await loadMaster();
  const cfg = master[lineCode];
  if (!cfg || !cfg.stations[stationIdx]) throw new Error('駅が見つかりません');
  const [trains, file] = await Promise.all([
    loadOnce<TrainRow[]>(`${lineCode}_trains.json`),
    loadOnce<StationFile>(`${lineCode}_st${stationIdx}.json`),
  ]);

  const directions: TimetableDirection[] = cfg.dirs.map((dirCode, i) => {
    const label = cfg.loop
      ? i === 0 ? '外回り' : '内回り'
      : `${cfg.stations[i === 0 ? cfg.stations.length - 1 : 0][0]}方面`;
    const departures: TimetableDeparture[] = (file[dirCode] || []).map(([sec, typeIdx, trainIdx]) => {
      const type = cfg.types[typeIdx];
      return {
        sec,
        typeAbbr: type[1],
        typeName: type[0],
        paid: type[2] === 1,
        dest: trainDestName(cfg, trains[trainIdx]),
      };
    });

    const count = new Map<string, number>();
    departures.forEach((d) => count.set(d.dest, (count.get(d.dest) || 0) + 1));
    let mainDest = '';
    let best = 0;
    count.forEach((n, dest) => {
      if (n > best) {
        best = n;
        mainDest = dest;
      }
    });
    return { code: dirCode, label, mainDest, departures };
  });

  return {
    lineCode,
    lineName: cfg.name,
    stationName: cfg.stations[stationIdx][0],
    directions,
    types: cfg.types.map((t) => ({ name: t[0], abbr: t[1], paid: t[2] === 1 })),
  };
};
