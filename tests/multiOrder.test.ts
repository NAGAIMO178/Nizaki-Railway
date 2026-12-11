// 予約を複数件持てる土台(App.tsx): 画面へ渡すのは「選んでいる予約」。サーバーを呼ぶ回数は、増やさない
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (...p: string[]) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf-8');
const app = read('src', 'App.tsx');

describe('App.tsx の予約の持ち方', () => {
  it('予約は配列で持ち、選んでいる予約(出発のいちばん早い予約か、選んだ予約)を、下の画面へ渡す', () => {
    expect(app).toContain('const [orders, setOrders] = useState<ActiveOrder[]>(');
    expect(app).toContain('const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);');
    expect(app).toContain('pickSelectedOrder(orders, selectedOrderId)');
    expect(app).not.toContain('setActiveOrder');
  });
  it('保存は、新しいキー(配列)。読み書きは orderStore を通す', () => {
    expect(app).toContain('readStoredOrders(localStorage');
    expect(app).toContain('writeStoredOrders(localStorage');
    expect(app).not.toContain('_active_order');
  });
  it('デリバリーの追加か新しい予約かは、同じ予約番号があるかで分ける', () => {
    expect(app).toContain('ordersRef.current.some((o) => o.orderId === order.orderId)');
    expect(app).toContain('prevOrders.find((o) => o.orderId === order.orderId)');
  });
  it('取り消すのは、選んでいる1件だけ。取り消した予約番号は、覚えておく', () => {
    expect(app).toContain('const target = activeOrder;');
    expect(app).toContain('cancelledIdsRef.current.add(cancelId);');
    expect(app).toContain('setOrders((prev) => prev.filter((o) => o.orderId !== cancelId));');
  });
  it('終わった予約は、全件を見て、30秒ごとに外す', () => {
    expect(app).toContain('const done = mine.filter((o) => isOrderExpired(o));');
    expect(app).toContain('setInterval(expireIfNeeded, 30000)');
  });
  it('見守りには、全件を渡す。下のタブのバッジは、1件でもあれば出す', () => {
    expect(app).toMatch(/useReservationWatcher\(\{[\s\S]*?\borders,/);
    expect(app).toContain('hasActiveOrder={orders.length > 0}');
  });
  it('サーバーの予約一覧(getMyReservations)を取る場所は、これまでの3か所のまま(定期の確認を足さない)', () => {
    expect(app.match(/fetchMyReservations\(/g)).toHaveLength(3);
    expect(app).not.toMatch(/setInterval\([^)]*fetchMyReservations/);
  });
  it('1人が持てる予約は、いまは1件(新しい予約の前の確認は、定数で決まる)', () => {
    expect(app).toContain('hasReachedOrderLimit(list.length)');
  });
});
