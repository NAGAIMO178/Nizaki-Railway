// 利用者の端末で、乱数の遅れの運転整理を計算して、重ねる結果を用意する(rearrangeOverlay.ts に登録する)。
//  - 高宮線に連動する管理者の運行乱れ(平常以外・システムに連動)があるあいだは、端末では計算しない。管理者が保存した結果を、いままで通り重ねる
//    (保存した結果が無ければ、いままでの表示)。管理者の遅れまで端末で計算すると、全列車に出来事が入り、数秒かかって画面が固まるため。
//  - それ以外の日(乱数の遅れだけ)は、混雑データ・高宮線のダイヤ・配線を読み込んでから計算する(読めなければ、いままでの表示)。
//  - 計算(rearrangeFor)は、ダイヤの日ごとに1回だけ(毎秒や行ごとに回さない)。
import { loadAllCrowdTrains } from './crowd';
import { loadDiaFile, loadLineData } from './diaTimetable';
import { disruptionManager, type LineDisruption } from './disruptionManager';
import { buildData, type CompactResult, type RearrangeData } from './rearrange';
import { REARRANGE_LINE_ID } from './rearrangeAdmin';
import { rearrangeFor, type AppliedRearrange } from './rearrangeAuto';
import { setAutoProvider } from './rearrangeOverlay';
import { TK_CODE } from './tkLine';

let data: RearrangeData | null = null;
let preparing: Promise<void> | null = null;

const prepare = (): Promise<void> => {
  if (data) return Promise.resolve();
  preparing ??= (async () => {
    try {
      await loadAllCrowdTrains();
      const line = await loadLineData(TK_CODE);
      const wiring = (await loadDiaFile<Record<string, Record<string, { 配線: string; 折返し線: number }>>>('配線.json'))['高宮線'];
      data = buildData(line.trains, line.master, wiring);
    } catch {
      // 読めなければ、次の機会にやり直す(そのあいだは、いままでの表示)
    } finally {
      preparing = null;
    }
  })();
  return preparing;
};

/** 高宮線に連動する管理者の運行乱れ(平常以外・システムに連動)。自動解除の時刻を過ぎたものは、含まない */
const linkedDisruption = (): LineDisruption | null => {
  const d = disruptionManager.getLineDisruption(REARRANGE_LINE_ID);
  return d && d.linkToSystem && d.statusType !== 'normal' ? d : null;
};

const CACHE_MAX = 12; // 経路検索で別の日を調べても、増え続けないように
const cache = new Map<number, AppliedRearrange | null>();

/** 直近に、計算(rearrangeFor)にかかった時間(ms)と、計算した回数(確認用) */
export const rearrangeStats = { lastMs: 0, count: 0 };

const applied = (serviceDayStartMs: number, saved: CompactResult | null): AppliedRearrange | null | undefined => {
  // 運行乱れがあるかは、毎回確かめる(出た・解除された・自動で期限が切れた ときに、すぐ切り替わる)
  if (linkedDisruption()) return saved ? { result: saved, includesAutoDelay: false } : null;
  if (!data) return undefined;
  const hit = cache.get(serviceDayStartMs);
  if (hit !== undefined) return hit;
  const started = performance.now();
  const value = rearrangeFor({ enabled: true, data, serviceDayStartMs, disruption: null, saved: null });
  rearrangeStats.lastMs = performance.now() - started;
  rearrangeStats.count += 1;
  // 混雑のデータがそろわず計算できなかったときは、覚えない(次の機会にやり直す)
  if (!value) return undefined;
  cache.set(serviceDayStartMs, value);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as number);
  return value;
};

export const rearrangeProvider = { prepare, applied };
setAutoProvider(rearrangeProvider);
