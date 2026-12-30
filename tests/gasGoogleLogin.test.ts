// Google でログイン・会員登録。サーバー(gas/Code.gs)を、作りものの台帳・Google の確認・キャッシュで動かす。値は、すべて、テスト用の架空のもの
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { beforeEach, describe, expect, it } from 'vitest';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Gas = Record<string, any>;
const source = fs.readFileSync(path.resolve(__dirname, '..', 'gas', 'Code.gs'), 'utf-8');
const CLIENT_ID = '871488268081-d9rt5lhsao3i36jpq0hcp3p77tc0d09o.apps.googleusercontent.com';

const HEAD = ['登録日時', 'メールアドレス', '会員ID', '表示名', 'パスワードソルト', 'パスワードハッシュ', 'ランク', '入会日', 'LINE_USER_ID'];
const EMAIL = 'taro@example.test';
const PW = 'Oldpass1!x';
const JWT = 'header.payload.signature';

let gas: Gas;
let grid: unknown[][];
let cache: Record<string, string>;
let fetched: string[];
let claims: Record<string, unknown>;
let status: number;

const legacyHash = (pw: string, salt: string) => crypto.createHash('sha256').update(pw + ':' + salt, 'utf8').digest('hex');
const addMember = (email: string, hash: string, line = 'U-line') => grid.push(['t', email, 'NZ-1', '太郎', 'salt', hash, 'ゴールド', '2026-10-01', line]);
// 表は、先頭の ' を「文字として扱う印」にして、読むときには返さない
const cell = (v: unknown) => (typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v);
const col = (name: string) => grid[0].indexOf(name);

beforeEach(() => {
  grid = [[...HEAD]];
  cache = {};
  fetched = [];
  status = 200;
  claims = { aud: CLIENT_ID, iss: 'https://accounts.google.com', exp: String(Math.floor(Date.now() / 1000) + 3600), email_verified: 'true', sub: '109876543210987654321', email: 'Taro@Example.test', name: '神埼 太郎' };
  const props: Record<string, string> = { PASSWORD_HASH_ITERATIONS: '10000', SESSION_SECRET: 'test-only-session-secret' };
  const ctx: Gas = {
    Logger: { log: () => undefined },
    console: { log: () => undefined, error: () => undefined },
    ContentService: {},
    LockService: { getScriptLock: () => ({ waitLock: () => undefined, releaseLock: () => undefined }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props[k] ?? null, setProperty: (k: string, v: string) => void (props[k] = v) }) },
    CacheService: { getScriptCache: () => ({ get: (k: string) => cache[k] ?? null, put: (k: string, v: string) => void (cache[k] = v), remove: (k: string) => void Reflect.deleteProperty(cache, k) }) },
    UrlFetchApp: {
      fetch: (url: string) => {
        fetched.push(url);
        return { getResponseCode: () => status, getContentText: () => JSON.stringify(claims) };
      },
    },
    Utilities: {
      formatDate: () => '2026-12-30',
      getUuid: () => crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: (_a: string, input: string) => Array.from(crypto.createHash('sha256').update(input, 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
      computeHmacSha256Signature: (payload: string, secret: string) => Array.from(crypto.createHmac('sha256', secret).update(payload, 'utf8').digest()),
      base64EncodeWebSafe: (bytes: number[]) => Buffer.from(bytes.map((b) => (b < 0 ? b + 256 : b))).toString('base64url'),
    },
  };
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  gas = ctx;
  gas.createJsonResponse = (d: unknown) => d;
  const sheet = {
    getDataRange: () => ({ getValues: () => grid.map((r) => grid[0].map((_h, i) => r[i] ?? '')) }),
    appendRow: (r: unknown[]) => void grid.push(r.map(cell)),
    getRange: (r: number, c: number) => ({ setValue: (v: unknown) => void (grid[r - 1][c - 1] = cell(v)) }),
    deleteRow: (r: number) => void grid.splice(r - 1, 1),
  };
  gas.getDataSpreadsheet = () => ({ getSheetByName: (n: string) => (n === '会員台帳' ? sheet : null) });
  gas.getOrCreateMembersSheet = () => sheet;
});

const login = (agreed: unknown = true) => gas.handleGoogleLogin(JWT, agreed);

describe('ID トークンの確認(サーバー側)', () => {
  it('Google の tokeninfo に確かめてもらう', () => {
    login();
    expect(fetched).toEqual([`https://oauth2.googleapis.com/tokeninfo?id_token=${JWT}`]);
  });

  it('宛先・発行者・期限・メールの確認・応答のどれかが違えば、断る(台帳は変えない)', () => {
    const good = { ...claims };
    for (const bad of [{ aud: 'other.apps.googleusercontent.com' }, { iss: 'https://evil.example' }, { exp: '1000' }, { email_verified: 'false' }, { sub: '' }, { email: '' }]) {
      claims = { ...good, ...bad };
      expect(login(), JSON.stringify(bad)).toMatchObject({ status: 'error', code: 'google_invalid' });
    }
    claims = good;
    status = 400;
    expect(login()).toMatchObject({ code: 'google_invalid' });
    expect(grid).toHaveLength(1);
  });

  it('形がおかしいものは、Google に問い合わせない', () => {
    for (const bad of [undefined, 5, {}, '', 'abc', 'a.b.c&x=1', `${'a'.repeat(5000)}.b.c`]) expect(gas.handleGoogleLogin(bad)).toMatchObject({ code: 'google_invalid' });
    expect(fetched).toEqual([]);
  });

  it('問い合わせは、全体で10分に300回まで', () => {
    status = 400;
    for (let i = 0; i < 305; i++) login();
    expect(fetched).toHaveLength(300);
  });
});

describe('新しい人', () => {
  it('Google だけで会員になる。パスワードと LINE は空。名前とメールは、Google の確認結果から', () => {
    const r = login();
    expect(r).toMatchObject({ status: 'success', isNew: true, user: { name: '神埼 太郎', email: EMAIL, rank: 'レギュラー', noPassword: true } });
    expect(gas.verifySessionToken(r.sessionToken)).toBe(r.user.memberId);
    expect(grid[1][col('パスワードハッシュ')]).toBe('');
    expect(grid[1][col('LINE_USER_ID')]).toBe('');
    expect(grid[1][col('GOOGLE_SUB')]).toBe('109876543210987654321');
  });

  it('会員規約・プライバシーポリシーに同意するまで、会員は作らない', () => {
    for (const agreed of [undefined, false, 'true', 1]) expect(gas.handleGoogleLogin(JWT, agreed)).toMatchObject({ status: 'error', code: 'google_consent', email: EMAIL });
    expect(grid).toHaveLength(1);
  });

  it('次からは、Google 側の ID で見分ける(メールが変わっても同じ会員。行は増えない)', () => {
    const first = login();
    claims = { ...claims, email: 'changed@example.test' };
    const again = login();
    expect(again).toMatchObject({ status: 'success', user: { memberId: first.user.memberId, email: EMAIL } });
    expect(again.isNew).toBeUndefined();
    expect(grid).toHaveLength(2);
  });

  it('パスワードのない会員は、メール+パスワードでは入れない', () => {
    login();
    for (const pw of ['', 'x', PW]) expect(gas.handleLogin(EMAIL, pw)).toMatchObject({ status: 'error' });
  });

  it('同じメールの、別の Google アカウントは、断る', () => {
    login();
    claims = { ...claims, sub: '1' };
    expect(login()).toMatchObject({ status: 'error', code: 'google_mismatch' });
    expect(grid).toHaveLength(2);
  });
});

describe('同じメールの会員がいるとき', () => {
  beforeEach(() => addMember(EMAIL, legacyHash(PW, 'salt')));

  it('そのまま結び付けてログインする。書くのは GOOGLE_SUB だけで、パスワードや LINE の紐付けは変えない', () => {
    const before = [...grid[1]];
    const r = login(undefined);
    expect(r).toMatchObject({ status: 'success', user: { memberId: 'NZ-1', name: '太郎', rank: 'ゴールド' } });
    expect(r.isNew).toBeUndefined();
    expect(r.user.noPassword).toBeUndefined();
    expect(grid).toHaveLength(2);
    expect(grid[1].slice(0, before.length)).toEqual(before);
    expect(grid[1][col('GOOGLE_SUB')]).toBe('109876543210987654321');
    expect(gas.handleLogin(EMAIL, PW)).toMatchObject({ status: 'success' });
  });

  it('別の Google アカウントがすでに結び付いている会員は、断る(上書きしない)', () => {
    login();
    claims = { ...claims, sub: '1' };
    expect(login()).toMatchObject({ status: 'error', code: 'google_mismatch' });
    expect(grid[1][col('GOOGLE_SUB')]).toBe('109876543210987654321');
  });

  it('ほかの会員の行は変えない', () => {
    grid.push(['t', 'hanako@example.test', 'NZ-2', '花子', 'salt2', 'hash2', 'レギュラー', '2026-10-02', 'U-line-2']);
    const other = [...grid[2]];
    login();
    expect(grid[2].slice(0, other.length)).toEqual(other);
    expect(grid[2][col('GOOGLE_SUB')] ?? '').toBe('');
  });
});

describe('パスワードのない会員の削除', () => {
  it('ログイン証の会員と、Google の会員が同じときだけ、削除する', () => {
    const r = login();
    claims = { ...claims, sub: '1' };
    expect(gas.handleDeleteAccountWithGoogle(r.sessionToken, JWT)).toMatchObject({ code: 'google_mismatch' });
    expect(gas.handleDeleteAccountWithGoogle('x.y.z', JWT)).toMatchObject({ code: 'session' });
    expect(grid).toHaveLength(2);
    claims = { ...claims, sub: '109876543210987654321' };
    expect(gas.handleDeleteAccountWithGoogle(r.sessionToken, JWT)).toMatchObject({ status: 'success' });
    expect(grid).toHaveLength(1);
  });
});

describe('doPost の入口', () => {
  const post = (body: Record<string, unknown>) => gas.doPost({ postData: { contents: JSON.stringify(body) } });

  it('googleLogin と、credential つきの deleteAccount', () => {
    const r = post({ action: 'googleLogin', credential: JWT, agreed: true, email: 'attacker@example.test', name: 'x' });
    expect(r.user).toMatchObject({ email: EMAIL, name: '神埼 太郎' }); // 画面から来たメールと名前は、使わない
    expect(post({ action: 'deleteAccount', credential: JWT, sessionToken: r.sessionToken })).toMatchObject({ status: 'success' });
  });
});
