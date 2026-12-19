// ログイン証の延長(差し替え)と、期限切れの知らせ。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callGas } from '../src/utils/accountApi';
import { syncAccount } from '../src/utils/cloudAccount';
import { CURRENT_USER_KEY, latestSessionToken, onSessionExpired, renewSessionToken } from '../src/utils/sessionToken';

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf-8');

let store: Record<string, string>;
let sent: Record<string, unknown>[];
let reply: Record<string, unknown>;
beforeEach(() => {
  store = {};
  sent = [];
  reply = { status: 'success' };
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => void (store[k] = v),
    removeItem: (k: string) => void delete store[k],
  });
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body));
    return { ok: true, json: async () => reply };
  });
});
afterEach(() => vi.unstubAllGlobals());

const save = (sessionToken: string) => void (store[CURRENT_USER_KEY] = JSON.stringify({ memberId: 'NZ-1', name: 'テスト', sessionToken }));
const savedToken = () => (store[CURRENT_USER_KEY] ? JSON.parse(store[CURRENT_USER_KEY]).sessionToken : null);

describe('延長したログイン証', () => {
  it('同期の返事の新しい証を、端末に保存し、以後の通信で送る(呼ぶ側は、ログインしたときの証のままでよい)', async () => {
    save('a1');
    reply = { status: 'success', sessionToken: 'a2', account: { balance: 0, history: [], usedCoupons: [], mystery: {}, orders: [] } };
    await syncAccount('a1', null);
    expect(savedToken()).toBe('a2');
    reply = { status: 'success', sessionToken: 'a3', account: { balance: 0, history: [], usedCoupons: [], mystery: {}, orders: [] } };
    await syncAccount('a1', null);
    expect(savedToken()).toBe('a3');
    await callGas('getMyReservations', { sessionToken: 'a1' });
    expect(sent.map((s) => s.sessionToken)).toEqual(['a1', 'a2', 'a3']);
  });

  it('ログアウトしたあと・別の会員がログインしたあとに返事が届いても、端末に書かない', () => {
    renewSessionToken('b1', 'b2');
    expect(store[CURRENT_USER_KEY]).toBeUndefined();
    save('other');
    renewSessionToken('b2', 'b3');
    expect(savedToken()).toBe('other');
  });

  it('同じ証が返っても、延長の繰り返しにならない', () => {
    renewSessionToken('c1', 'c1');
    renewSessionToken('c1', 'c2');
    renewSessionToken('c2', 'c1');
    expect(latestSessionToken('c1')).toBe('c2');
  });

  it('対応前の GAS(新しい証を返さない)では、何も変わらない', async () => {
    save('d1');
    reply = { status: 'success', account: { balance: 0, history: [], usedCoupons: [], mystery: {}, orders: [] } };
    await syncAccount('d1', null);
    expect(savedToken()).toBe('d1');
    expect(latestSessionToken('d1')).toBe('d1');
  });
});

describe('期限切れの知らせ', () => {
  it('code: session の返事のとき、送った証と命令を知らせる。端末の保存は消さない', async () => {
    save('e1');
    const heard: string[][] = [];
    const off = onSessionExpired((t, a) => heard.push([t, a]));
    reply = { status: 'error', code: 'session' };
    await callGas('createReservation', { sessionToken: 'e1', order: {} });
    off();
    await callGas('createReservation', { sessionToken: 'e1', order: {} });
    expect(heard).toEqual([['e1', 'createReservation']]);
    expect(savedToken()).toBe('e1');
  });

  it('ログイン証を送っていない通信(お試し会員・ログインしていない人)や、ほかの失敗では、知らせない', async () => {
    const heard: string[] = [];
    const off = onSessionExpired((t) => heard.push(t));
    reply = { status: 'error', code: 'session' };
    await callGas('getNotices', {});
    reply = { status: 'error', message: '混み合っています' };
    await callGas('createReservation', { sessionToken: 'f1' });
    off();
    expect(heard).toEqual([]);
  });
});

describe('画面とのつなぎ', () => {
  const app = read('src/App.tsx');

  it('知らせの帯は1つで、ログインの画面を開ける。ログアウトも、端末のデータの削除もしない', () => {
    expect(app.match(/もう一度ログインしてください<\/span>/g)).toHaveLength(1);
    const listener = app.slice(app.indexOf('onSessionExpired((failed'), app.indexOf('const showSessionExpired'));
    expect(listener).not.toMatch(/handleLogout|setCurrentUser|setOrders|removeItem/);
  });

  it('ログインし直した直後の描画では、前の証の「同期ずみ・失敗」を見せない(予約の送り直しが、ポイントなしで先に走らないように)', () => {
    const hook = read('src/utils/useCloudAccount.ts');
    expect(hook).toContain('const current = stateToken === token;');
    expect(hook).toContain('ready: current && ready, error: current && error');
  });
});
