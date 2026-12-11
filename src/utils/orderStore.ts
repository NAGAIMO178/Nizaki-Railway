// 端末にある予約(複数件)の、並べ方と保存。予約はアカウントごとに、この端末へ配列で保存する。
//  - 新しいキー  ${prefix}_orders(配列)
//  - 古いキー    ${prefix}_active_order(1件)と、全アカウント共通の kanzaki_active_order(1件)。読めるだけ。新しいキーに書けたあとで消す
//    (古いキーへ配列は入れない: 古い版が、配列を壊れた1件として出してしまうため)
import type { ActiveOrder } from '../types';
import { pointStoragePrefix } from './cloudAccount';
import { getLocalDateString, getOrderDepartureTimestamp, isOrderExpired } from './orderExpiry';

export const LEGACY_ORDER_KEY = 'kanzaki_active_order';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const normEmail = (email?: string | null) => (email || '').trim().toLowerCase();

export const ordersStorageKey = (email?: string | null): string | null => {
  const prefix = pointStoragePrefix(email);
  return prefix ? `${prefix}_orders` : null;
};
export const legacyOrderStorageKey = (email?: string | null): string | null => {
  const prefix = pointStoragePrefix(email);
  return prefix ? `${prefix}_active_order` : null;
};

// 出発の早い順(出発の時刻が分からない予約は、あと。同じ時刻は、いまの並びのまま)
export const sortByDeparture = (orders: ActiveOrder[]): ActiveOrder[] =>
  orders
    .map((o, i) => ({ o, i, t: getOrderDepartureTimestamp(o) ?? Infinity }))
    .sort((a, b) => (a.t === b.t ? a.i - b.i : a.t < b.t ? -1 : 1))
    .map((x) => x.o);

// 選んでいる予約。選んだ予約が無ければ、いちばん早く出る予約
export const pickSelectedOrder = (orders: ActiveOrder[], selectedId: string | null): ActiveOrder | null =>
  orders.find((o) => o.orderId === selectedId) ?? orders[0] ?? null;

export interface StoredOrders {
  orders: ActiveOrder[]; // まだ終わっていない予約(出発の早い順)
  expired: ActiveOrder[]; // 到着時刻を過ぎていた予約(履歴に残す分)
}

// そのアカウントの保存済みの予約を読む。到着時刻を過ぎていたものは消して expired で返す。古い形で保存されていたら、新しい形に直す
export const readStoredOrders = (storage: Store, email?: string | null, now: number = Date.now()): StoredOrders => {
  const none: StoredOrders = { orders: [], expired: [] };
  const key = ordersStorageKey(email);
  if (!key) return none;
  try {
    let raw = storage.getItem(key);
    let fromLegacy = false;
    if (raw === null) {
      const legacyKey = legacyOrderStorageKey(email);
      raw = legacyKey ? storage.getItem(legacyKey) : null;
      fromLegacy = raw !== null;
    }
    if (raw === null) {
      // 以前の版は全アカウント共通の1か所に保存していた。最初にログインしたアカウントの予約として引き継ぐ
      const shared = storage.getItem(LEGACY_ORDER_KEY);
      if (shared !== null) {
        storage.removeItem(LEGACY_ORDER_KEY);
        raw = shared;
        fromLegacy = true;
      }
    }
    if (raw === null) return none;
    const parsed: unknown = JSON.parse(raw);
    const list = (Array.isArray(parsed) ? parsed : [parsed]) as (Partial<ActiveOrder> | null)[];
    const seen = new Set<string>();
    const alive: ActiveOrder[] = [];
    const expired: ActiveOrder[] = [];
    for (const item of list) {
      // 開発時の初期モックデータ（EQ-84920）が自動保存されていた場合は破棄する
      if (!item || typeof item !== 'object' || !item.orderId || item.orderId === 'EQ-84920' || seen.has(item.orderId)) continue;
      seen.add(item.orderId);
      // 日付なしの旧データは「今日の予約」とみなす
      const order = { ...item, reservedDate: item.reservedDate || getLocalDateString(), ownerEmail: normEmail(email) } as ActiveOrder;
      (isOrderExpired(order, now) ? expired : alive).push(order);
    }
    const orders = sortByDeparture(alive);
    if (fromLegacy || expired.length > 0 || list.length !== alive.length + expired.length) {
      try {
        writeStoredOrders(storage, email, orders);
      } catch {
        // 書き直せなくても、読めた分は、このまま使う(古いキーは残る)
      }
    }
    return { orders, expired };
  } catch (e) {
    console.warn('Failed to parse saved orders:', e);
    return none;
  }
};

// 保存する。新しいキーに書けたあとで、古いキーを消す。予約が無ければ、どちらも消す
export const writeStoredOrders = (storage: Store, email: string | null | undefined, orders: ActiveOrder[]): void => {
  const key = ordersStorageKey(email);
  if (!key) return;
  const legacyKey = legacyOrderStorageKey(email);
  if (orders.length === 0) {
    storage.removeItem(key);
  } else {
    storage.setItem(key, JSON.stringify(orders));
  }
  if (legacyKey) storage.removeItem(legacyKey);
};
