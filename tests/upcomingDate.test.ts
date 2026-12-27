import { describe, it, expect, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { otherDayLabel } from '../src/utils/jstDate';
import { MyPageModal } from '../src/components/MyPageModal';

// 2026-12-28 12:00(日本時間)
const NOW = Date.parse('2026-12-28T12:00:00+09:00');

describe('予約の乗車日が今日でないときの日付', () => {
  it('今日・乗車日が無い・読めないときは null。ほかの日は、月/日', () => {
    expect(otherDayLabel('2026-12-28', NOW)).toBeNull();
    expect(otherDayLabel(undefined, NOW)).toBeNull();
    expect(otherDayLabel('', NOW)).toBeNull();
    expect(otherDayLabel('あした', NOW)).toBeNull();
    expect(otherDayLabel('2027-01-01', NOW)).toBe('1/1');
    expect(otherDayLabel('2026/12/29', NOW)).toBe('12/29');
    expect(otherDayLabel('2027-12-28', NOW)).toBe('12/28'); // 年が違えば、今日ではない
  });

  it('今日かどうかは、日本時間で決める(端末の時区に左右されない)', () => {
    const justAfterMidnight = Date.parse('2026-12-31T15:00:00Z'); // 日本時間の 1/1 0:00
    expect(otherDayLabel('2027-01-01', justAfterMidnight)).toBeNull();
    expect(otherDayLabel('2027-01-01', justAfterMidnight - 1000)).toBe('1/1');
    expect(otherDayLabel('2026-12-31T15:00:00.000Z', NOW)).toBe('1/1');
  });
});

describe('マイページの、これからの予約', () => {
  afterEach(() => vi.useRealTimers());

  const page = (reservedDate: string | undefined) => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const order = {
      orderId: 'EQ-1', trainName: '初日の出号 9号', carNo: 1, seatNo: '2A', seatType: 'reserved', boardingStation: '東京駅', destinationStation: '大洗駅',
      departureTime: '05:12', arrivalTime: '06:12', reservedDate, totalPrice: 3000, status: 'confirmed', estimatedDeliveryTime: '', deliveryStation: '東京駅',
      items: [{ item: { id: 'a', name: 'お茶', price: 200 }, quantity: 1 }],
    };
    return renderToStaticMarkup(
      React.createElement(MyPageModal as never, {
        isOpen: true, onClose: () => undefined, currentUser: { memberId: 'NZ-1', name: 'a', email: 'a@example.com', rank: 'レギュラー', joinDate: '2026-11-01' },
        balance: 0, pointHistory: [], activeOrder: order, orderHistory: [], onLogout: () => undefined, onOpenNPointModal: () => undefined, onOpenQRCodeModal: () => undefined,
      })
    );
  };

  it('先の日の予約は、日付で出す', () => {
    const html = page('2027-01-01');
    expect(html).toContain('1/1 乗車予定');
    expect(html).toContain('1/1 デリバリー予定');
    expect(html).toContain('1/1有効');
    expect(html).not.toContain('本日');
  });

  it.each([['2026-12-28'], [undefined]])('当日と、乗車日の無い古い予約(%s)は、今のまま', (date) => {
    const html = page(date);
    expect(html).toContain('本日乗車予定');
    expect(html).toContain('本日デリバリー予定');
    expect(html).toContain('本日有効');
  });
});
