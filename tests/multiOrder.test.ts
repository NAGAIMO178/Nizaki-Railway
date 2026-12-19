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
  it('新しい予約の前の確認は、定数(上限)で決まる', () => {
    expect(app).toContain('hasReachedOrderLimit(list.length)');
  });
});

describe('複数件の画面(PR3)', () => {
  const tab = read('src', 'components', 'ReservationTab.tsx');
  const equip = read('src', 'components', 'EquipTab.tsx');
  const qr = read('src', 'components', 'TicketQRModal.tsx');

  it('選択欄は、予約タブ・デリバリー・QR画面の3か所に置く', () => {
    expect(tab).toContain('<OrderPicker orders={orders}');
    expect(equip).toContain('<OrderPicker orders={orders}');
    expect(qr).toContain('<OrderPicker orders={orders}');
    expect(app).toContain('onSelectOrder={setSelectedOrderId}');
  });
  it('「もう1件予約する」は、ログインした会員には2件になるまで出す。申込み画面が開くのは、サーバーが規則を見られるときだけ', () => {
    expect(tab).toContain('const canAddOrder = orders.length > 0 && orders.length < maxOrders;');
    expect(tab).toContain('{canAddOrder && (');
    expect(tab).toContain('<span>もう1件予約する</span>');
    expect(tab).toContain('orders.length < orderLimit ? setAdding(true) : setAddBlocked(true)');
    expect(app).toContain('orderLimit={orderLimitFor(rulesOnServer)}');
    expect(app).toContain('maxOrders={orderLimitFor(isLaunched() && !!sessionToken)}');
  });
  it('確定したら、追加の申込み画面を閉じ、その新しい予約を選んだ状態にする', () => {
    expect(tab).toMatch(/onConfirmOrder\(newOrder\);\s*setAdding\(false\);/);
    expect(app).toContain('setSelectedOrderId(order.orderId);');
  });
  it('同じ日・同じ列車は、ポイントを引く前・サーバーへ送る前に止める(端末の予約も、サーバーの予約も見る)', () => {
    const iLocal = tab.indexOf('hasSameTrainOrder(orders, trainName, reservedDate)');
    expect(iLocal).toBeGreaterThan(0);
    expect(iLocal).toBeLessThan(tab.indexOf('bookingGate.precheck('));
    expect(iLocal).toBeLessThan(tab.indexOf('onSpendPoints(orderId'));
    expect(app).toContain('hasSameTrainOrder(list, candidate.trainName, candidate.reservedDate)');
  });
  it('same_train の断りの窓は、「列車を選びなおす」', () => {
    expect(tab).toContain("refusal.code === 'same_train' ? '列車を選びなおす'");
  });
  it('取消の確認に、どの予約か(列車名・発車時刻)を出す(2件のとき)', () => {
    expect(tab).toContain('{activeOrder.trainName} {activeOrder.departureTime}</p>');
  });
  it('QRの状態(getTicket)は、予約番号ごとに1回。切り替えのたびには取らない。常時の確認は足さない', () => {
    expect(app).toContain('askedTicketRef.current.has(ticketOrderId)');
    expect(app).toContain('askedTicketRef.current.add(ticketOrderId);');
    expect(app.match(/fetchAndCacheTicket\(/g)!.length).toBe(3); // 確定後の先取り・予約の送信後・予約ごとの1回
    expect(app).not.toMatch(/setInterval\([^)]*fetchAndCacheTicket/);
    expect(qr).toContain('onTicketSummary?.(summarizeTicket(r), orderId);');
  });
  it('予約を切り替えても、GAS を呼ぶ関数は、選択の更新(setSelectedOrderId)から呼ばれない', () => {
    expect(app).not.toMatch(/setSelectedOrderId\([^)]*\)[^;]*callGas/);
    expect(app.match(/fetchMyReservations\(/g)).toHaveLength(3);
  });
});
