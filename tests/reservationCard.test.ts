// 予約カードと注文の確認の表示(番線・乗車時間・あと○分・もう1件・N-POINTの行・もらえるポイント)
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/utils/accountApi', () => ({ callGas: vi.fn(async () => ({ status: 'success' })) }));

import { EDeliveryModal } from '../src/components/EDeliveryModal';
import { ReservationTab } from '../src/components/ReservationTab';
import { MOCK_EQUIP_ITEMS } from '../src/data/mockData';
import { rideMinutes, untilDeparture } from '../src/utils/reservationCard';
import type { ActiveOrder } from '../src/types';

const item = MOCK_EQUIP_ITEMS[0];
const order: ActiveOrder = {
  orderId: 'EQ-TESTCARD0001',
  trainName: '特急めぐり 39号',
  carNo: 1,
  seatNo: '3A',
  seatType: 'megu',
  boardingStation: '東京駅',
  destinationStation: '日立駅',
  departureTime: '14:35',
  arrivalTime: '15:50',
  reservedDate: '2026-12-19',
  items: [],
  totalPrice: 4030,
  status: 'confirmed',
  estimatedDeliveryTime: '東京駅発車後 5分頃',
  deliveryStation: '東京駅',
};
const at = (h: number, m: number) => new Date(2026, 11, 19, h, m).getTime();

describe('乗車時間と、あと○分', () => {
  it('乗車時間(日をまたぐ列車も)', () => {
    expect(rideMinutes('14:35', '15:50')).toBe(75);
    expect(rideMinutes('23:50', '00:20')).toBe(30);
    expect(rideMinutes('14:35', undefined)).toBeUndefined();
  });

  it('発車の前だけ。60分以上は時間と分。発車の時刻からは出さない', () => {
    expect(untilDeparture(order, at(14, 9))).toBe('あと26分');
    expect(untilDeparture(order, at(12, 30))).toBe('あと2時間5分');
    expect(untilDeparture(order, at(13, 35))).toBe('あと1時間');
    expect(untilDeparture(order, at(14, 35))).toBeUndefined();
    expect(untilDeparture({ ...order, reservedDate: undefined }, at(14, 0))).toBeUndefined();
  });
});

const card = (extra: Partial<React.ComponentProps<typeof ReservationTab>>, o: ActiveOrder = order) =>
  renderToStaticMarkup(
    React.createElement(ReservationTab, { activeOrder: o, orders: [o], onOpenDeliveryCatalog: () => undefined, onConfirmOrder: () => undefined, onCancelOrder: () => undefined, ...extra }),
  );

describe('予約カード', () => {
  it('時刻・駅・乗車時間・合計を出す', () => {
    const html = card({});
    for (const word of ['14:35', '15:50', '東京', '日立', '75', '1号車', '¥4,030', 'お弁当を注文', 'キャンセル']) expect(html).toContain(word);
  });

  it('「もう1件予約する」は、確認できていない会員にも出す。上限1件のお試し会員には出さない', () => {
    expect(card({ orderLimit: 1, maxOrders: 2 })).toContain('もう1件予約する');
    expect(card({ orderLimit: 1, maxOrders: 1 })).not.toContain('もう1件予約する');
    const two = [order, { ...order, orderId: 'EQ-TESTCARD0002' }];
    expect(card({ orderLimit: 2, maxOrders: 2, orders: two })).not.toContain('もう1件予約する');
  });

  it('めぐシート以外は、弁当のボタンを出さない', () => {
    expect(card({}, { ...order, seatType: 'reserved' })).not.toContain('お弁当を注文');
  });
});

const confirm = (extra: Partial<React.ComponentProps<typeof EDeliveryModal>>) =>
  renderToStaticMarkup(
    React.createElement(EDeliveryModal, {
      isOpen: true,
      onClose: () => undefined,
      equipItems: MOCK_EQUIP_ITEMS,
      onConfirmOrder: () => undefined,
      initialCart: { [item.id]: 1 },
      activeOrder: order,
      isLoggedIn: true,
      ...extra,
    }),
  );
const earned = `+${Math.floor(item.price * 0.03)}pt`;

describe('注文の確認', () => {
  it('お届けの時刻・写真・小計・合計・もらえるポイント', () => {
    const html = confirm({ pointState: 'ok', pointBalance: 3883, awardsPoints: true, onSpendPoints: async () => ({ ok: true, message: '' }) });
    for (const word of ['東京 14:35発車後、5分ごろお届け', '<img', '小計', '合計', 'もらえるポイント', earned, '残高 3,883pt']) expect(html).toContain(word);
  });

  it('N-POINTの行は、残高0・確認中・確認できないときも出す(切り替えられない)', () => {
    for (const [props, word] of [
      [{ pointState: 'ok', pointBalance: 0 }, '残高 0pt'],
      [{ pointState: 'checking' }, '確認中'],
      [{ pointState: 'unverified' }, '確認できません'],
    ] as const) {
      const html = confirm(props);
      expect(html).toContain('N-POINTを使う');
      expect(html).toContain(word);
      expect(html).toMatch(/role="switch"[^>]*disabled/);
    }
    expect(confirm({})).not.toContain('N-POINTを使う'); // クラウドが基準でない人
  });

  it('ポイントが付かないときは「もらえるポイント」を出さない', () => {
    expect(confirm({ pointState: 'unverified', awardsPoints: false })).not.toContain('もらえるポイント');
  });
});
