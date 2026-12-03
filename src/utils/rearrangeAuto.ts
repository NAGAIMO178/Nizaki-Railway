// 運転整理を、乱数の遅れ(毎日、自動で出る遅れ)にも効かせる入口。画面も通信も持たない。
// 乱数の遅れは、管理者の操作がなくても出るので、利用者の端末が、それぞれエンジンを動かす。
// 乱数は「日付+列車番号+混雑データ」で決まるので、同じ版のアプリなら、どの端末でも同じ答えになる。
//
// 【受け渡しの決まり】(画面側は、これを守る)
//  - 返り値が null: 何も重ねない。いままでどおりの表示にする(トグルが切・混雑データが読めない ほか)。
//  - includesAutoDelay が true: result の遅れには、乱数の遅れと管理者の遅れが、すでに入っている。
//    result の値を、そのまま出す(0分は定時)。autoDelayMinutes も getEffectiveDelayForTrain も、足さない・代わりに使わない。
//    乱数で遅れた列車が、途中で回復して0分になることがあるので、「0なら乱数の遅れを出す」にしない。
//  - includesAutoDelay が false: result は、管理者が保存した結果。いままでの重ね方のまま。
//  - 分への直し方は、いまの rearrangeDelayAt と同じ(秒 ÷ 60 の四捨五入。終点は着、ほかは発)。
//
// 【混雑データ】乱数の遅れやすさは、混雑データで変わる。高宮線の全列車ぶんの混雑レベルがそろわないとき(読み込み前・失敗・欠け)は、
//  整理をしない(null)。時間帯で代わりに決めた遅れでは、エンジンを動かさない(端末ごとに、整理の答えが分かれないようにする)。
//  呼ぶ前に、loadAllCrowdTrains() を待つ。
import { dayTypeOf, trainMaxLevel } from './crowd';
import { autoDelayMinutes } from './diaTimetable';
import type { LineDisruption } from './disruptionManager';
import { fixedDia, toCompact, type CompactResult, type RearrangeData, type RearrangeEvent } from './rearrange';
import { buildRearrangeEvents, type EffectiveDelay } from './rearrangeAdmin';
import { TK_CODE } from './tkLine';

export interface AppliedRearrange {
  result: CompactResult;
  includesAutoDelay: boolean;
}

/** その日の乱数の遅れを、エンジンの出来事にする(始発駅の発車で出る)。混雑データがそろわないときは null */
export const buildAutoDelayEvents = (data: RearrangeData, serviceDayStartMs: number): RearrangeEvent[] | null => {
  const day = dayTypeOf(serviceDayStartMs);
  if (data.trains.some((t) => trainMaxLevel(day, TK_CODE, t.no) === undefined)) return null;
  const events: RearrangeEvent[] = [];
  for (const t of data.trains) {
    const min = autoDelayMinutes(TK_CODE, t.no, serviceDayStartMs, t.nodes[0].sd);
    if (min > 0) events.push({ kind: 'delay', train: t.no, at: t.nodes[0].st, sec: min * 60 });
  }
  return events;
};

/**
 * 高宮線に、いま重ねる結果を決める。
 *  - トグルが切: null
 *  - 運転見合わせ・一部運休: 管理者が保存した結果(開始時刻は管理者の端末しか知らないので、ここでは計算し直さない。乱数の遅れは、まとめて計算しない)
 *  - 平常・遅れ: 乱数の遅れ(と、管理者の遅れ)を、まとめて計算する。同じ列車は、管理者の遅れを優先する(いまの表示と同じ)
 */
export const rearrangeFor = (args: {
  enabled: boolean;
  data: RearrangeData;
  serviceDayStartMs: number;
  disruption: LineDisruption | null;
  saved: CompactResult | null;
  effective?: EffectiveDelay;
}): AppliedRearrange | null => {
  const { enabled, data, serviceDayStartMs, disruption: d, saved, effective } = args;
  if (!enabled) return null;
  const fromSaved = saved ? { result: saved, includesAutoDelay: false } : null;
  const linked = d && d.linkToSystem && d.statusType !== 'normal' ? d : null;
  if (linked && linked.statusType !== 'delay') return fromSaved;
  const auto = buildAutoDelayEvents(data, serviceDayStartMs);
  if (!auto) return fromSaved;
  // 遅れの出来事は、時刻に依らない。ダイヤの日の始め(4時)を渡す
  const at = serviceDayStartMs + 4 * 3600 * 1000;
  const admin = linked ? buildRearrangeEvents(linked, data, at, effective, at) : [];
  const adminTrains = new Set(admin.map((e) => (e.kind === 'delay' ? e.train : '')));
  const events = [...admin, ...auto.filter((e) => e.kind === 'delay' && !adminTrains.has(e.train))];
  return { result: toCompact(data, fixedDia(data, events)), includesAutoDelay: true };
};
