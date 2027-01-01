// 遅れの知らせは、設定の分数(初期設定は5分)以上の遅れだけ。届かない遅れは、知らせ済みにしない。
// 画面は動かさないので、React の部品は、その場で動く簡単なものに置き換えて、見張りの部品を実際に走らせる。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => [] as { title: string; body: string }[]);
const world = vi.hoisted(() => ({ delay: 0, suspended: false }));

vi.mock('react', () => ({
  useState: <T,>(v: T | (() => T)) => [typeof v === 'function' ? (v as () => T)() : v, () => undefined],
  useRef: <T,>(v: T) => ({ current: v }),
  useCallback: <T,>(f: T) => f,
  useEffect: (f: () => unknown) => void f(),
}));

vi.mock('../src/utils/pushNotification', () => ({
  getNotificationPermissionState: () => 'granted',
  sendLocalPushNotification: async (n: { title: string; body: string }) => void sent.push(n),
}));
vi.mock('../src/utils/notifySettings', () => ({ isPushEnabled: () => true }));
vi.mock('../src/utils/platform', () => ({ departurePlatform: () => undefined, platformLabel: () => '' }));

// 神埼線の下りに、列車が1本だけ走っていることにする(遅れの分数は world で変える)
vi.mock('../src/utils/diaTimetable', () => ({
  getCachedLineData: (code: string) => (code === 'Y' ? {} : undefined),
  loadLineData: async () => ({}),
  computeLiveTrains: (_d: unknown, _l: string, direction: 1 | 2) =>
    direction === 1 ? [{ id: 'T1', trainType: '普通', destination: '神埼', delayMinutes: world.delay }] : [],
  EXPRESS_TYPES: { test: { label: 'テスト特急', typeName: '特急', lineCode: 'Y' } },
  visibleExpressKeys: () => ['test'],
  expressSourceLines: () => ['Y'],
  loadExpressData: async () => ({ trains: [['101', 0, 'd', 0, 0]], master: { dirs: ['d', 'u'] } }),
  findExpressTrips: () => [{ trainName: 'テスト特急1号', code: '101', depSec: 12 * 3600, arrSec: 13 * 3600 }],
  resolveTrainDelay: () => ({ delayMinutes: world.delay, isSuspended: world.suspended }),
}));

import { getDelayNotifyMinutes, parseDelayNotifyMinutes, setDelayNotifyMinutes } from '../src/utils/delayNotifySettings';
import { useDelayWatcher } from '../src/utils/useDelayWatcher';
import { readNotified, useReservationWatcher } from '../src/utils/useReservationWatcher';
import { clearSafeStorageMemory } from '../src/utils/safeStorage';
import type { ActiveOrder } from '../src/types';

const SCAN = 30 * 1000;
const COOLDOWN = 16 * 60 * 1000; // 路線ごとに続けて知らせない時間(15分)を過ぎる

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2027, 0, 15, 10, 0, 0));
  const w = (globalThis as unknown as { window: Record<string, unknown> }).window;
  w.dispatchEvent = () => true;
  w.setTimeout = setTimeout;
  w.clearTimeout = clearTimeout;
  w.setInterval = setInterval;
  w.clearInterval = clearInterval;
  (globalThis as unknown as { CustomEvent: unknown }).CustomEvent = class {
    constructor(public type: string, public init?: unknown) {}
  };
  localStorage.clear();
  clearSafeStorageMemory();
  sent.length = 0;
  world.delay = 0;
  world.suspended = false;
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('何分以上かの設定', () => {
  it('保存が無い・選択肢に無い値は、5分。1・5・10・15分は、そのまま', () => {
    expect(getDelayNotifyMinutes()).toBe(5);
    expect(parseDelayNotifyMinutes(null)).toBe(5);
    expect(parseDelayNotifyMinutes('3')).toBe(5);
    expect(parseDelayNotifyMinutes('こわれた')).toBe(5);
    for (const m of [1, 5, 10, 15] as const) {
      setDelayNotifyMinutes(m);
      expect(getDelayNotifyMinutes()).toBe(m);
    }
  });
});

describe('路線の遅れの見張り', () => {
  const start = async () => {
    useDelayWatcher({ enabled: true, mode: 'all', lines: [] });
    await vi.advanceTimersByTimeAsync(0);
  };

  it('5分未満は知らせず、記録もしない。あとで増えたら知らせる', async () => {
    world.delay = 4;
    await start();
    await vi.advanceTimersByTimeAsync(SCAN);
    expect(sent).toEqual([]);
    expect(localStorage.getItem('nizaki_delay_notified')).toBeNull();

    world.delay = 5;
    await vi.advanceTimersByTimeAsync(SCAN);
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toContain('約 5 分');
  });

  it('選んだ分数に合わせる(見張りを始め直さなくてよい)', async () => {
    setDelayNotifyMinutes(1);
    world.delay = 1;
    await start();
    expect(sent).toHaveLength(1);

    setDelayNotifyMinutes(10);
    world.delay = 9;
    await vi.advanceTimersByTimeAsync(COOLDOWN);
    expect(sent).toHaveLength(1);
    world.delay = 10;
    await vi.advanceTimersByTimeAsync(SCAN);
    expect(sent).toHaveLength(2);
  });
});

describe('ご予約の特急の遅れ', () => {
  const order = {
    orderId: 'EQ-1',
    trainName: 'テスト特急1号',
    boardingStation: '神埼駅',
    destinationStation: '土浦駅',
    reservedDate: '2027-01-15',
    carNo: 1,
    seatNo: '1A',
    items: [],
    status: 'confirmed',
  } as unknown as ActiveOrder;

  const start = async () => {
    useReservationWatcher({ enabled: true, orders: [order], onStatusChange: () => undefined });
    await vi.advanceTimersByTimeAsync(0);
  };
  const delayNotices = () => sent.filter((n) => n.title === '【列車の遅れ】');

  it('5分未満は知らせず、知らせ済みにもしない。あとで増えたら1回だけ知らせる', async () => {
    world.delay = 4;
    await start();
    await vi.advanceTimersByTimeAsync(SCAN);
    expect(delayNotices()).toEqual([]);
    expect(readNotified('EQ-1').has('delay')).toBe(false);

    world.delay = 7;
    await vi.advanceTimersByTimeAsync(SCAN);
    world.delay = 20;
    await vi.advanceTimersByTimeAsync(SCAN);
    expect(delayNotices()).toHaveLength(1);
    expect(delayNotices()[0].body).toContain('約7分');
  });

  it('15分以上にしていれば、14分は知らせない', async () => {
    setDelayNotifyMinutes(15);
    world.delay = 14;
    await start();
    expect(delayNotices()).toEqual([]);
    world.delay = 15;
    await vi.advanceTimersByTimeAsync(SCAN);
    expect(delayNotices()).toHaveLength(1);
  });
});
