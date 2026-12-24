// マイレージの「訪れた駅」: 乗った駅・降りた駅と、「今日の一駅」で受け取った駅を、重ねずに数える。駅の一覧も出す。
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MileageCard } from '../src/components/MileageCard';
import { LINES_DATA } from '../src/components/TrainLocationTab';
import { VisitedStationsList } from '../src/components/VisitedStationsPage';
import { syncAccount } from '../src/utils/cloudAccount';
import { dailyStationOf } from '../src/utils/dailyStation';
import { normalizeStationName } from '../src/utils/diaTimetable';
import { computeMileage } from '../src/utils/mileage';
import { loadRouteStations } from '../src/utils/routeSearch';

const read = (...p: string[]) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');

let serverAccount: Record<string, unknown> = {};
beforeAll(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    if (String(url).includes('script.google')) return { ok: true, json: async () => ({ status: 'success', account: serverAccount }) };
    return new Response(read('public', String(url).split('?')[0].replace(/^\.?\//, '')));
  });
});
afterAll(() => vi.unstubAllGlobals());

const ride = (from: string, to: string, orderId = 'EQ-1') =>
  ({ orderId, trainName: '特急めぐり 1号', boardingStation: `${from}駅`, destinationStation: `${to}駅`, reservedDate: '2026-12-01', totalPrice: 2000 }) as never;
const stationOf = (date: string) => dailyStationOf(date, LINES_DATA).station.name;
const visitedNames = (m: Awaited<ReturnType<typeof computeMileage>>) => [...new Set(m.lines.flatMap((l) => l.stations.filter((s) => s.visited).map((s) => s.name)))].sort();

describe('訪れた駅の数え方', () => {
  it('駅の一覧は、路線ごと・駅ナンバーつきで、全部の駅の数と同じ', async () => {
    const m = await computeMileage([]);
    expect(m.lines.map((l) => [l.code, l.stations[0].code])).toEqual(LINES_DATA.map((l) => [l.code, l.stations[0].id]));
    const names = new Set(m.lines.flatMap((l) => l.stations.map((s) => normalizeStationName(s.name))));
    expect([...names].sort()).toEqual([...(await loadRouteStations())].sort());
    expect(m.totalStations).toBe(names.size);
    expect(m.stationCount).toBe(0);
  });

  it('今日の一駅で受け取った駅を足す(乗った駅・降りた駅とは重ねない)。距離・回数・ランクは変えない', async () => {
    const dates = ['2026-12-19', '2026-12-20', '2026-12-21'];
    const daily = dates.map(stationOf);
    const rides = [ride('東京', '日立'), ride(daily[0], daily[0] === '横浜' ? '東京' : '横浜', 'EQ-2')];
    const before = await computeMileage(rides);
    const after = await computeMileage(rides, dates);
    expect(visitedNames(after)).toEqual([...new Set([...visitedNames(before), ...daily])].sort());
    expect(after.stationCount).toBe(visitedNames(after).length);
    for (const k of ['totalKm', 'rides', 'rank', 'nextRank', 'kmToNext', 'progress'] as const) expect(after[k], k).toBe(before[k]);
    expect(after.log).toEqual(before.log);
  });

  it('乗車が無くても、受け取った駅は数える。同じ日が重なっても1駅。乗り入れ駅は、どの路線でも色が付く', async () => {
    const m = await computeMileage([], ['2026-12-19', '2026-12-19']);
    expect(m.stationCount).toBe(1);
    const tokyo = await computeMileage([ride('東京', '日立')]);
    const lit = tokyo.lines.filter((l) => l.stations.some((s) => s.name === '東京' && s.visited)).map((l) => l.code);
    expect(lit.length).toBeGreaterThan(1);
  });

  // どの日がどの駅かは、駅の数と並びで決まる。変えると、過去に受け取った駅が別の駅にずれるので、ここで気づけるようにする。
  // 駅を足す・並べ替えるときは、受け取った日と駅の対応を残す手当て(例: 切り替え日より前は前の並びで決める)をしてから、直す
  it('過去の日の駅が変わらない(駅の並びの見張り)', () => {
    expect(['2026-12-01', '2026-12-19', '2027-01-01', '2027-03-31'].map(stationOf)).toEqual(PINNED);
  });
});
const PINNED = ['足立', '茨城空港', '栃木県総合運動公園', '鹿島旭'];

describe('画面', () => {
  it('「訪れた駅」は押せるボタン。一覧は、訪れた駅だけ路線の色で、ほかは灰色', async () => {
    const m = await computeMileage([ride('東京', '日立')]);
    const card = renderToStaticMarkup(React.createElement(MileageCard, { mileage: m }));
    expect(card).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*><span>訪れた駅 <span class="font-bold">2<\/span> \/ 77<\/span>/);
    expect(card).not.toContain('role="dialog"'); // 押すまで、一覧は出さない

    const list = renderToStaticMarkup(React.createElement(VisitedStationsList, { mileage: m }));
    for (const l of LINES_DATA) expect(list).toContain(l.name);
    const items = [...list.matchAll(/<li data-visited="(true|false)" aria-label="([^"]+)" class="([^"]+)"( style="background-color:(#[0-9A-F]{6})")?>/g)];
    expect(items).toHaveLength(LINES_DATA.reduce((n, l) => n + l.stations.length, 0));
    for (const [, visited, label, cls, , color] of items) {
      if (visited === 'true') expect(color, label).toBeTruthy();
      else {
        expect(color, label).toBeUndefined();
        expect(cls, label).toContain('bg-[#E6E3EC]');
      }
    }
    expect(items.filter((i) => i[1] === 'true').map((i) => i[2])).toContain('Y01 東京(訪れた)');
  });

  it('アプリ: 受け取った日を、マイレージの計算に渡す。受け取った直後にも足す', () => {
    const app = read('src', 'App.tsx');
    expect(app).toContain('computeMileage(ridesForMileage, dailyDatesForMileage, serverKmForMileage)');
    expect(app).toContain('[cloudOn, ridesForMileage, dailyDatesForMileage, serverKmForMileage]');
    expect(read('src', 'utils', 'useCloudAccount.ts')).toContain('dates && !dates.includes(r.date) ? [...dates, r.date] : dates');
  });

  it('サーバーが日付の一覧を返さない(対応前)ときは、無いまま扱う。返すときは日付の形のものだけ', async () => {
    const base = { balance: 0, history: [], usedCoupons: [], mystery: {}, orders: [] };
    serverAccount = base;
    expect((await syncAccount('t', null)).dailyStationDates).toBeUndefined();
    serverAccount = { ...base, dailyStationDates: ['2026-12-19', 'x', ''] };
    expect((await syncAccount('t', null)).dailyStationDates).toEqual(['2026-12-19']);
  });
});
