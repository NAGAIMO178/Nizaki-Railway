// 元日の臨時特急「初日の出号」(2027年1月1日だけ)。時刻表・料金・受付の期限・日をまたぐ扱いと、サーバー(gas/Code.gs。変えていない)が受けられること。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/utils/accountApi', () => ({ callGas: vi.fn(async () => ({ status: 'success' })) }));

import { HatsuhinodePage } from '../src/components/HatsuhinodePage';
import { ReservationTab } from '../src/components/ReservationTab';
import { EventsTab } from '../src/components/EventsTab';
import { CompletionModal } from '../src/components/CompletionModal';
import { NewYearStampQr } from '../src/components/NewYearStampQr';
import {
  findNewYearTrain,
  isNewYearTrain,
  KM_TO_OARAI,
  NEW_YEAR_BOOKING_CLOSES_MS,
  NEW_YEAR_BOOKING_OPENS_MS,
  NEW_YEAR_DATE,
  NEW_YEAR_EXPRESS_FEE,
  NEW_YEAR_TRAINS,
  newYearAccepting,
  newYearBookingClosed,
  newYearBookingStarted,
  newYearDeparted,
  newYearOpen,
  newYearPrice,
  openStops,
  listStop,
} from '../src/utils/newYearTrain';
import { fetchNewYearSeats, isNewYearSoldOut, NEW_YEAR_CARS } from '../src/utils/newYearSeats';
import { generateOccupiedSeats } from '../src/utils/seatUtils';
import { calculateFare } from '../src/utils/fare';
import { canUseDelivery } from '../src/utils/seatUtils';
import { untilDeparture } from '../src/utils/reservationCard';
import { isOrderExpired } from '../src/utils/orderExpiry';
import { sortByDeparture } from '../src/utils/orderStore';
import { resolveOrder, remindText } from '../src/utils/useReservationWatcher';
import { computeMileage } from '../src/utils/mileage';
import type { ActiveOrder } from '../src/types';

const at = (month: number, day: number, h: number, m: number) => new Date(month === 12 ? 2026 : 2027, month - 1, day, h, m).getTime();
const order: ActiveOrder = {
  orderId: 'EQ-NEWYEAR00001',
  trainName: '臨時特急 初日の出1号',
  carNo: 1,
  seatNo: '3A',
  seatType: 'megu',
  boardingStation: '宇都宮駅',
  destinationStation: '大洗駅',
  departureTime: '03:10',
  arrivalTime: '05:40',
  reservedDate: NEW_YEAR_DATE,
  items: [],
  totalPrice: 5350,
  status: 'confirmed',
  estimatedDeliveryTime: '',
  deliveryStation: '宇都宮駅',
};

describe('時刻と列車名', () => {
  it('5本の出発・到着と、途中の停車駅', () => {
    expect(NEW_YEAR_TRAINS.map((t) => [t.no, t.stops[0].station, t.stops[0].time, t.arrival])).toEqual([
      [1, '宇都宮', '03:10', '05:40'],
      [3, '大宮', '04:23', '05:48'],
      [5, '横浜', '04:36', '05:56'],
      [7, '新宿', '04:59', '06:04'],
      [9, '東京', '05:12', '06:12'],
    ]);
    expect(NEW_YEAR_TRAINS.map((t) => t.stops.slice(1).map((s) => s.station).join('・'))).toEqual([
      '古河・大宮・柏・松戸・土浦',
      '春日部・柏・松戸・土浦',
      '川崎・品川・東京・松戸・土浦',
      '東京・北千住・松戸・土浦',
      '北千住・松戸・土浦',
    ]);
  });
  it('時刻は駅の順に進み、同じ区間(松戸・土浦)は、号の順に7分以上あく', () => {
    for (const t of NEW_YEAR_TRAINS) {
      const times = [...t.stops.map((s) => s.time), t.arrival];
      expect([...times].sort(), t.name).toEqual(times);
    }
    for (const station of ['松戸', '土浦']) {
      const mins = NEW_YEAR_TRAINS.map((t) => t.stops.find((s) => s.station === station)!.time).map((x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3)));
      mins.slice(1).forEach((m, i) => expect(m - mins[i], station).toBeGreaterThanOrEqual(7));
    }
  });
  it('「特急めぐり」で始まらない。めぐシートでも、デリバリーはない', () => {
    for (const t of NEW_YEAR_TRAINS) {
      expect(t.name.startsWith('特急')).toBe(false);
      expect(isNewYearTrain(t.name)).toBe(true);
      expect(canUseDelivery('megu', t.name)).toBe(false);
    }
    expect(canUseDelivery('megu', '特急めぐり 39号')).toBe(true);
  });
});

describe('営業キロと料金', () => {
  const master = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../public/data/dia-2/master-tk.json'), 'utf-8'));
  const km = (line: string, station: string) => (master[line].stations as [string, number][]).find((s) => s[0] === station)![1];
  const matsudo = km('TC', '大洗'); // 松戸から大洗(土浦線)
  const sc = (station: string) => Math.abs(km('SC', station) - km('SC', '松戸'));
  const round = (n: number) => Math.round(n * 10) / 10;

  it('路線データの駅間距離と合う', () => {
    const omiya = sc('大宮') + matsudo;
    const expected: Record<string, number> = {
      松戸: matsudo,
      土浦: km('TC', '大洗') - km('TC', '土浦'),
      柏: sc('柏') + matsudo,
      北千住: sc('北千住') + matsudo,
      東京: sc('東京') + matsudo,
      大宮: omiya,
      春日部: sc('春日部') + matsudo,
      古河: km('TK', '古河') + omiya,
      宇都宮: km('TK', '宇都宮') + omiya,
      横浜: km('NI', '横浜') + sc('東京') + matsudo,
      川崎: km('NI', '川崎') + sc('東京') + matsudo,
      品川: km('NI', '品川') + sc('東京') + matsudo,
      新宿: 108.1 - km('SC', '新宿') + sc('東京') + matsudo, // 埼千環状線の一周は108.1km
    };
    expect(KM_TO_OARAI).toEqual(Object.fromEntries(Object.entries(expected).map(([k, v]) => [k, round(v)])));
    for (const t of NEW_YEAR_TRAINS) for (const s of t.stops) expect(KM_TO_OARAI[s.station], s.station).toBeGreaterThan(0);
  });
  it('運賃は fare.ts、特急料金は普通指定 1,250円・めぐシート 2,050円', () => {
    expect(NEW_YEAR_EXPRESS_FEE).toEqual({ reserved: 1250, megu: 2050 });
    expect(newYearPrice('宇都宮駅', 'megu')).toMatchObject({ fare: calculateFare(254.7), expressFee: 2050, total: 3300 + 2050 });
    expect(newYearPrice('東京', 'reserved')).toMatchObject({ fare: 1980, total: 3230 });
    expect(newYearPrice('土浦', 'reserved')).toMatchObject({ fare: 660, total: 1910 });
  });
});

describe('受付の期限と、日をまたぐ扱い', () => {
  const one = findNewYearTrain('臨時特急 初日の出1号')!;
  const jst = (text: string) => Date.parse(`${text}:00+09:00`);
  it('受付は、日本時間の2026年12月20日10:00から(端末のタイムゾーンに左右されない)', () => {
    expect(NEW_YEAR_BOOKING_OPENS_MS).toBe(Date.UTC(2026, 11, 20, 1, 0));
    expect(newYearBookingStarted(jst('2026-12-20T09:59'))).toBe(false);
    expect(newYearBookingStarted(jst('2026-12-20T10:00') - 1)).toBe(false);
    expect(newYearBookingStarted(jst('2026-12-20T10:00'))).toBe(true);
  });
  it('受付は、日本時間の12月29日23:59まで。12月30日0:00で締め切る', () => {
    expect(NEW_YEAR_BOOKING_CLOSES_MS).toBe(Date.UTC(2026, 11, 29, 15, 0));
    expect(newYearAccepting(jst('2026-12-29T23:59'))).toBe(true);
    expect(newYearAccepting(jst('2026-12-30T00:00') - 1)).toBe(true);
    expect(newYearBookingClosed(jst('2026-12-30T00:00'))).toBe(true);
    expect(newYearAccepting(jst('2026-12-30T00:00'))).toBe(false);
    expect(newYearOpen(jst('2026-12-30T00:00'))).toBe(true); // 締め切りのあとも、入口は元日の発車まで
  });
  it('乗車駅の発車時刻(日本時間)まで。元日の列車が全部出たら、入口を消す', () => {
    expect(openStops(one, jst('2027-01-01T03:09')).length).toBe(6);
    expect(openStops(one, jst('2027-01-01T03:10')).map((s) => s.station)).toEqual(['古河', '大宮', '柏', '松戸', '土浦']);
    expect(newYearDeparted('03:10', jst('2027-01-01T03:10'))).toBe(true);
    expect(newYearOpen(jst('2026-12-19T12:00'))).toBe(true); // 開始前も、入口は出す
    expect(newYearOpen(jst('2027-01-01T05:48'))).toBe(true);
    expect(newYearOpen(jst('2027-01-01T05:49'))).toBe(false);
  });
  it('一覧の行は、選んだ乗る駅の発車時刻を出す。止まらない列車は、いつもの始発駅のまま薄くする', () => {
    const rows = (boarding: string, nowMs = jst('2026-12-21T12:00')) =>
      NEW_YEAR_TRAINS.map((t) => {
        const r = listStop(t, boarding, nowMs);
        return `${t.no}号 ${r.station} ${r.time}${r.offRoute ? ' 薄' : ''}`;
      });
    expect(rows('')).toEqual(['1号 宇都宮 03:10', '3号 大宮 04:23', '5号 横浜 04:36', '7号 新宿 04:59', '9号 東京 05:12']); // 何も選ばない
    expect(rows('松戸')).toEqual(['1号 松戸 04:53', '3号 松戸 05:01', '5号 松戸 05:09', '7号 松戸 05:17', '9号 松戸 05:25']);
    expect(rows('東京')).toEqual(['1号 宇都宮 03:10 薄', '3号 大宮 04:23 薄', '5号 東京 04:57', '7号 東京 05:05', '9号 東京 05:12']);
    // 選んだ駅の発車が済んだ列車は、止まらない列車と同じ扱い(予約に進めない駅を、行に出さない)
    expect(listStop(NEW_YEAR_TRAINS[0], '松戸', jst('2027-01-01T04:53'))).toEqual({ station: '宇都宮', time: '03:10', offRoute: true });
    expect(listStop(NEW_YEAR_TRAINS[0], '松戸', jst('2027-01-01T04:52'))).toEqual({ station: '松戸', time: '04:53', offRoute: false });
    // 大洗の到着時刻は、行に出す値のまま(駅の選択で変わらない)
    expect(NEW_YEAR_TRAINS.map((t) => t.arrival)).toEqual(['05:40', '05:48', '05:56', '06:04', '06:12']);
  });
  it('列車を開き直しても、選んだ乗る駅は、残る(列車ごとに忘れない)', () => {
    const page = fs.readFileSync(path.resolve(__dirname, '../src/components/HatsuhinodePage.tsx'), 'utf-8');
    const select = page.slice(page.indexOf('const selectTrain'), page.indexOf('// 予約の数の上限'));
    expect(select).not.toContain('setBoarding');
    expect(page).toContain('listStop(t, boarding, now)');
  });
  it('「あと○分」は、24時間を切ってから。前の日からまたいで数える', () => {
    expect(untilDeparture(order, at(12, 30, 12, 0))).toBeUndefined();
    expect(untilDeparture(order, at(12, 31, 23, 0))).toBe('あと4時間10分');
    expect(untilDeparture(order, at(1, 1, 2, 44))).toBe('あと26分');
    expect(untilDeparture(order, at(1, 1, 3, 10))).toBeUndefined();
  });
  it('予約は、元日の到着時刻で終わる。今日の予約より後ろに並ぶ', () => {
    expect(isOrderExpired(order, at(12, 31, 23, 59))).toBe(false);
    expect(isOrderExpired(order, at(1, 1, 5, 39))).toBe(false);
    expect(isOrderExpired(order, at(1, 1, 5, 40))).toBe(true);
    const today = { ...order, orderId: 'EQ-TODAY', reservedDate: '2026-12-31', departureTime: '23:00' };
    expect(sortByDeparture([order, today]).map((o) => o.orderId)).toEqual(['EQ-TODAY', order.orderId]);
  });
  it('発車の知らせは、元日の時刻から(ダイヤは読まない・番線はない)', async () => {
    const r = (await resolveOrder(order))!;
    expect(r.dayStartMs + r.depSec * 1000).toBe(at(1, 1, 3, 10));
    expect(r.dayStartMs + r.arrSec * 1000).toBe(at(1, 1, 5, 40));
    expect(r).toMatchObject({ special: true, hasItems: false, boarding: '宇都宮' });
    expect(r.platform).toBeUndefined();
    expect(remindText(r, 30)).toContain('あと30分');
  });
  it('マイレージは、列車の経路の営業キロ', async () => {
    const m = await computeMileage([{ orderId: order.orderId, trainName: order.trainName, boardingStation: '宇都宮駅', destinationStation: '大洗駅', reservedDate: NEW_YEAR_DATE, totalPrice: 5350 } as never]);
    expect(m.totalKm).toBe(254.7);
  });
});

describe('画面', () => {
  const noop = () => undefined;
  it('イベントタブの入口は、渡されたときだけ', () => {
    const html = renderToStaticMarkup(React.createElement(EventsTab, { onOpenNewYear: noop }));
    expect(html).toContain('初日の出号');
    expect(html).toContain('1月1日 大洗行き');
    expect(renderToStaticMarkup(React.createElement(EventsTab, {}))).not.toContain('初日の出号');
  });
  const pageAt = (iso: string) => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse(iso));
    const html = renderToStaticMarkup(
      React.createElement(HatsuhinodePage, { onBack: noop, onFinish: noop, orders: [], orderLimit: 2, maxOrders: 2, isLoggedIn: true, onRequireLogin: noop, onConfirmOrder: noop }),
    );
    vi.useRealTimers();
    for (const t of NEW_YEAR_TRAINS) for (const word of [`${t.no}号`, `${t.stops[0].station} ${t.stops[0].time}`, `大洗 ${t.arrival}`]) expect(html).toContain(word);
    return html;
  };
  it('9:59は、5本の一覧と受付の期間だけ。列車は開けない', () => {
    const html = pageAt('2026-12-20T09:59:00+09:00');
    expect(html).toContain('12/20(日) 10:00〜12/29(火) 受付');
    expect(html.match(/disabled=""/g)).toHaveLength(NEW_YEAR_TRAINS.length);
    expect(html).not.toContain('座席を選んで予約する');
  });
  it('見出しに、行き先と日の出の時刻', () => {
    expect(pageAt('2026-12-20T10:00:00+09:00')).toContain('1月1日 大洗行き・日の出 6:48');
  });
  it('10:00から、列車を開ける', () => {
    const html = pageAt('2026-12-20T10:00:00+09:00');
    expect(html).not.toContain('12/29');
    expect(html).not.toContain('disabled=""');
  });
  it('12/29の23:59は予約できる。12/30の0:00は「受付は終了しました」で、列車は開けない', () => {
    const before = pageAt('2026-12-29T23:59:00+09:00');
    expect(before).not.toContain('受付は終了しました');
    expect(before).not.toContain('disabled=""');
    const after = pageAt('2026-12-30T00:00:00+09:00');
    expect(after).toContain('受付は終了しました');
    expect(after).not.toContain('12/20');
    expect(after.match(/disabled=""/g)).toHaveLength(NEW_YEAR_TRAINS.length);
  });
  it('座席の確定の直前にも、受付の時間内かを確かめる', () => {
    const page = fs.readFileSync(path.resolve(__dirname, '../src/components/HatsuhinodePage.tsx'), 'utf-8');
    const confirm = page.slice(page.indexOf('const confirmSeat'), page.indexOf('const orderId = newOrderId()'));
    expect(confirm).toContain('!newYearAccepting(Date.now())');
    expect(confirm).toContain('newYearDeparted(stop.time, Date.now())');
  });
  it('予約カードは「1月1日」を出し、弁当のボタンは出さない', () => {
    const html = renderToStaticMarkup(
      React.createElement(ReservationTab, { activeOrder: order, orders: [order], onOpenDeliveryCatalog: noop, onConfirmOrder: noop, onCancelOrder: noop }),
    );
    for (const word of ['臨時特急 初日の出1号', '1月1日', '03:10', '05:40', '宇都宮', '大洗', '150']) expect(html).toContain(word);
    expect(html).not.toContain('お弁当を注文');
    expect(html).not.toContain('番線');
    expect(html).toContain('記念スタンプ(LINE)'); // 記念スタンプのQRを開き直すボタン
    expect(html).not.toContain('newyear-stamp-qr.png'); // 押すまでは、出さない
  });
  it('記念スタンプのボタンは、ほかの列車の予約と、予約が無いとき(取消後)には出さない', () => {
    const other = { ...order, trainName: '特急めぐり 1号', reservedDate: '2026-12-25' };
    for (const o of [other, null]) {
      const html = renderToStaticMarkup(
        React.createElement(ReservationTab, { activeOrder: o, orders: o ? [o] : [], onOpenDeliveryCatalog: noop, onConfirmOrder: noop, onCancelOrder: noop }),
      );
      expect(html).not.toContain('記念スタンプ');
    }
  });
  const stampOn = (userAgent: string, maxTouchPoints: number, coarse: boolean, node: React.ReactElement = React.createElement(NewYearStampQr)) => {
    vi.stubGlobal('navigator', { userAgent, maxTouchPoints });
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)' ? coarse : q === '(pointer: fine)' ? !coarse : false }));
    try {
      return renderToStaticMarkup(node);
    } finally {
      vi.unstubAllGlobals();
    }
  };
  const texts = (html: string) => html.replace(/<[^>]+>/g, '|').split('|').filter(Boolean);
  const useNote = '特典の画面の「使用済みにする」は、押して大丈夫です。';
  const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130 Safari/537.36';
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15';

  it('記念スタンプは、PCではQRと読み取り方。完了画面の明細の下に入る', () => {
    for (const [ua, touch] of [[windows, 0], [windows, 10], [mac, 0]] as const) { // 10 は、タッチもできるノートPC
      const html = stampOn(ua, touch, false);
      expect(texts(html)).toEqual(['記念スタンプ(LINE)', 'パソコンで表示して、スマホのカメラで読み取るのがおすすめです。', useNote]);
      expect(html).toContain('newyear-stamp-qr.png');
      expect(html).not.toContain('<a ');
    }
    const png = fs.readFileSync(path.resolve(__dirname, '..', 'public', 'newyear-stamp-qr.png'));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([800, 800]); // 下の帯を切り落とした正方形
    const done = stampOn(
      windows, 0, false,
      React.createElement(CompletionModal, { title: '予約しました', orderId: 'EQ-1', rows: [{ label: '座席', value: '2号車 1A' }], buttonLabel: '予約内容を確認する', onClose: noop, children: React.createElement(NewYearStampQr) }),
    );
    expect(done.indexOf('<img')).toBeGreaterThan(done.indexOf('2号車 1A'));
    expect(done.indexOf('<img')).toBeLessThan(done.indexOf('予約内容を確認する'));
  });
  it('記念スタンプは、スマホ・タブレットではカードを開くボタン。QRは出さない', () => {
    for (const html of [
      stampOn('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148', 5, true),
      stampOn('Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile Safari/537.36', 5, true),
      stampOn(mac, 5, true), // iPad
    ]) {
      expect(texts(html)).toEqual(['記念スタンプ(LINE)', 'LINEで受け取る', useNote]);
      expect(html).toContain('<a href="https://u.lin.ee/624yltE" target="_blank" rel="noopener noreferrer"');
      expect(html).not.toContain('<img');
    }
  });
});

// サーバー(gas/Code.gs)は変えていない。いまのままで、元日の予約を受けられることを確かめる
describe('サーバー(GAS)は、先の日付の予約を、そのまま受ける', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Gas = Record<string, any>;
  const source = fs.readFileSync(path.resolve(__dirname, '..', 'gas', 'Code.gs'), 'utf-8');
  let gas: Gas;
  let grid: unknown[][];
  let nowMs = 0;
  let replies: string[] = [];
  const setNow = (iso: string) => void (nowMs = Date.parse(iso));

  beforeEach(() => {
    setNow('2026-12-26T12:00:00+09:00');
    replies = [];
    const ctx: Gas = {
      Logger: { log: () => undefined },
      console: { log: () => undefined, error: () => undefined },
      LockService: { getScriptLock: () => ({ waitLock: () => undefined, releaseLock: () => undefined }) },
      Utilities: {
        formatDate: (d: Date, _tz: string, pattern: string) => {
          const iso = new Date(d.getTime() + 9 * 3600 * 1000).toISOString();
          return pattern === 'yyyy-MM-dd' ? iso.slice(0, 10) : `${iso.slice(0, 10).replace(/-/g, '/')} ${iso.slice(11, 19)}`;
        },
        getUuid: () => 'uuid',
      },
      ContentService: {},
      PropertiesService: { getScriptProperties: () => ({ getProperty: () => '' }) },
      Date: class extends Date {
        constructor(...a: unknown[]) {
          if (a.length === 0) super(nowMs);
          else super(...(a as [number]));
        }
        static now() {
          return nowMs;
        }
      },
    };
    vm.createContext(ctx);
    vm.runInContext(source, ctx);
    gas = ctx;
    grid = [[...(vm.runInContext('RESERVATION_HEADERS', ctx) as string[])]];
    const sheet = {
      getDataRange: () => ({ getValues: () => grid.map((r) => [...r]) }),
      appendRow: (r: unknown[]) => void grid.push([...r]),
      getLastRow: () => grid.length,
      getLastColumn: () => grid[0].length,
      getRange: (row: number, c: number, nr = 1, nc = 1) => ({
        getValues: () => [Array.from({ length: nc }, (_, i) => grid[row - 1][c - 1 + i])],
        setValue: (v: unknown) => void (grid[row - 1][c - 1] = v),
        setValues: (vs: unknown[][]) => vs.forEach((r, i) => r.forEach((v, j) => void (grid[row - 1 + i][c - 1 + j] = v))),
        setNumberFormat: () => undefined,
      }),
    };
    gas.verifySessionToken = (t: string) => (t === 'tA' ? 'M1' : t === 'tB' ? 'M2' : null);
    gas.authMember = (t: string) => ({ memberId: gas.verifySessionToken(t) });
    gas.findMemberById = (id: string) => ({ memberId: id, lineUserId: `line-${id}` });
    gas.getOrCreateReservationsSheet = () => sheet;
    gas.getDataSpreadsheet = () => ({ getSheetByName: (name: string) => (name === '予約台帳' ? sheet : null) });
    gas.createJsonResponse = (d: unknown) => d;
    gas.replyToLine = (_t: string, messages: { text: string }[]) => void replies.push(messages[0].text);
    gas.getOrCreateSheetWithHeaders = () => ({ getDataRange: () => ({ getValues: () => [['日時', '会員ID', '種別', '名札', 'ポイント', 'タイトル']] }), appendRow: () => undefined });
    gas.CacheService = { getScriptCache: () => ({ get: () => null, put: () => undefined, remove: () => undefined, removeAll: () => undefined }) };
  });

  const body = (no: number, over: Record<string, unknown> = {}) => {
    const t = NEW_YEAR_TRAINS.find((x) => x.no === no)!;
    const first = t.stops[0];
    return {
      trainName: t.name,
      carNo: 1,
      seatNo: '3A',
      seatType: 'megu',
      boardingStation: `${first.station}駅`,
      destinationStation: '大洗駅',
      departureTime: first.time,
      arrivalTime: t.arrival,
      reservedDate: NEW_YEAR_DATE,
      totalPrice: newYearPrice(first.station, 'megu').total,
      items: [],
      itemDiscount: 0,
      ...over,
    };
  };
  const send = (id: string, no: number, over: Record<string, unknown> = {}, token = 'tA') => gas.handleCreateReservation(token, { orderId: id, ...body(no, over) }, true);
  const found = (id: string) => gas.findTicketRow({ getDataRange: () => ({ getValues: () => grid.map((r) => [...r]) }) }, id);

  // お試し会員(ログイン証なし)と同じ呼び方: ログイン証を付けずに、サーバーの入口(doPost)へ送る
  const demoCall = async (action: string, payload: Record<string, unknown>) => {
    expect(payload).not.toHaveProperty('sessionToken');
    return gas.doPost({ postData: { contents: JSON.stringify({ action, ...payload }) } });
  };
  // 模擬で空いている席を、本物の予約で埋める(台帳に直接、1号車ごとに1行)
  const fillByBookings = (trainName: string, exceptLastSeat = false) => {
    const headers = grid[0] as string[];
    NEW_YEAR_CARS.forEach((car) => {
      const cols = car === 1 ? ['A', 'B', 'C'] : ['A', 'B', 'C', 'D'];
      const mock = generateOccupiedSeats(NEW_YEAR_DATE, `meguri_${trainName}`, car, car === 1, undefined, false);
      let free = Array.from({ length: car === 1 ? 8 : 10 }, (_, i) => cols.map((c) => `${i + 1}${c}`)).flat().filter((x) => !mock.includes(x));
      if (exceptLastSeat && car === 6) free = free.slice(0, -1);
      // 1件の予約は、6席まで
      for (let i = 0; i < free.length; i += 6) {
        const row: Record<string, unknown> = { 予約番号: `EQ-FULL${car}-${i}`, 会員ID: 'M9', 列車名: trainName, 予約日: NEW_YEAR_DATE, 号車: car, 座席番号: free.slice(i, i + 6).join(','), ステータス: '予約中' };
        grid.push(headers.map((h) => row[h] ?? ''));
      }
    });
  };

  it('満席の判定: お試し会員でも、本物の予約が反映される。全席が埋まったときだけ', async () => {
    const name = NEW_YEAR_TRAINS[0].name;
    expect(isNewYearSoldOut(name, await fetchNewYearSeats(name, demoCall))).toBe(false); // 模擬の分だけでは、満席にならない
    fillByBookings(name);
    const seats = await fetchNewYearSeats(name, demoCall);
    expect(Object.keys(seats)).toHaveLength(6);
    expect(isNewYearSoldOut(name, seats)).toBe(true);
    expect(isNewYearSoldOut(NEW_YEAR_TRAINS[1].name, await fetchNewYearSeats(NEW_YEAR_TRAINS[1].name, demoCall))).toBe(false); // ほかの列車は、別
  });
  it('1席でも空いていれば満席ではない。断られた席を足すと、満席になる', async () => {
    const name = NEW_YEAR_TRAINS[2].name;
    fillByBookings(name, true);
    const seats = await fetchNewYearSeats(name, demoCall);
    expect(isNewYearSoldOut(name, seats)).toBe(false);
    expect(isNewYearSoldOut(name, seats, { 6: ['10A', '10B', '10C', '10D', '9A', '9B', '9C', '9D'] })).toBe(true);
  });
  it('問い合わせに失敗した号車は、模擬の分だけ(満席と決めつけない)', async () => {
    const name = NEW_YEAR_TRAINS[0].name;
    fillByBookings(name);
    const seats = await fetchNewYearSeats(name, async (action, payload) => {
      if (payload.carNo === 4) throw new Error('offline');
      return demoCall(action, payload);
    });
    expect(Object.keys(seats).map(Number)).toEqual([1, 2, 3, 5, 6]);
    expect(isNewYearSoldOut(name, seats)).toBe(false);
  });
  it('料金の上限に当たらない(いちばん高い、宇都宮から6席めぐシートも通る)', () => {
    expect(send('EQ-NY1', 1, { seatNo: '1A,1B,1C,2A,2B,2C', totalPrice: 6 * newYearPrice('宇都宮', 'megu').total }).status).toBe('success');
  });
  it('2件まで・同じ日の同じ列車・同じ席の重なりを、いままでどおり数える', () => {
    expect(send('EQ-NY1', 1).status).toBe('success');
    expect(send('EQ-NY2', 1, { seatNo: '4A' })).toMatchObject({ code: 'same_train' });
    expect(send('EQ-OTHER', 1, {}, 'tB')).toMatchObject({ code: 'seat_taken' });
    expect(send('EQ-NY3', 3).status).toBe('success');
    expect(send('EQ-NY4', 5)).toMatchObject({ code: 'active_exists' });
  });
  it('別の端末への取り込みに出る。元日の到着時刻までは有効', () => {
    send('EQ-NY1', 1);
    const list = () => gas.handleGetMyReservations('tA').reservations;
    expect(list()).toEqual([expect.objectContaining({ orderId: 'EQ-NY1', trainName: '臨時特急 初日の出1号', reservedDate: NEW_YEAR_DATE, departureTime: '03:10' })]);
    setNow('2027-01-01T05:39:00+09:00');
    expect(list()).toHaveLength(1);
    setNow('2027-01-01T05:40:00+09:00');
    expect(list()).toHaveLength(0);
  });
  it('QR乗車券の検札: 前の日までは「別の日」、元日は有効、到着のあとは期限切れ', () => {
    send('EQ-NY1', 1);
    setNow('2026-12-31T23:59:00+09:00');
    expect(gas.reservationState(found('EQ-NY1'))).toBe('otherDay');
    setNow('2027-01-01T00:00:00+09:00');
    expect(gas.reservationState(found('EQ-NY1'))).toBe('valid');
    setNow('2027-01-01T05:40:00+09:00');
    expect(gas.reservationState(found('EQ-NY1'))).toBe('expired');
  });
  it('LINEの「予約確認」にも出る', () => {
    send('EQ-NY1', 1);
    gas.handleReservationInquiry('reply', 'line-M1', '予約');
    expect(replies[0]).toContain('臨時特急 初日の出1号');
  });
});
