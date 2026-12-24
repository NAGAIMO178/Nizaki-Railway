import { describe, expect, it } from 'vitest';
import { RANKS, rankFor } from '../src/utils/mileage';

describe('マイレージのランク', () => {
  it('5段階。距離と還元率', () => {
    expect(RANKS.map((r) => `${r.name} ${r.km} ${r.percent}`)).toEqual([
      'レギュラー 0 3', 'シルバー 300 4', 'ゴールド 800 5', 'プラチナ 2000 6', 'ダイヤモンド 5000 7',
    ]);
  });

  it('0kmは、レギュラー。次のシルバーまで300km', () => {
    const r = rankFor(0);
    expect(r.rank).toBe('レギュラー');
    expect(r.nextRank).toBe('シルバー');
    expect(r.kmToNext).toBe(300);
    expect(r.progress).toBe(0);
  });

  it('境目: ちょうどの距離で、上のランク', () => {
    const at = (km: number) => rankFor(km).rank;
    expect([at(299.9), at(300)]).toEqual(['レギュラー', 'シルバー']);
    expect([at(799.9), at(800)]).toEqual(['シルバー', 'ゴールド']);
    expect([at(1999.9), at(2000)]).toEqual(['ゴールド', 'プラチナ']);
    expect([at(4999.9), at(5000)]).toEqual(['プラチナ', 'ダイヤモンド']);
  });

  it('進み具合は、0〜1。いちばん上は、次のランクなし・1', () => {
    expect(rankFor(150).progress).toBeCloseTo(0.5);
    const top = rankFor(6000);
    expect(top.rank).toBe('ダイヤモンド');
    expect(top.nextRank).toBeNull();
    expect(top.kmToNext).toBe(0);
    expect(top.progress).toBe(1);
  });
});
