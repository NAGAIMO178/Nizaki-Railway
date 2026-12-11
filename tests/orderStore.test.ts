// 予約(複数件)の、並べ方と保存・古い形からの移行
import { beforeEach, describe, expect, it } from 'vitest';
import type { ActiveOrder } from '../src/types';
import { LEGACY_ORDER_KEY, legacyOrderStorageKey, ordersStorageKey, pickSelectedOrder, readStoredOrders, sortByDeparture, writeStoredOrders } from '../src/utils/orderStore';

const EMAIL = 'Aya@Example.test';
const NEW_KEY = ordersStorageKey(EMAIL)!;
const OLD_KEY = legacyOrderStorageKey(EMAIL)!;

const order = (orderId: string, dep: string, arr: string, over: Partial<ActiveOrder> = {}): ActiveOrder => ({
  orderId, trainName: '特急めぐり 1号', carNo: 2, seatNo: '2B', boardingStation: '東京', destinationStation: '日立',
  departureTime: dep, arrivalTime: arr, reservedDate: '2026-12-20', items: [], totalPrice: 2000, status: 'confirmed',
  estimatedDeliveryTime: '', deliveryStation: '東京', ...over,
});

// 12/20 の 09:00 より前(ぜんぶ、まだ終わっていない)
const BEFORE = new Date(2026, 11, 20, 8, 0).getTime();
const AFTER_FIRST = new Date(2026, 11, 20, 10, 30).getTime(); // 最初の予約(09:00〜10:00)だけ、終わっている

const memory = () => {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
};

describe('並べ方', () => {
  it('出発の早い順。出発の時刻が分からない予約は、あと。同じ時刻は、いまの並びのまま', () => {
    const a = order('A', '12:00', '13:00');
    const b = order('B', '09:00', '10:00');
    const c = order('C', '09:00', '10:00');
    const none = order('N', '', '');
    expect(sortByDeparture([a, none, b, c]).map((o) => o.orderId)).toEqual(['B', 'C', 'A', 'N']);
    expect(sortByDeparture([a, b]).map((o) => o.orderId)).toEqual(['B', 'A']);
  });
  it('日付が違えば、日付が先', () => {
    const next = order('NEXT', '08:00', '09:00', { reservedDate: '2026-12-21' });
    const today = order('TODAY', '23:00', '23:50');
    expect(sortByDeparture([next, today]).map((o) => o.orderId)).toEqual(['TODAY', 'NEXT']);
  });
  it('選んでいる予約: 選んだ予約があればそれ、無ければ(取り消した・終わった)いちばん早い予約、予約が無ければ null', () => {
    const list = [order('B', '09:00', '10:00'), order('A', '12:00', '13:00')];
    expect(pickSelectedOrder(list, 'A')?.orderId).toBe('A');
    expect(pickSelectedOrder(list, 'ZZZ')?.orderId).toBe('B');
    expect(pickSelectedOrder(list, null)?.orderId).toBe('B');
    expect(pickSelectedOrder([], 'A')).toBeNull();
  });
});

describe('保存と読み出し', () => {
  let store: ReturnType<typeof memory>;
  beforeEach(() => {
    store = memory();
  });

  it('保存したものを、出発の早い順で読める。持ち主のメールは、小文字にそろえる', () => {
    writeStoredOrders(store, EMAIL, [order('A', '12:00', '13:00'), order('B', '09:00', '10:00')]);
    expect(JSON.parse(store.m.get(NEW_KEY)!)).toHaveLength(2);
    const r = readStoredOrders(store, EMAIL, BEFORE);
    expect(r.orders.map((o) => o.orderId)).toEqual(['B', 'A']);
    expect(r.orders.every((o) => o.ownerEmail === 'aya@example.test')).toBe(true);
    expect(r.expired).toEqual([]);
  });

  it('予約が1件も無いとき: 新しいキーも古いキーも消す。メールが無ければ、何もしない', () => {
    store.m.set(NEW_KEY, '[]');
    store.m.set(OLD_KEY, '{"orderId":"X"}');
    writeStoredOrders(store, EMAIL, []);
    expect(store.m.size).toBe(0);
    expect(() => writeStoredOrders(store, null, [order('A', '09:00', '10:00')])).not.toThrow();
    expect(store.m.size).toBe(0);
    expect(readStoredOrders(store, null, BEFORE)).toEqual({ orders: [], expired: [] });
  });

  it('終わった予約は、読むときに外して expired で返し、保存も直す', () => {
    writeStoredOrders(store, EMAIL, [order('A', '09:00', '10:00'), order('B', '12:00', '13:00')]);
    const r = readStoredOrders(store, EMAIL, AFTER_FIRST);
    expect(r.orders.map((o) => o.orderId)).toEqual(['B']);
    expect(r.expired.map((o) => o.orderId)).toEqual(['A']);
    expect(JSON.parse(store.m.get(NEW_KEY)!).map((o: ActiveOrder) => o.orderId)).toEqual(['B']);
  });

  it('全部終わっていたら、キーごと消える', () => {
    writeStoredOrders(store, EMAIL, [order('A', '09:00', '10:00')]);
    const r = readStoredOrders(store, EMAIL, new Date(2026, 11, 21).getTime());
    expect(r.orders).toEqual([]);
    expect(r.expired).toHaveLength(1);
    expect(store.m.has(NEW_KEY)).toBe(false);
  });

  it('同じ予約番号は、1件にまとめる。モックの予約(EQ-84920)と、壊れた要素は、捨てる', () => {
    store.m.set(NEW_KEY, JSON.stringify([order('A', '09:00', '10:00'), order('A', '09:00', '10:00'), order('EQ-84920', '09:00', '10:00'), null, 5, { trainName: '番号なし' }]));
    const r = readStoredOrders(store, EMAIL, BEFORE);
    expect(r.orders.map((o) => o.orderId)).toEqual(['A']);
    expect(JSON.parse(store.m.get(NEW_KEY)!)).toHaveLength(1);
  });

  it('日付の無い古いデータは、今日の予約とみなす', () => {
    const o = order('A', '09:00', '10:00');
    delete (o as Partial<ActiveOrder>).reservedDate;
    store.m.set(NEW_KEY, JSON.stringify([o]));
    expect(readStoredOrders(store, EMAIL, new Date().setHours(0, 1, 0, 0)).orders[0].reservedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('読めない(壊れた)保存は、何も消さずに、予約なしとして扱う', () => {
    store.m.set(NEW_KEY, '{こわれた');
    expect(readStoredOrders(store, EMAIL, BEFORE)).toEqual({ orders: [], expired: [] });
    expect(store.m.get(NEW_KEY)).toBe('{こわれた');
  });
});

describe('古い形(1件)からの移行', () => {
  let store: ReturnType<typeof memory>;
  beforeEach(() => {
    store = memory();
  });

  it('アカウントごとの古いキー(1件)を、1件の配列として読み、新しいキーに書いて、古いキーを消す', () => {
    store.m.set(OLD_KEY, JSON.stringify(order('A', '09:00', '10:00')));
    const r = readStoredOrders(store, EMAIL, BEFORE);
    expect(r.orders.map((o) => o.orderId)).toEqual(['A']);
    expect(JSON.parse(store.m.get(NEW_KEY)!).map((o: ActiveOrder) => o.orderId)).toEqual(['A']);
    expect(store.m.has(OLD_KEY)).toBe(false);
  });

  it('新しいキーがあれば、新しいキーを先に読む(古いキーは、使わない)', () => {
    store.m.set(NEW_KEY, JSON.stringify([order('NEW', '09:00', '10:00')]));
    store.m.set(OLD_KEY, JSON.stringify(order('OLD', '09:00', '10:00')));
    expect(readStoredOrders(store, EMAIL, BEFORE).orders.map((o) => o.orderId)).toEqual(['NEW']);
  });

  it('全アカウント共通のいちばん古いキーも、最初に読んだアカウントが引き継ぐ(読んだら消える)', () => {
    store.m.set(LEGACY_ORDER_KEY, JSON.stringify(order('SHARED', '09:00', '10:00')));
    expect(readStoredOrders(store, EMAIL, BEFORE).orders.map((o) => o.orderId)).toEqual(['SHARED']);
    expect(store.m.has(LEGACY_ORDER_KEY)).toBe(false);
    expect(store.m.has(NEW_KEY)).toBe(true);
    expect(readStoredOrders(store, 'other@example.test', BEFORE).orders).toEqual([]);
  });

  it('終わっていた古い形の予約は、expired で返し、古いキーも消える', () => {
    store.m.set(OLD_KEY, JSON.stringify(order('A', '09:00', '10:00')));
    const r = readStoredOrders(store, EMAIL, new Date(2026, 11, 21).getTime());
    expect(r.orders).toEqual([]);
    expect(r.expired.map((o) => o.orderId)).toEqual(['A']);
    expect(store.m.size).toBe(0);
  });

  it('新しいキーに書けなかったときは、古いキーを残す(予約を失わない)', () => {
    store.m.set(OLD_KEY, JSON.stringify(order('A', '09:00', '10:00')));
    const failing = { ...store, setItem: () => { throw new Error('quota'); } };
    const r = readStoredOrders(failing, EMAIL, BEFORE);
    expect(r.orders.map((o) => o.orderId)).toEqual(['A']);
    expect(store.m.has(OLD_KEY)).toBe(true);
  });

  it('古いキーに、配列は書かない(古い版が壊れた予約として出さないように)', () => {
    writeStoredOrders(store, EMAIL, [order('A', '09:00', '10:00'), order('B', '12:00', '13:00')]);
    expect(store.m.has(OLD_KEY)).toBe(false);
  });
});
