// 予約の見守り: 知らせた印は、予約番号ごとに残す(古い形も読める)
import { beforeEach, describe, expect, it } from 'vitest';
import { readNotified, writeNotified } from '../src/utils/useReservationWatcher';

const KEY = 'nizaki_reservation_notified';

beforeEach(() => localStorage.clear());

describe('知らせた印', () => {
  it('2件の予約の印を、別々に残す', () => {
    writeNotified('EQ-A', new Set(['remind30']));
    writeNotified('EQ-B', new Set(['delay']));
    expect([...readNotified('EQ-A')]).toEqual(['remind30']);
    expect([...readNotified('EQ-B')]).toEqual(['delay']);
    expect([...readNotified('EQ-C')]).toEqual([]);
  });

  it('古い形({ orderId, keys }: 1件)も読める。次に書くとき、新しい形になり、古い分も残る', () => {
    localStorage.setItem(KEY, JSON.stringify({ orderId: 'EQ-OLD', keys: ['remind30', 'remind10'] }));
    expect([...readNotified('EQ-OLD')]).toEqual(['remind30', 'remind10']);
    expect([...readNotified('EQ-OTHER')]).toEqual([]);
    writeNotified('EQ-NEW', new Set(['delay']));
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ orders: { 'EQ-OLD': ['remind30', 'remind10'], 'EQ-NEW': ['delay'] } });
  });

  it('残すのは新しい10件まで。壊れた保存は、なしとして扱う', () => {
    for (let i = 1; i <= 12; i++) writeNotified(`EQ-${i}`, new Set(['delay']));
    const ids = Object.keys(JSON.parse(localStorage.getItem(KEY)!).orders);
    expect(ids).toHaveLength(10);
    expect(ids[0]).toBe('EQ-3');
    localStorage.setItem(KEY, '{こわれた');
    expect([...readNotified('EQ-12')]).toEqual([]);
  });
});
