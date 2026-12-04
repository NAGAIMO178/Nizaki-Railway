// 利用履歴(マイページの「アカウント利用履歴」・N-POINT の「直近のポイント獲得履歴」)は、最初は新しい順に5件。6件目からは畳む。
// このテストの環境には DOM が無いので、開閉の中身は foldList とボタンで、画面は最初の表示を描いて確かめる(押したときの動きは、画面で確かめる)
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/utils/accountApi', () => ({ callGas: vi.fn(async () => ({ status: 'success' })) }));

import { FOLD_LIMIT, FoldButton, foldList } from '../src/components/FoldButton';
import { MyPageModal } from '../src/components/MyPageModal';
import { NPointModal } from '../src/components/NPointModal';
import { UPCOMING_AT, sortNewestFirst } from '../src/utils/activityOrder';

const read = (f: string) => fs.readFileSync(path.resolve(__dirname, '..', 'src/components', f), 'utf-8');
const user = { memberId: 'M0000123', name: 'テスト', email: 'test@example.invalid', rank: 'レギュラー', joinDate: '2026-10-03' };
// n件の履歴(番号が大きいほど新しい。並びは新しい順で渡る)
const points = (n: number) =>
  Array.from({ length: n }, (_, i) => n - i).map((no) => ({ id: `pt_${no}`, title: `記録${String(no).padStart(2, '0')}`, date: `2026/11/${String(no).padStart(2, '0')} 09:00:00`, points: 10, type: 'reservation' as const }));

const myPage = (props: Record<string, unknown>) =>
  renderToStaticMarkup(
    React.createElement(MyPageModal as never, {
      isOpen: true, onClose: () => undefined, currentUser: user, balance: 0, pointHistory: [], activeOrder: null, orderHistory: [],
      onLogout: () => undefined, onOpenNPointModal: () => undefined, onOpenQRCodeModal: () => undefined, ...props,
    })
  );
const nPoint = (pointHistory: unknown[]) => renderToStaticMarkup(React.createElement(NPointModal as never, { isOpen: true, onClose: () => undefined, balance: 0, currentUser: user, pointHistory }));
const shownTitles = (html: string) => [...new Set(html.match(/記録\d\d/g) ?? [])];

describe('畳み方(foldList)と、ボタン', () => {
  const items = (n: number) => Array.from({ length: n }, (_, i) => i);
  it('5件ちょうどまでは、そのまま(ボタンを出さない)', () => {
    for (const n of [0, 1, 4, 5]) expect(foldList(items(n), false)).toEqual({ shown: items(n), rest: 0, foldable: false });
    expect(FOLD_LIMIT).toBe(5);
  });
  it('6件: 最初は5件。開くと全部。残りは1件', () => {
    expect(foldList(items(6), false)).toEqual({ shown: items(5), rest: 1, foldable: true });
    expect(foldList(items(6), true)).toEqual({ shown: items(6), rest: 1, foldable: true });
    expect(foldList(items(30), false).rest).toBe(25);
  });
  it('ボタンの文: 畳んでいるときは「もっと見る(残り○件)」、開いたら「閉じる」', () => {
    const closed = renderToStaticMarkup(React.createElement(FoldButton, { open: false, rest: 7, onToggle: () => undefined }));
    const opened = renderToStaticMarkup(React.createElement(FoldButton, { open: true, rest: 7, onToggle: () => undefined }));
    expect(closed).toContain('>もっと見る(残り7件)</button>');
    expect(closed).toContain('aria-expanded="false"');
    expect(opened).toContain('>閉じる</button>');
    expect(opened).toContain('aria-expanded="true"');
  });
});

describe('N-POINT の「直近のポイント獲得履歴」', () => {
  it('5件以下は、全部出て、ボタンは無い', () => {
    const html = nPoint(points(5));
    expect(shownTitles(html)).toHaveLength(5);
    expect(html).not.toContain('もっと見る');
  });
  it('6件: 新しい順に5件と、「もっと見る(残り1件)」。見出しの件数は、全件数', () => {
    const html = nPoint(points(6));
    expect(shownTitles(html)).toEqual(['記録06', '記録05', '記録04', '記録03', '記録02']);
    expect(html).toContain('もっと見る(残り1件)');
    expect(html).toContain('6件');
  });
});

describe('マイページの「アカウント利用履歴」', () => {
  it('5件ちょうどは、ボタン無し。6件は、新しい順に5件と「もっと見る(残り1件)」', () => {
    const five = myPage({ pointHistory: points(5) });
    expect(shownTitles(five)).toHaveLength(5);
    expect(five).not.toContain('もっと見る');
    const six = myPage({ pointHistory: points(6) });
    expect(shownTitles(six)).toEqual(['記録06', '記録05', '記録04', '記録03', '記録02']);
    expect(six).toContain('もっと見る(残り1件)');
  });
  it('これから乗る予約は、いちばん上で、5件に数える', () => {
    const activeOrder = {
      orderId: 'R1', trainName: '特急これから 1号', carNo: 3, seatNo: '4B', boardingStation: '東京', destinationStation: '大宮', departureTime: '10:00', arrivalTime: '11:00',
      reservedDate: '2026-12-31', items: [], totalPrice: 1000, status: 'confirmed', estimatedDeliveryTime: '', deliveryStation: '',
    };
    const html = myPage({ pointHistory: points(6), activeOrder });
    expect(shownTitles(html)).toEqual(['記録06', '記録05', '記録04', '記録03']);
    expect(html.indexOf('特急これから 1号 3号車')).toBeGreaterThan(-1);
    expect(html).toContain('もっと見る(残り2件)');
    expect(sortNewestFirst([{ at: 1 }, { at: UPCOMING_AT }])[0].at).toBe(UPCOMING_AT);
  });
  it('分類を切り替えたら、畳んだ状態に戻す。画面を閉じたら、畳んだ状態に戻す', () => {
    const s = read('MyPageModal.tsx');
    expect(s).toMatch(/setActiveHistoryTab\(t\.key as any\);\s*setHistoryOpen\(false\);/);
    expect(s).toMatch(/if \(!isOpen\) setHistoryOpen\(false\);/);
    expect(s).toContain('foldList(filteredActivities, historyOpen)'); // 分類で絞ったあとの5件
    expect(read('NPointModal.tsx')).toMatch(/if \(!isOpen\) setHistoryOpen\(false\);/);
  });
});
