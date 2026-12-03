import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadAllCrowdTrains } from '../src/utils/crowd';
import { buildData, fixedDia, fromCompact, toCompact, type RearrangeEvent } from '../src/utils/rearrange';
import { buildAutoDelayEvents, rearrangeFor } from '../src/utils/rearrangeAuto';
import type { LineDisruption } from '../src/utils/disruptionManager';
import type { EffectiveDelay } from '../src/utils/rearrangeAdmin';
import { adminDelaySeed, serviceDayStartOf } from '../src/utils/serviceDay';

const read = (f: string) => JSON.parse(readFileSync(`public/data/${f}`, 'utf8'));
const data = buildData(read('dia-2/TK_trains.json'), read('dia-2/master-tk.json').TK, read('dia-2/配線.json')['高宮線']);
const day = new Date(2026, 11, 7).getTime();
const args = { enabled: true, data, serviceDayStartMs: day, disruption: null, saved: null };

describe('混雑データを読み込む前', () => {
  it('整理をしない(いままでどおり)', () => {
    expect(buildAutoDelayEvents(data, day)).toBeNull();
    expect(rearrangeFor(args)).toBeNull();
  });
});

describe('混雑データを読み込んだあと', () => {
  beforeAll(async () => {
    vi.stubGlobal('fetch', async (url: string) => ({ ok: true, status: 200, json: async () => read(`crowd-2/${/train_w[de]\.json/.exec(url)![0]}`) }));
    await loadAllCrowdTrains();
    vi.unstubAllGlobals();
  });
  it('トグルが切なら、何もしない', () => {
    expect(rearrangeFor({ ...args, enabled: false })).toBeNull();
  });
  it('同じ日なら同じ答えで、乱数の遅れが入っている印がつく', () => {
    const a = rearrangeFor(args)!;
    expect(a.includesAutoDelay).toBe(true);
    expect(JSON.stringify(rearrangeFor(args))).toBe(JSON.stringify(a));
  });
  it('乱数で遅れた列車は、始発駅の発車が、その分より早くならない', () => {
    const fx = fromCompact(data, rearrangeFor(args)!.result);
    for (const e of buildAutoDelayEvents(data, day)!) {
      if (e.kind !== 'delay') continue;
      const t = fx.trains.find((x) => x.no === e.train);
      if (t && !t.changedOrigin) expect(t.nodes[0].dep - t.nodes[0].schedDep).toBeGreaterThanOrEqual(e.sec);
    }
  });
  it('運転見合わせのときは、管理者の保存した結果を使う', () => {
    const saved = { v: 1 as const, cancelled: [], trains: [], pass: [], hold: [] };
    const d = { lineId: 'takamiya', linkToSystem: true, statusType: 'suspended' } as unknown as LineDisruption;
    expect(rearrangeFor({ ...args, disruption: d, saved })).toEqual({ result: saved, includesAutoDelay: false });
  });
  it('管理者の遅れと乱数の遅れを、まとめて計算する(同じ列車は管理者を優先し、足さない)', () => {
    const auto = buildAutoDelayEvents(data, day)! as Extract<RearrangeEvent, { kind: 'delay' }>[];
    const both = data.trains.find((t) => t.no === auto[0].train)!; // 乱数でも遅れる列車
    const adminOnly = data.trains.find((t) => !auto.some((e) => e.train === t.no))!; // 管理者の遅れだけの列車
    const seeds = [both, adminOnly].map((t) => adminDelaySeed(serviceDayStartOf(day + 4 * 3600 * 1000), t.no));
    const effective = ((_line: string, seed: string) => ({ isSuspended: false, delayMinutes: seeds.includes(seed) ? 10 : 0 })) as unknown as EffectiveDelay;
    const d = { lineId: 'takamiya', linkToSystem: true, statusType: 'delay', section: '全線', maxDelayMinutes: 10 } as unknown as LineDisruption;

    const got = rearrangeFor({ ...args, disruption: d, effective })!;

    const firstStop = (t: typeof both) => t.nodes.find((n) => n.stop)!.st;
    const expected: RearrangeEvent[] = [
      ...data.trains.filter((t) => t === both || t === adminOnly).map((t) => ({ kind: 'delay' as const, train: t.no, at: firstStop(t), sec: 600 })),
      ...auto.filter((e) => e.train !== both.no),
    ];
    expect(auto.length).toBeGreaterThan(1); // 乱数だけの列車も、まざっている
    expect(got.includesAutoDelay).toBe(true);
    expect(got.result).toEqual(toCompact(data, fixedDia(data, expected)));
    expect(got.result).not.toEqual(rearrangeFor(args)!.result);
  });
});
