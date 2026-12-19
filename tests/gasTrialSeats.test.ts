// 初日の出号の、お試し会員(ログインなし)の席。サーバー(gas/Code.gs)を、偽のスプレッドシートで動かし、アプリの呼び方(trialSeats.ts)を、そのまま通す。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { holdTrialSeats, releaseTrialSeats, TRIAL_FAILED_MESSAGE, type TrialCall } from '../src/utils/trialSeats';
import { NEW_YEAR_BOOKING_CLOSES_MS, NEW_YEAR_BOOKING_OPENS_MS, NEW_YEAR_DATE, NEW_YEAR_TRAINS } from '../src/utils/newYearTrain';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Gas = Record<string, any>;
const read = (file: string) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf-8');
const source = read('gas/Code.gs');
const [T1, T3, T5] = NEW_YEAR_TRAINS.map((t) => t.name);
const DEV_A = 'device-aaaaaaaaaaaa';
const DEV_B = 'device-bbbbbbbbbbbb';

let gas: Gas;
let sheets: Record<string, unknown[][]>;
let nowMs = 0;
let busy = false;
let cache: Map<string, string>;

beforeEach(() => {
  nowMs = Date.parse('2026-12-21T12:00:00+09:00');
  busy = false;
  sheets = {};
  cache = new Map();
  const ctx: Gas = {
    Logger: { log: () => undefined },
    console: { log: () => undefined, error: () => undefined },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => {
          if (busy) throw new Error('busy');
        },
        releaseLock: () => undefined,
      }),
    },
    CacheService: { getScriptCache: () => ({ get: (k: string) => cache.get(k) ?? null, put: (k: string, v: string) => void cache.set(k, v), remove: (k: string) => void cache.delete(k) }) },
    Utilities: { formatDate: () => '2026/12/21 12:00:00', getUuid: () => 'uuid' },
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
  const styled = { setBackground: () => styled, setFontColor: () => styled, setFontWeight: () => styled, setNumberFormat: () => styled };
  const sheetOf = (name: string) => {
    const grid = sheets[name];
    return {
      getDataRange: () => ({ getValues: () => grid.map((r) => [...r]) }),
      appendRow: (r: unknown[]) => void grid.push([...r]),
      deleteRow: (n: number) => void grid.splice(n - 1, 1),
      getLastRow: () => grid.length,
      getLastColumn: () => grid[0].length,
      getRange: (row: number, c: number) => ({ ...styled, setValue: (v: unknown) => void (grid[row - 1][c - 1] = v), setValues: (vs: unknown[][]) => void (grid[row - 1] = [...vs[0]]) }),
      setFrozenRows: () => undefined,
    };
  };
  gas.getDataSpreadsheet = () => ({
    getSheetByName: (name: string) => (sheets[name] ? sheetOf(name) : null),
    insertSheet: (name: string) => {
      sheets[name] = [];
      return sheetOf(name);
    },
  });
  sheets['予約台帳'] = [[...(vm.runInContext('RESERVATION_HEADERS', ctx) as string[])]];
  gas.getOrCreateReservationsSheet = () => sheetOf('予約台帳');
  gas.verifySessionToken = (t: string) => (t === 'tA' ? 'M1' : null);
  gas.findMemberById = (id: string) => ({ memberId: id, lineUserId: '' });
  gas.createJsonResponse = (d: unknown) => d;
  gas.awardReservationPoints = () => undefined;
  gas.saveReservationDetail = () => undefined;
});

const post = (body: Record<string, unknown>) => gas.doPost({ postData: { contents: JSON.stringify(body) } });
const call: TrialCall = async (action, payload) => post({ action, ...payload });
const seatsText = (from: number, n: number) => Array.from({ length: n }, (_, i) => `${from + i}A`).join(',');
let serial = 0;
const hold = (trainName: string, seatNo: string, device = DEV_A, carNo = 2, orderId = `EQ-TRIAL${++serial}`) =>
  holdTrialSeats({ orderId, trainName, reservedDate: NEW_YEAR_DATE, carNo, seatNo }, call, device);
const occupied = (trainName = T1, carNo = 2) => post({ action: 'getOccupiedSeats', date: NEW_YEAR_DATE, trainName, carNo }).seats.map((x: { seat: string }) => x.seat);
const trialRows = () => (sheets['お試し予約席'] ?? [[]]).slice(1);
const member = (seatNo: string, trainName = T1) =>
  gas.handleCreateReservation('tA', { orderId: 'EQ-MEMBER1', trainName, carNo: 2, seatNo, seatType: 'reserved', boardingStation: '宇都宮駅', destinationStation: '大洗駅', departureTime: '03:10', arrivalTime: '05:40', reservedDate: NEW_YEAR_DATE, totalPrice: 4550, items: [] }, true);

describe('お試し会員の席を押さえる', () => {
  it('別のシートに6項目だけを残し、ほかの人の埋まりに出る(端末番号は返さない)。会員の台帳には混ぜない', async () => {
    expect(await hold(T1, '1A,1B', DEV_A, 2, 'EQ-ONE')).toEqual({ ok: true });
    expect(sheets['お試し予約席'][0]).toEqual(['日時', '列車名', '号車', '席', '端末番号', '控え番号']);
    expect(trialRows()).toEqual([['2026/12/21 12:00:00', T1, 2, '1A,1B', DEV_A, 'EQ-ONE']]);
    expect(sheets['予約台帳']).toHaveLength(1);
    const res = post({ action: 'getOccupiedSeats', date: NEW_YEAR_DATE, trainName: T1, carNo: 2 });
    expect(res.seats).toEqual([{ seat: '1A', from: null, to: null }, { seat: '1B', from: null, to: null }]);
    expect(JSON.stringify(res)).not.toContain(DEV_A);
  });
  it('30秒の控えがあっても、押さえた・返した直後の埋まりに反映する', async () => {
    expect(occupied()).toEqual([]);
    await hold(T1, '1A', DEV_A, 2, 'EQ-ONE');
    expect(occupied()).toEqual(['1A']);
    await releaseTrialSeats('EQ-ONE', call, DEV_A);
    expect(occupied()).toEqual([]);
  });
  it('お試しどうし・会員の予約との重なりは、断る。会員の予約も、お試しの席とは重ねられない', async () => {
    await hold(T1, '1A', DEV_A);
    expect(await hold(T1, '1A', DEV_B)).toMatchObject({ ok: false, code: 'seat_taken' });
    expect(member('1A')).toMatchObject({ status: 'error', code: 'seat_taken' });
    expect(member('2A')).toMatchObject({ status: 'success' });
    expect(await hold(T1, '2A', DEV_B)).toMatchObject({ ok: false, code: 'seat_taken' });
    expect(await hold(T1, '3A', DEV_B)).toEqual({ ok: true });
    expect(await hold(T3, '1A', DEV_B)).toEqual({ ok: true }); // ほかの列車は、別
  });
  it('決まった5本・1月1日・1〜6号車の実在する席だけ。名前は完全一致', async () => {
    const bad: [string, string, number][] = [
      ['臨時特急 初日の出2号', '1A', 2], [`${T1} `, '1A', 2], ['特急めぐり 39号', '1A', 2], [T1, '1A', 7], [T1, '1A', 0],
      [T1, '9A', 1], [T1, '1D', 1], [T1, '11A', 2], [T1, '1E', 2], [T1, '1A,1A', 2], [T1, seatsText(1, 7), 2], [T1, '', 2], [T1, '自由席', 2],
    ];
    for (const [name, seat, car] of bad) expect(await hold(name, seat, DEV_A, car), `${name} ${car} ${seat}`).toMatchObject({ ok: false, code: 'invalid' });
    expect(post({ action: 'holdTrialSeats', deviceId: DEV_A, receipt: 'EQ-X', trainName: T1, date: '2026-12-31', carNo: 2, seatNo: '1A' })).toMatchObject({ code: 'invalid' });
    expect(await hold(T1, '1A', 'short')).toMatchObject({ ok: false, code: 'invalid' });
    expect(await hold(T1, '8C', DEV_A, 1)).toEqual({ ok: true });
    expect(await hold(T1, '10D', DEV_A, 6)).toEqual({ ok: true });
  });
  it('受け付けるのは、サーバーの時計で12/20 10:00〜12/29 23:59(アプリと同じ)', async () => {
    for (const [at, ok] of [[NEW_YEAR_BOOKING_OPENS_MS - 1, false], [NEW_YEAR_BOOKING_OPENS_MS, true], [NEW_YEAR_BOOKING_CLOSES_MS - 1, true], [NEW_YEAR_BOOKING_CLOSES_MS, false]] as const) {
      sheets['お試し予約席'] = [['日時', '列車名', '号車', '席', '端末番号', '控え番号']];
      nowMs = at;
      expect((await hold(T1, '1A')).ok, new Date(at).toISOString()).toBe(ok);
    }
  });
  it('同じ控えの送り直しは、1行のまま成功。混み合っているときは断る', async () => {
    expect(await hold(T1, '1A', DEV_A, 2, 'EQ-SAME')).toEqual({ ok: true });
    expect(await hold(T1, '1A', DEV_A, 2, 'EQ-SAME')).toEqual({ ok: true });
    expect(await hold(T1, '1A', DEV_B, 2, 'EQ-SAME')).toMatchObject({ ok: false });
    expect(trialRows()).toHaveLength(1);
    busy = true;
    expect(await hold(T1, '2A')).toMatchObject({ ok: false, code: 'busy' });
  });
});

describe('1端末の上限(受付の期間を通して、いま押さえている分)', () => {
  it('1列車6席まで', async () => {
    expect(await hold(T1, seatsText(1, 4))).toEqual({ ok: true });
    expect(await hold(T1, seatsText(5, 3))).toEqual({ ok: false, code: 'trial_limit', message: 'お試しの予約は、1列車6席までです。' });
    expect(await hold(T1, seatsText(5, 2))).toEqual({ ok: true });
  });
  it('2列車まで。3列車目と13席目は断る。日が変わっても、戻らない。ほかの端末は別', async () => {
    expect(await hold(T1, seatsText(1, 6))).toEqual({ ok: true });
    expect(await hold(T3, seatsText(1, 6))).toEqual({ ok: true });
    expect(await hold(T5, '1A')).toEqual({ ok: false, code: 'trial_limit', message: 'お試しの予約は、2列車までです。' });
    expect((await hold(T1, '7A')).ok).toBe(false); // 13席目
    expect((await hold(T3, '7A')).ok).toBe(false);
    nowMs = Date.parse('2026-12-28T12:00:00+09:00');
    expect((await hold(T5, '1A')).ok).toBe(false);
    expect(await hold(T5, '1A', DEV_B)).toEqual({ ok: true });
  });
  it('取り消すと戻り、取り直せる。取り消した行は残らない', async () => {
    await hold(T1, seatsText(1, 6), DEV_A, 2, 'EQ-FIRST');
    await hold(T3, seatsText(1, 6), DEV_A, 2, 'EQ-SECOND');
    await releaseTrialSeats('EQ-FIRST', call, DEV_A);
    expect(trialRows()).toHaveLength(1);
    expect(await hold(T5, seatsText(1, 6))).toEqual({ ok: true });
    expect((await hold(T1, '1A')).ok).toBe(false); // また2列車
  });
  it('取消は、端末番号と控え番号の両方が合うときだけ。手で行を消しても、席が空く', async () => {
    await hold(T1, '1A', DEV_A, 2, 'EQ-ONE');
    await releaseTrialSeats('EQ-ONE', call, DEV_B);
    await releaseTrialSeats('EQ-OTHER', call, DEV_A);
    expect(trialRows()).toHaveLength(1);
    sheets['お試し予約席'].splice(1, 1);
    cache.clear(); // 30秒たったあと
    expect(occupied()).toEqual([]);
    expect(await hold(T1, '1A', DEV_B)).toEqual({ ok: true });
  });
});

describe('アプリ側', () => {
  const order = { orderId: 'EQ-APP', trainName: T1, reservedDate: NEW_YEAR_DATE, carNo: 2, seatNo: '1A' };
  it('名前などは送らない', async () => {
    const spy = vi.fn(async () => ({ status: 'success' }));
    await holdTrialSeats(order, spy, DEV_A);
    expect(spy).toHaveBeenCalledWith('holdTrialSeats', { deviceId: DEV_A, receipt: 'EQ-APP', trainName: T1, date: NEW_YEAR_DATE, carNo: 2, seatNo: '1A' });
  });
  it('対応前のサーバー(知らない命令)は、今までどおり予約できる', async () => {
    expect(await holdTrialSeats(order, async () => ({ status: 'ignored' }), DEV_A)).toEqual({ ok: true });
  });
  it('通信に失敗したら予約しないで、念のため席を返す', async () => {
    const actions: string[] = [];
    const r = await holdTrialSeats(order, async (action) => {
      actions.push(action);
      if (action === 'holdTrialSeats') throw new Error('offline');
      return { status: 'success' };
    }, DEV_A);
    expect(r).toEqual({ ok: false, code: 'network', message: TRIAL_FAILED_MESSAGE });
    expect(actions).toEqual(['holdTrialSeats', 'releaseTrialSeats']);
  });
  it('予約を作る前に押さえる・取消で返す・お試し会員は2件まで', () => {
    const page = read('src/components/HatsuhinodePage.tsx');
    expect(page.indexOf('await holdTrialSeats(order)')).toBeGreaterThan(0);
    expect(page.indexOf('await holdTrialSeats(order)')).toBeLessThan(page.indexOf('onConfirmOrder(order)'));
    const app = read('src/App.tsx');
    expect(app).toContain('if (cancelId && !sessionToken && isNewYearTrain(target?.trainName)) void releaseTrialSeats(cancelId);');
    expect(app).toContain('trial={!sessionToken}');
    expect(app).toContain('orderLimit={sessionToken ? orderLimitFor(rulesOnServer) : MAX_ORDERS_PER_MEMBER}');
  });
});
