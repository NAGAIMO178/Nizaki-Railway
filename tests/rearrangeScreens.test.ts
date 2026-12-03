// 乱数の遅れの運転整理を、画面(発車案内・列車位置)と、経路検索・予約の見張りにつないだときの決まり。
//  (a) 整理した結果(includesAutoDelay: true)では、0分は定刻(乱数の遅れに戻さない)
//  (b) 同じ列車・同じ駅は、どこでも同じ分数
//  (c) 重ねるものが無い(null)ときは、いままでどおり
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/utils/accountApi', () => ({ callGas: vi.fn(async () => ({ status: 'success' })) }));

import {
  autoDelayMinutes, computeBoard, computeLiveTrains, formatDiaTime, loadBoardData, loadLineData, rearrangedArrivalDelay, resolveTrainDelay, type LineData, type TrainRow,
} from '../src/utils/diaTimetable';
import { loadAllCrowdTrains } from '../src/utils/crowd';
import { appliedFor, noteRearrangeFlag, rearrangeView, setAutoProvider, setSavedRearrange } from '../src/utils/rearrangeOverlay';
import { rearrangeProvider, rearrangeStats } from '../src/utils/rearrangeLive';
import { searchRoutesInWindow } from '../src/utils/routeSearch';
import { DEFAULT_ROUTE_OPTIONS } from '../src/utils/routeOptions';
import type { CompactResult } from '../src/utils/rearrange';
import { disruptionManager, type LineDisruption } from '../src/utils/disruptionManager';

const EMPTY: CompactResult = { v: 1, cancelled: [], trains: [], pass: [], hold: [] };
const HOUR = 3600;
let line: LineData;
let names: string[];
let day: number; // 乱数の遅れがあり、停車駅ごとの分数が出る日(ダイヤの日の0時)

const autoOf = (t: TrainRow, d: number) => autoDelayMinutes('TK', t[0], d, t[4]);
const stopsOf = (t: TrainRow) => Array.from({ length: t[5].length / 3 }, (_, k) => ({ st: t[5][k * 3], arr: t[4] + t[5][k * 3 + 1], dep: t[4] + t[5][k * 3 + 2], hasDep: t[5][k * 3 + 2] !== -1 }));
const dirIdxOf = (t: TrainRow) => (line.master.dirs.indexOf(t[2]) === 1 ? 1 : 0) as 0 | 1;
const boardAt = async (stationIdx: number, platform: 1 | 2, ms: number) => computeBoard(await loadBoardData(names[stationIdx]), platform, ms, 40);
const entryFor = (board: ReturnType<typeof computeBoard>, no: string) => board.departures.find((d) => d.id.startsWith(`dia-TK-${no}-`));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 7, 8, 0, 0));
  await loadAllCrowdTrains();
  line = await loadLineData('TK');
  names = line.master.stations.map((s) => s[0]);
  await rearrangeProvider.prepare();
  // 乱数で遅れる列車がある日を選ぶ
  for (let i = 0; i < 20; i++) {
    const d = new Date(2026, 11, 7 + i).getTime();
    if (line.trains.filter((t) => autoOf(t, d) > 0).length >= 2) {
      day = d;
      break;
    }
  }
  vi.setSystemTime(day + 8 * HOUR * 1000);
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  localStorage.clear();
  setSavedRearrange(null);
  noteRearrangeFlag(true);
  setAutoProvider(rearrangeProvider);
});

describe('用意と、使い回し', () => {
  it('乱数の遅れの整理が重なる(includesAutoDelay: true)。同じ日は、計算し直さない', () => {
    const a = appliedFor(day)!;
    expect(a.includesAutoDelay).toBe(true);
    const n = rearrangeStats.count;
    for (let i = 0; i < 50; i++) appliedFor(day);
    expect(rearrangeStats.count).toBe(n);
    expect(rearrangeView('TK', line.master, line.trains, day)).toBe(rearrangeView('TK', line.master, line.trains, day));
  });
  it('高宮線のほかの路線には、重ねない', () => {
    expect(rearrangeView('Y', line.master, line.trains, day)).toBeNull();
  });
});

describe('(a) 整理した結果の0分は、定刻', () => {
  it('乱数では遅れる列車でも、結果が0分なら、発車案内・列車位置・探索・見張りで0分(乱数の遅れに戻さない)', async () => {
    setAutoProvider({ prepare: async () => undefined, applied: () => ({ result: { ...EMPTY }, includesAutoDelay: true }) });
    const t = line.trains.find((x) => autoOf(x, day) > 0)!;
    const s0 = stopsOf(t)[0];
    const dir = (dirIdxOf(t) + 1) as 1 | 2;
    const dep = entryFor(await boardAt(s0.st, dir, day + (s0.dep - 120) * 1000), t[0]);
    expect(dep?.delayMinutes).toBe(0);
    expect(computeLiveTrains(line, 'takamiya', dir, day + (s0.dep + 60) * 1000).find((x) => x.trainNo === t[0])?.delayMinutes).toBe(0);
    expect(resolveTrainDelay('TK', t[0], day, dirIdxOf(t), names[s0.st], t[4])).toEqual({ delayMinutes: 0, isSuspended: false });
  });
  it('管理者が保存した結果(false)では、これまでどおり、0分のところは乱数の遅れ', () => {
    setAutoProvider({ prepare: async () => undefined, applied: () => ({ result: { ...EMPTY }, includesAutoDelay: false }) });
    const t = line.trains.find((x) => autoOf(x, day) > 0)!;
    expect(resolveTrainDelay('TK', t[0], day, dirIdxOf(t), names[stopsOf(t)[0].st], t[4]).delayMinutes).toBe(autoOf(t, day));
  });
});

describe('(b) 同じ列車・同じ駅は、どの画面でも同じ分数', () => {
  const delayedTrains = () => {
    const v = rearrangeView('TK', line.master, line.trains, day)!;
    return line.trains.map((t, i) => ({ t, row: v.rows[i], d: v.delays.get(t[0]) })).filter((x) => x.d && x.d.some((m) => m > 0));
  };

  it('整理で遅れる列車がある(乱数の遅れと、その後ろに伝わる遅れ)', () => {
    expect(delayedTrains().length).toBeGreaterThan(0);
  });
  it('発車案内・探索と見張り(resolveTrainDelay)・列車位置の駅ごとの見込み時刻が、そろう', async () => {
    let checked = 0;
    for (const { t, d } of delayedTrains().slice(0, 6)) {
      const dir = (dirIdxOf(t) + 1) as 1 | 2;
      const stops = stopsOf(t);
      for (let k = 0; k < stops.length; k++) {
        const s = stops[k];
        if (!s.hasDep) continue;
        const want = d![k] ?? 0;
        const dep = entryFor(await boardAt(s.st, dir, day + (s.dep - 60) * 1000), t[0]);
        expect(dep?.delayMinutes, `${t[0]}@${names[s.st]} 発車案内`).toBe(want);
        expect(resolveTrainDelay('TK', t[0], day, dirIdxOf(t), names[s.st], t[4]).delayMinutes, `${t[0]}@${names[s.st]} 探索・見張り`).toBe(want);
        checked++;
      }
      // 列車位置: 始発を出た直後に、これからの駅の見込み時刻が、駅ごとの分数になる
      const live = computeLiveTrains(line, 'takamiya', dir, day + (stops[0].dep + 30) * 1000).find((x) => x.trainNo === t[0]);
      if (live) {
        expect(live.delayMinutes, `${t[0]} 列車位置`).toBe(d![0] ?? 0);
        for (const row of live.rows.filter((r) => !r.pass)) {
          const k = stops.findIndex((x) => names[x.st] === row.stationName);
          const base = t[4] + (t[5][k * 3 + 1] === -1 ? t[5][k * 3 + 2] : t[5][k * 3 + 1]);
          expect(row.estimatedTime, `${t[0]}@${row.stationName} 列車位置`).toBe(formatDiaTime(base + (d![k] ?? 0) * 60));
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
  it('経路検索: 乗る駅の遅れ・降りる駅の遅れが、発車案内と同じ', async () => {
    // 遅れのある列車ごとに、遅れている駅から、2つ先の停車駅まで。その列車が選ばれた区間で、分数を確かめる
    let checked = 0;
    for (const { t, d } of delayedTrains()) {
      const all = stopsOf(t);
      const k = all.findIndex((s, i) => s.hasDep && (d![i] ?? 0) > 0);
      if (k < 0 || k + 1 >= all.length) continue;
      const toK = Math.min(k + 2, all.length - 1);
      const s = all[k];
      const routes = await searchRoutesInWindow({
        from: names[s.st], to: names[all[toK].st], fromSec: s.dep - 60, untilArrSec: all[toK].arr + HOUR, serviceDayStartMs: day, withDelays: true,
        options: { ...DEFAULT_ROUTE_OPTIONS, realtime: true, allowPaid: true },
      });
      const leg = routes.flatMap((r) => r.legs).find((l) => l.trainNo === t[0] && l.from === names[s.st]);
      if (!leg) continue; // ほかの列車のほうが早い区間
      checked++;
      expect(leg.delayMin, `${t[0]} 乗る駅`).toBe(d![k]);
      expect(leg.depSec - leg.schedDepSec).toBe(d![k] * 60);
      for (const stop of leg.stops) {
        const j = all.findIndex((x, i) => i > k && names[x.st] === stop.name);
        expect(stop.arrSec - stop.schedArrSec, `${t[0]} ${stop.name}`).toBe((d![j] ?? 0) * 60);
        expect(rearrangedArrivalDelay('TK', t[0], day, stop.name, t[4])).toBe(d![j] ?? 0);
      }
      if (checked >= 3) break;
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('(c) 重ねるものが無いときは、いままでどおり', () => {
  it('トグルが切・用意ができていない・結果が null のときは、乱数の遅れのまま', async () => {
    const t = line.trains.find((x) => autoOf(x, day) > 0)!;
    const s0 = stopsOf(t)[0];
    const dir = (dirIdxOf(t) + 1) as 1 | 2;
    const snapshot = async () => ({
      board: JSON.stringify(await boardAt(s0.st, dir, day + (s0.dep - 120) * 1000)),
      live: JSON.stringify(computeLiveTrains(line, 'takamiya', dir, day + (s0.dep + 60) * 1000)),
      search: resolveTrainDelay('TK', t[0], day, dirIdxOf(t), names[s0.st], t[4]),
    });
    noteRearrangeFlag(null);
    setAutoProvider(null);
    const plain = await snapshot();
    expect(plain.search.delayMinutes).toBe(autoOf(t, day));
    for (const [label, flag, provider] of [
      ['トグルが切', false, rearrangeProvider],
      ['用意ができていない', true, { prepare: async () => undefined, applied: () => undefined }],
      ['整理の結果が null', true, { prepare: async () => undefined, applied: () => null }],
    ] as const) {
      noteRearrangeFlag(flag);
      setAutoProvider(provider);
      expect(await snapshot(), label).toEqual(plain);
      expect(rearrangedArrivalDelay('TK', t[0], day, names[s0.st], t[4]), label).toBeUndefined();
    }
  });
});

describe('ダイヤの日(0時〜4時)', () => {
  it('0時台の列車位置は、前の日のダイヤの分の整理を重ねる', () => {
    const asked: number[] = [];
    setAutoProvider({ prepare: async () => undefined, applied: (d) => (asked.push(d), null) });
    computeLiveTrains(line, 'takamiya', 1, day + 24 * HOUR * 1000 + 30 * 60 * 1000); // 翌日の0:30
    expect(asked).toContain(day);
  });
});

describe('管理者の運行乱れがあるあいだは、端末では計算しない(保存した結果を重ねる)', () => {
  const dis = (over: Partial<LineDisruption> = {}): LineDisruption => ({
    lineId: 'takamiya', lineName: '高宮線', code: 'TK', statusType: 'delay', targetDirection: 'both', maxDelayMinutes: 15, durationUntil: '', section: '全線',
    reason: '', customMessage: '', useCustomMessage: false, linkToSystem: true, updatedAt: '08:00', ...over,
  });
  const SAVED: CompactResult = { v: 1, cancelled: [], trains: [], pass: [], hold: [] };

  it('遅延があるときは、計算が走らない。保存した結果があれば false で重ね、無ければ、いままでの表示', () => {
    disruptionManager.setLineDisruption(dis());
    const other = day + 30 * 24 * HOUR * 1000; // まだ計算していない日でも、走らない
    const n = rearrangeStats.count;
    vi.setSystemTime(day + 8 * HOUR * 1000);
    expect(appliedFor(day)).toBeNull();
    expect(appliedFor(other)).toBeNull();
    expect(rearrangeView('TK', line.master, line.trains, day)).toBeNull();
    setSavedRearrange(SAVED);
    expect(appliedFor(day)).toEqual({ result: SAVED, includesAutoDelay: false });
    expect(rearrangeStats.count).toBe(n);
  });
  it('運転見合わせ・一部運休でも、同じ(保存した結果)', () => {
    for (const statusType of ['suspended', 'partially_suspended'] as const) {
      disruptionManager.setLineDisruption(dis({ statusType }));
      setSavedRearrange(SAVED);
      expect(appliedFor(day)).toEqual({ result: SAVED, includesAutoDelay: false });
    }
  });
  it('乱れが出た・解除された・自動で期限が切れたとき、すぐ切り替わる', () => {
    const before = appliedFor(day)!;
    expect(before.includesAutoDelay).toBe(true);
    disruptionManager.setLineDisruption(dis()); // 出た
    setSavedRearrange(SAVED); // 解除の直後は、前の保存した結果が、まだ手元に残っていることがある
    expect(appliedFor(day)!.includesAutoDelay).toBe(false);
    disruptionManager.clearLineDisruption('takamiya'); // 解除
    expect(appliedFor(day)).toBe(before); // 計算し直さず、すぐ乱数の整理に戻る

    disruptionManager.setLineDisruption(dis({ expiresAtTimestamp: Date.now() + 60_000 }));
    expect(appliedFor(day)!.includesAutoDelay).toBe(false);
    vi.setSystemTime(Date.now() + 61_000); // 自動で期限が切れた
    expect(appliedFor(day)).toBe(before);
    vi.setSystemTime(day + 8 * HOUR * 1000);
  });
  it('システムに連動しない掲示・ほかの路線の乱れは、端末の計算のまま', () => {
    disruptionManager.setLineDisruption(dis({ linkToSystem: false }));
    expect(appliedFor(day)!.includesAutoDelay).toBe(true);
    disruptionManager.clearLineDisruption('takamiya');
    disruptionManager.setLineDisruption(dis({ lineId: 'kanzaki', code: 'Y', lineName: '神埼線' }));
    expect(appliedFor(day)!.includesAutoDelay).toBe(true);
  });
});
