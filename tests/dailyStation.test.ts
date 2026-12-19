// ホームの「今日の一駅」: 駅の決まり方・点・ボタンの状態・通信(対応前の GAS では、受け取れたことにしない)。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LINES_DATA } from '../src/components/TrainLocationTab';
import { claimDailyStationApi } from '../src/utils/cloudAccount';
import { dailyClaimState, dailyDot, dailyEntryDate, dailyPageDate, dailyStationOf, jstToday } from '../src/utils/dailyStation';

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf-8');
const names = [...new Set(LINES_DATA.flatMap((l) => l.stations.map((s) => s.name)))];
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe('日付', () => {
  it('区切りは、日本時間の0時(端末の時間帯には左右されない)', () => {
    expect(jstToday(Date.parse('2026-12-19T23:59:59+09:00'))).toBe('2026-12-19');
    expect(jstToday(Date.parse('2026-12-20T00:00:00+09:00'))).toBe('2026-12-20');
  });

  it('入口と画面の日付の表し方', () => {
    expect(dailyEntryDate('2026-12-19')).toBe('12/19(土)');
    expect(dailyPageDate('2026-12-19')).toBe('12.19 土曜日');
    expect(dailyEntryDate('2027-01-03')).toBe('1/3(日)');
  });
});

describe('その日の駅', () => {
  it('同じ日は、同じ駅', () => {
    expect(dailyStationOf('2026-12-19', LINES_DATA).station.name).toBe(dailyStationOf('2026-12-19', LINES_DATA).station.name);
  });

  it('駅の数の日数で、全部の駅が1回ずつ出る', () => {
    const shown = names.map((_, i) => dailyStationOf(addDays('2026-12-19', i), LINES_DATA).station.name);
    expect(new Set(shown).size).toBe(names.length);
  });

  it('公開中の5路線すべてから選ぶ', () => {
    expect(LINES_DATA.map((l) => l.code)).toEqual(['Y', 'NI', 'SC', 'TC', 'TK']);
  });

  it('乗り入れ駅は、通る路線を全部出す', () => {
    const linesOf = (name: string) => {
      for (let i = 0; i < names.length; i++) {
        const d = dailyStationOf(addDays('2026-12-19', i), LINES_DATA);
        if (d.station.name === name) return d.lines.map((l) => l.name);
      }
      return [];
    };
    expect(linesOf('東京')).toEqual(['神埼線', '神埼高速線', '埼千環状線']);
    expect(linesOf('大宮')).toEqual(['神埼線', '埼千環状線', '高宮線']);
    expect(linesOf('大洗')).toEqual(['土浦線']);
  });
});

describe('入口の点', () => {
  const today = '2026-12-19';

  it('会員は、今日まだ受け取っていなければ点(開いたかどうかは関係ない)', () => {
    expect(dailyDot({ member: true, today, openedDate: today, daily: { date: today, claimed: false } })).toBe(true);
    expect(dailyDot({ member: true, today, openedDate: null, daily: { date: today, claimed: true } })).toBe(false);
    expect(dailyDot({ member: true, today, openedDate: null, daily: { date: '2026-12-18', claimed: true } })).toBe(true);
  });

  it('ログインしていない人(と、サーバーが対応前の会員)は、今日まだ開いていなければ点', () => {
    for (const member of [false, true]) {
      expect(dailyDot({ member, today, daily: undefined, openedDate: null })).toBe(true);
      expect(dailyDot({ member, today, daily: undefined, openedDate: '2026-12-18' })).toBe(true);
      expect(dailyDot({ member, today, daily: undefined, openedDate: today })).toBe(false);
    }
  });
});

describe('ボタンの状態', () => {
  const base = { member: true, ready: true, error: false, today: '2026-12-19', daily: { date: '2026-12-19', claimed: false } };

  it('受け取れる / 受け取り済み / 次の日は、また受け取れる', () => {
    expect(dailyClaimState(base)).toBe('claim');
    expect(dailyClaimState({ ...base, daily: { date: '2026-12-19', claimed: true } })).toBe('received');
    expect(dailyClaimState({ ...base, daily: { date: '2026-12-18', claimed: true } })).toBe('claim');
  });

  it('ログインしていない人は、押せる(押すと、ログインを促す)', () => {
    expect(dailyClaimState({ ...base, member: false, ready: false, daily: undefined })).toBe('claim');
  });

  it('同期の前と、サーバーが対応前のあいだは、押せない', () => {
    expect(dailyClaimState({ ...base, ready: false, daily: undefined })).toBe('loading');
    expect(dailyClaimState({ ...base, daily: undefined })).toBe('unavailable');
  });

  it('同期できなかったときは、押せる(サーバーが決める)', () => {
    expect(dailyClaimState({ ...base, error: true, daily: undefined })).toBe('claim');
  });
});

describe('受け取りの通信', () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (body: unknown) => {
    const fetch = vi.fn(async (_url: string, _init: { body: string }) => ({ ok: true, json: async () => body }));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };

  it('送るのは、ログイン証だけ(日付や点数は、サーバーが決める)', async () => {
    const fetch = reply({ status: 'success', added: true, balance: 110, date: '2026-12-19' });
    expect(await claimDailyStationApi('t')).toEqual({ ok: true, added: true, balance: 110, date: '2026-12-19' });
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ action: 'claimDailyStation', sessionToken: 't' });
  });

  it('対応前の GAS の返事(ignored)や、日付の無い返事は、受け取れたことにしない', async () => {
    for (const body of [{ status: 'ignored' }, { status: 'success' }]) {
      reply(body);
      expect(await claimDailyStationApi('t')).toMatchObject({ ok: false });
    }
  });
});

describe('画面の入口', () => {
  const app = read('src/App.tsx');

  it('ホームのいちばん上(運行情報の上)の1か所だけ', () => {
    expect(app.match(/<DailyStationEntry/g)).toHaveLength(1);
    expect(app.indexOf('<DailyStationEntry')).toBeLessThan(app.indexOf('<StatusCard'));
    for (const file of ['src/components/MenuDrawer.tsx', 'src/components/FooterNav.tsx', 'src/components/Header.tsx']) {
      expect(read(file)).not.toContain('今日の一駅');
    }
  });

  it('入口に、駅名は出さない', () => {
    expect(read('src/components/DailyStationEntry.tsx')).not.toContain('dailyStationOf');
  });

  it('ホームの「デリバリー注文」のボタンは、無い', () => {
    expect(app).not.toContain('<span>デリバリー注文</span>');
  });
});
