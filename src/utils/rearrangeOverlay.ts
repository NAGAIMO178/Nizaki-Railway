// 運転整理(ダイヤ整理案)の、利用者の端末側の入口。結果(短い形)を、元のダイヤに重ねて見せる。重ねる結果は、次の2つ:
//  - 乱数の遅れ(と管理者の遅れ)を、この端末で整理した結果(rearrangeAuto.ts の rearrangeFor。計算は rearrangeLive.ts)
//  - 管理者の端末が保存した結果(運転見合わせなど。GAS から読む)
//  - トグルが OFF・取得に失敗などのときは、何も重ねない(いまのダイヤのまま)。
//  - 画面と探索は、ダイヤの行(TrainRow)と遅れを、ここの rearrangeView を通して読む。入口は、ここ1か所。
import { callGas } from './accountApi';
import { buildData, fromCompact, type CompactResult } from './rearrange';
import type { TrainRow } from './diaTimetable';
import type { AppliedRearrange } from './rearrangeAuto';
import { serviceDayStartOf } from './serviceDay';
import { isTkLaunched, TK_CODE } from './tkLine';

type Raw = Record<string, unknown>;

const isTriple = (x: unknown): x is [unknown, unknown, unknown] => Array.isArray(x) && x.length === 3;

// GAS から受け取った中身(短い形)が、読める形かを確かめる(読めなければ null。画面は、いまのダイヤのまま)
export const parseSaved = (raw: unknown): CompactResult | null => {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Raw;
  if (c.v !== 1) return null;
  if (!Array.isArray(c.cancelled) || !c.cancelled.every((s) => typeof s === 'string')) return null;
  if (!Array.isArray(c.pass) || !c.pass.every((p) => isTriple(p) && typeof p[0] === 'string' && typeof p[1] === 'string' && typeof p[2] === 'number')) return null;
  if (!Array.isArray(c.hold) || !c.hold.every((p) => isTriple(p) && typeof p[0] === 'string' && typeof p[1] === 'number' && typeof p[2] === 'number')) return null;
  if (!Array.isArray(c.trains)) return null;
  for (const t of c.trains as Raw[]) {
    if (!t || typeof t.no !== 'string') return null;
    if (t.o !== undefined && typeof t.o !== 'number') return null;
    if (t.d !== undefined && typeof t.d !== 'number') return null;
    if (t.x !== undefined && !(Array.isArray(t.x) && t.x.every((p) => isTriple(p) && p.every((n) => typeof n === 'number')))) return null;
  }
  return c as unknown as CompactResult;
};

// ---------- 取得(トグルと結果) ----------
let current: CompactResult | null = null;

export const getSavedRearrange = (): CompactResult | null => current;
export const setSavedRearrange = (saved: CompactResult | null): void => {
  current = saved;
};

// トグル(管理者のスイッチの表示用): 失敗・アクションが無いときは OFF 扱い
export const fetchRearrangeFlag = async (): Promise<boolean> => {
  try {
    const res = (await callGas('getRearrangeFlag', {})) as unknown as Raw;
    return res.status === 'success' && res.enabled === true;
  } catch {
    return false;
  }
};

// ---------- トグルの覚え ----------
// null = まだ聞いていない。取れないときは、切の扱い。聞くのは、5分に1回
const FLAG_TTL_MS = 5 * 60 * 1000;
let flag: boolean | null = null;
let flagAt = 0;
export const noteRearrangeFlag = (enabled: boolean | null, nowMs: number = Date.now()): void => {
  flag = enabled;
  flagAt = enabled === null ? 0 : nowMs;
};

// ---------- 乱数の遅れの整理(利用者の端末で計算する分) ----------
// 計算する側(rearrangeLive.ts)が登録する。ここから直接は読み込まない(ダイヤの読み込みと、循環しないように)
export interface AutoProvider {
  prepare: () => Promise<void>; // 混雑データ・ダイヤ・配線を読み込む
  applied: (serviceDayStartMs: number, saved: CompactResult | null) => AppliedRearrange | null | undefined; // undefined = まだ用意ができていない
}
let provider: AutoProvider | null = null;
export const setAutoProvider = (p: AutoProvider | null): void => {
  provider = p;
};

// トグルを(5分に1回)確かめ、入っているときだけ、管理者の保存した結果を読み、乱数の遅れの整理の用意をする。
// 保存した結果は、サーバーが、結果が無い・運行乱れが解除された・内容が変わった ときに null を返す。失敗したときも、重ねない
export const syncRearrange = async (): Promise<void> => {
  if (!isTkLaunched()) {
    current = null;
    return;
  }
  if (flag === null || Date.now() - flagAt >= FLAG_TTL_MS) noteRearrangeFlag(await fetchRearrangeFlag());
  if (!flag) {
    current = null;
    return;
  }
  try {
    const res = (await callGas('getRearrangeResult', {})) as unknown as Raw;
    current = res.status === 'success' ? parseSaved(res.result) : null;
  } catch {
    current = null;
  }
  await provider?.prepare();
};

/** 保存した結果は、いまの分(いまのダイヤの日と、きょうの日付の分)にだけ重ねる(別の日の経路検索には、重ねない) */
const savedFor = (serviceDayStartMs: number, nowMs: number): CompactResult | null => {
  const today = new Date(nowMs);
  today.setHours(0, 0, 0, 0);
  return serviceDayStartMs === serviceDayStartOf(nowMs) || serviceDayStartMs === today.getTime() ? current : null;
};

/** この日に重ねる結果。何も重ねないときは null */
export const appliedFor = (serviceDayStartMs: number, nowMs: number = Date.now()): AppliedRearrange | null => {
  if (flag === false) return null;
  const saved = savedFor(serviceDayStartMs, nowMs);
  const fromSaved: AppliedRearrange | null = saved ? { result: saved, includesAutoDelay: false } : null;
  if (!flag || !provider || !isTkLaunched()) return fromSaved;
  const auto = provider.applied(serviceDayStartMs, saved);
  return auto === undefined ? fromSaved : auto;
};

// ---------- 重ねる(行の読み替え) ----------
export interface RearrangeView {
  rows: TrainRow[]; // 入力の行と同じ並び。行き先・始発が変わった列車だけ、行を作り直してある(それ以外は同じ行)
  cancelled: Set<string>; // 運休の列車番号
  delays: Map<string, number[]>; // 列車番号 → 停車駅ごとの遅れ(分)。0 だけの列車は入れない
  offset: Map<string, number>; // 列車番号 → 始発が切り直されたときの、もとの停車駅の番号とのずれ
  origDest: Map<string, string>; // 列車番号 → 行き先(終点側)が変わった列車の、もとの行き先の駅名(始発だけが変わった列車は入れない)
  includesAutoDelay: boolean; // true: 遅れに、乱数の遅れも管理者の遅れも入っている(0分は定時。ほかの遅れを足さない)
}

type MasterArg = Parameters<typeof buildData>[1];

const viewCache = new WeakMap<CompactResult, { rows: TrainRow[]; includesAutoDelay: boolean; view: RearrangeView }>();

/**
 * 路線 code のダイヤの行を、直したあとのダイヤに読み替える。重ねるものが無いときは null(いまのダイヤのまま)。
 * いまは高宮線(TK)だけ。
 */
export const rearrangeView = (code: string, master: unknown, rows: TrainRow[], serviceDayStartMs: number = serviceDayStartOf(Date.now())): RearrangeView | null => {
  if (code !== TK_CODE) return null;
  const applied = appliedFor(serviceDayStartMs);
  if (!applied) return null;
  const saved = applied.result;
  const hit = viewCache.get(saved);
  if (hit && hit.rows === rows && hit.includesAutoDelay === applied.includesAutoDelay) return hit.view;

  const data = buildData(rows, master as MasterArg, {});
  const fx = fromCompact(data, saved);
  const byNo = new Map(fx.trains.map((t) => [t.no, t]));
  const delays = new Map<string, number[]>();
  const offset = new Map<string, number>();
  const origDest = new Map<string, string>();
  const stationName = (i: number): string => (master as { stations: [string, number][] }).stations[i]?.[0] ?? '';

  const out = rows.map((row) => {
    const f = byNo.get(row[0]);
    if (!f) return row;
    const stops = f.nodes.filter((n) => n.stop);
    const mins = stops.map((n, j) => Math.round((j === stops.length - 1 ? n.arr - n.schedArr : n.dep - n.schedDep) / 60));
    if (mins.some((m) => m !== 0)) delays.set(row[0], mins);
    if (f.changedDest) {
      const from = row[7] ?? stationName(row[5][row[5].length - 3]);
      if (from && from !== f.dest) origDest.set(row[0], from);
    }
    if (!f.changedOrigin && !f.changedDest) return row;

    // 行き先・始発が変わった列車: 停車駅の並びを、切り直した範囲だけにする(時刻は時刻表のまま。遅れは別に持つ)
    const flatOld = row[5];
    let first = 0;
    for (let i = 0; i * 3 < flatOld.length; i++) {
      if (flatOld[i * 3] === stops[0].st) {
        first = i;
        break;
      }
    }
    if (first > 0) offset.set(row[0], first);
    const t0 = f.changedOrigin ? Math.round(stops[0].schedDep) : row[4];
    const flat: number[] = [];
    stops.forEach((n, j) => {
      flat.push(n.st, j === 0 ? -1 : Math.round(n.schedArr) - t0, j === stops.length - 1 ? -1 : Math.round(n.schedDep) - t0);
    });
    const plat = row[9] ? row[9].slice(first, first + stops.length) : undefined;
    const next: TrainRow = [
      row[0], row[1], row[2], row[3], t0, flat, row[6],
      f.changedDest ? f.dest : row[7],
      f.changedOrigin ? f.origin : row[8],
      plat,
    ];
    return next;
  });

  const view: RearrangeView = { rows: out, cancelled: new Set(fx.cancelled), delays, offset, origDest, includesAutoDelay: applied.includesAutoDelay };
  viewCache.set(saved, { rows, includesAutoDelay: applied.includesAutoDelay, view });
  return view;
};

/** 発車案内: この列車が、この駅(駅の番号)から出るか(終点まで・始発の前の駅では出ない) */
export const departsFrom = (row: TrainRow, stationIdx: number): boolean => {
  const flat = row[5];
  for (let i = 0; i * 3 < flat.length; i++) if (flat[i * 3] === stationIdx && flat[i * 3 + 2] !== -1) return true;
  return false;
};

/** 画面が使う、この列車の、停車駅 stopIdx での遅れ(分)。運休なら null */
export const rearrangeDelayAt = (view: RearrangeView, trainNo: string, stopIdx: number): { suspended: boolean; minutes: number } => {
  if (view.cancelled.has(trainNo)) return { suspended: true, minutes: 0 };
  return { suspended: false, minutes: view.delays.get(trainNo)?.[stopIdx] ?? 0 };
};
