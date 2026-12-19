// サーバー(gas/Code.gs)の「今日の一駅」: 1日1回だけ10pt。日付は、サーバーの日本時間。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { beforeEach, describe, expect, it } from 'vitest';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Gas = Record<string, any>;

const source = fs.readFileSync(path.resolve(__dirname, '..', 'gas', 'Code.gs'), 'utf-8');

let rows: unknown[][] = [];
let now = 0;
let gas: Gas;

// Utilities.formatDate の代わり(日本時間の 'yyyy/MM/dd HH:mm:ss')
const jstText = () => new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ').replace(/-/g, '/');

beforeEach(() => {
  rows = [['日時', '会員ID', '種別', '名札', 'ポイント', '内容'], ['2026/12/01 09:00:00', 'M1', 'welcome', 'welcome', 100, 'テスト']];
  now = Date.parse('2026-12-19T12:00:00+09:00');
  const sheet = {
    getDataRange: () => ({ getValues: () => rows.map((r) => [...r]) }),
    appendRow: (r: unknown[]) => void rows.push(r),
  };
  gas = {
    Logger: { log: () => undefined },
    LockService: { getScriptLock: () => ({ waitLock: () => undefined, releaseLock: () => undefined }) },
    Utilities: { formatDate: () => jstText() },
    ContentService: {},
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => '' }) },
  };
  vm.createContext(gas);
  vm.runInContext(source, gas);
  gas.createJsonResponse = (d: unknown) => d;
  gas.nowMs = () => now;
  gas.getOrCreateSheetWithHeaders = () => sheet;
  gas.authMember = (token: string) => (token === 'ok' || token === 'new' ? { memberId: token === 'ok' ? 'M1' : 'M2' } : { error: { status: 'error', code: 'session' } });
});

const claim = () => gas.doPost({ postData: { contents: JSON.stringify({ action: 'claimDailyStation', sessionToken: 'ok', points: 9999, date: '2030-01-01' }) } });
const daily = () => rows.filter((r) => r[2] === 'daily');

describe('今日の一駅の10pt(claimDailyStation)', () => {
  it('10ptを足して、台帳の名札は daily:日付。履歴の名前は「今日の一駅」(アプリが送る点数や日付は、使わない)', () => {
    expect(claim()).toEqual({ status: 'success', added: true, balance: 110, date: '2026-12-19' });
    expect(daily()).toEqual([['2026/12/19 12:00:00', 'M1', 'daily', 'daily:2026-12-19', 10, '今日の一駅']]);
  });

  it('同じ日の2回目(別の端末など)は、付かない', () => {
    claim();
    expect(claim()).toEqual({ status: 'success', added: false, balance: 110, date: '2026-12-19' });
    expect(daily()).toHaveLength(1);
  });

  it('日本時間の0時で、次の日になる', () => {
    now = Date.parse('2026-12-19T23:59:59+09:00');
    claim();
    now = Date.parse('2026-12-20T00:00:00+09:00');
    expect(claim()).toMatchObject({ added: true, balance: 120, date: '2026-12-20' });
  });

  it('ログイン証が無い・最初の同期の前は、付けない', () => {
    expect(gas.handleClaimDailyStation('bad')).toMatchObject({ status: 'error', code: 'session' });
    expect(gas.handleClaimDailyStation('new')).toMatchObject({ status: 'error' });
    expect(daily()).toHaveLength(0);
  });

  it('同期の返事に、今日受け取ったかが入る', () => {
    gas.readMemberOrders = () => [];
    gas.readMemberRides = () => [];
    gas.readEventJoinedAt = () => null;
    const account = () => gas.buildAccountData('M1', gas.readMemberPoints('M1'), { codes: [] }, { stage: 1, stamps: [], cleared: false });
    expect(account().dailyStation).toEqual({ date: '2026-12-19', claimed: false });
    claim();
    expect(account().dailyStation).toEqual({ date: '2026-12-19', claimed: true });
    now += 24 * 60 * 60 * 1000;
    expect(account().dailyStation).toEqual({ date: '2026-12-20', claimed: false });
  });

  it('同期の返事に、受け取った日の一覧が入る(古い日も。ほかの会員の分と、ほかの種類の行は入れない)', () => {
    gas.readMemberOrders = () => [];
    gas.readMemberRides = () => [];
    gas.readEventJoinedAt = () => null;
    const account = () => gas.buildAccountData('M1', gas.readMemberPoints('M1'), { codes: [] }, { stage: 1, stamps: [], cleared: false });
    expect(account().dailyStationDates).toEqual([]);
    rows.push(['2026/12/05 08:00:00', 'M1', 'daily', 'daily:2026-12-05', 10, '今日の一駅']);
    rows.push(['2026/12/06 08:00:00', 'M2', 'daily', 'daily:2026-12-06', 10, '今日の一駅']);
    rows.push(['2026/12/07 08:00:00', 'M1', 'event', 'event:daily', 10, 'ほか']);
    claim();
    expect(account().dailyStationDates).toEqual(['2026-12-05', '2026-12-19']);
    expect(rows.filter((r) => r[1] === 'M1' && r[2] === 'daily')).toHaveLength(2); // 返すだけで、書き足さない
  });
});
