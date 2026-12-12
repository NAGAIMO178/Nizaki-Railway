// 予約の選択欄(OrderPicker): 2件のときだけ出る。「列車名 発車時刻」のチップだけで、選んでいるほうが分かる
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ActiveOrder } from '../src/types';
import { OrderPicker } from '../src/components/OrderPicker';

const order = (orderId: string, trainName: string, departureTime: string): ActiveOrder => ({
  orderId, trainName, carNo: 2, seatNo: '2B', seatType: 'reserved', boardingStation: '東京駅', destinationStation: '日立駅',
  departureTime, arrivalTime: '23:55', reservedDate: '2026-12-12', items: [], totalPrice: 2000, status: 'confirmed',
  estimatedDeliveryTime: '', deliveryStation: '東京駅',
});
const A = order('EQ-A', '特急めぐり 9号', '23:10');
const B = order('EQ-B', '特急あやみ 101号', '23:30');
const html = (orders: ActiveOrder[], selectedId?: string) => renderToStaticMarkup(React.createElement(OrderPicker, { orders, selectedId, onSelect: () => undefined }));

describe('OrderPicker', () => {
  it('予約が0件・1件のときは、何も出さない', () => {
    expect(html([])).toBe('');
    expect(html([A], 'EQ-A')).toBe('');
  });
  it('2件のときは、列車名と発車時刻のチップが2つ。ほかの文字は無い', () => {
    const h = html([A, B], 'EQ-A');
    expect(h.match(/<button/g)).toHaveLength(2);
    expect(h.replace(/<[^>]+>/g, '|').split('|').filter(Boolean)).toEqual(['特急めぐり 9号', '23:10', '特急あやみ 101号', '23:30']);
  });
  it('選んでいるチップだけ、押された状態(aria-pressed)と濃い色。選んでいない指定のときは、先頭を選んでいる', () => {
    const h = html([A, B], 'EQ-B');
    const buttons = h.split('<button').slice(1);
    expect(buttons[0]).toContain('aria-pressed="false"');
    expect(buttons[1]).toContain('aria-pressed="true"');
    expect(buttons[1]).toContain('bg-[#5B21B6]');
    expect(buttons[0]).not.toContain('bg-[#5B21B6]');
    expect(html([A, B], undefined).split('<button')[1]).toContain('aria-pressed="true"');
  });
});
