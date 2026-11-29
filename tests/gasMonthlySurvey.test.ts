// 毎月の満足度アンケート(サーバー gas/Code.gs の getMonthlySurvey)。既存のアンケート(#247)を、月ごとに1つ作って使う。
// 作りものの台帳・キャッシュ・ロック・時計で動かす(本番にも、管理者トークンの実物にも、触れない)。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { beforeEach, describe, expect, it } from 'vitest';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Gas = Record<string, any>;
const source = fs.readFileSync(path.resolve(__dirname, '..', 'gas', 'Code.gs'), 'utf-8');
const TOKEN = 'test-admin-token-xyz';
const MARK = 'abcdefghijklmnop1234';

let gas: Gas;
let sheets: Record<string, unknown[][]>;
let cache: Record<string, string>;
let props: Record<string, string>;
let nowMs: number;
let onLock: (() => void) | null;

type Survey = { id: string; title: string; description: string; questions: Array<Record<string, unknown>> };
type R = { status: string; code?: string; message?: string; survey?: Survey | null; surveys?: Array<Record<string, unknown>>; responseCount?: number; results?: Array<Record<string, any>> };
const at = (jst: string) => void (nowMs = Date.parse(`${jst}+09:00`));
const monthly = () => gas.handleGetMonthlySurvey() as R;
const submit = (id: string, answers: unknown, mark = MARK) => gas.handleSubmitSurvey(id, mark, answers) as R;
const surveyRows = () => (sheets['アンケート'] ?? []).slice(1);
const post = (body: unknown) => gas.doPost({ postData: { contents: JSON.stringify(body) } }) as R;

beforeEach(() => {
  sheets = {};
  cache = {};
  props = { ADMIN_TOKEN: TOKEN, SESSION_SECRET: 'secret-for-tests' };
  onLock = null;
  at('2026-11-15T12:00:00');
  const ctx: Gas = {
    Logger: { log: () => undefined },
    console: { log: () => undefined, error: () => undefined },
    ContentService: {},
    LockService: { getScriptLock: () => ({ waitLock: () => { if (onLock) { const f = onLock; onLock = null; f(); } }, releaseLock: () => undefined }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props[k] ?? null, setProperty: (k: string, v: string) => void (props[k] = v) }) },
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => cache[k] ?? null,
        put: (k: string, v: string) => void (cache[k] = v),
        remove: (k: string) => void Reflect.deleteProperty(cache, k),
      }),
    },
    Utilities: {
      formatDate: () => '2026/11/15 12:00:00',
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (payload: string, secret: string) => Array.from(crypto.createHmac('sha256', secret).update(payload).digest()),
      base64EncodeWebSafe: (bytes: number[]) => Buffer.from(bytes.map((b) => b & 0xff)).toString('base64url'),
    },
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
  gas.createJsonResponse = (d: unknown) => d;
  const chain = { setBackground: () => chain, setFontColor: () => chain, setFontWeight: () => chain, setNumberFormat: () => chain };
  const sheetOf = (name: string) => {
    const g = sheets[name];
    return {
      getLastRow: () => g.length,
      appendRow: (r: unknown[]) => void g.push([...r]),
      setFrozenRows: () => undefined,
      getRange: (r: number, c: number, nr = 1, nc = 1) => ({
        ...chain,
        getValues: () => g.slice(r - 1, r - 1 + nr).map((row) => Array.from({ length: nc }, (_, i) => row[c - 1 + i] ?? '')),
        setValues: (vals: unknown[][]) => vals.forEach((vr, ri) => vr.forEach((v, ci) => void (g[r - 1 + ri][c - 1 + ci] = v))),
      }),
    };
  };
  gas.getDataSpreadsheet = () => ({
    getSheetByName: (n: string) => (sheets[n] ? sheetOf(n) : null),
    insertSheet: (n: string) => {
      sheets[n] = [];
      return sheetOf(n);
    },
  });
});

describe('出す日(日本時間の毎月10日から)', () => {
  it('10日より前は、survey: null(何も作らない)', () => {
    at('2026-11-09T23:59:59');
    expect(monthly()).toEqual({ status: 'success', survey: null });
    expect(surveyRows()).toHaveLength(0);
    at('2026-11-01T00:00:00');
    expect(monthly().survey).toBeNull();
  });

  it('10日の0時(日本時間)から、その月のアンケートを、作って返す。形は getSurvey の survey と同じ', () => {
    at('2026-11-10T00:00:00');
    const r = monthly();
    expect(r.status).toBe('success');
    const sv = r.survey!;
    expect(sv.id).toMatch(/^s[0-9a-f]{12}$/);
    expect(sv.title).toBe('2026年11月 アプリの満足度');
    expect(sv.description).toBe('');
    expect(sv.questions).toEqual([
      { id: 'q1', type: 'scale5', text: '神埼線アプリの満足度を教えてください', required: true },
      { id: 'q2', type: 'text', text: 'ご意見・ご要望があればお聞かせください', required: false },
    ]);
    expect((gas.handleGetSurvey(sv.id) as R).survey).toEqual(sv);
    expect(surveyRows()[0][8]).toBe('monthly:2026-11'); // 月の印は、定義の「月の印」の列に持つ
  });

  it('日本時間の境目: UTC で 9日 15:00 が、日本時間の 10日 0:00', () => {
    nowMs = Date.parse('2026-12-09T14:59:59Z'); // 日本時間 12/9 23:59:59
    expect(monthly().survey).toBeNull();
    nowMs = Date.parse('2026-12-09T15:00:00Z'); // 日本時間 12/10 0:00
    expect(monthly().survey!.title).toBe('2026年12月 アプリの満足度');
  });

  it('1桁の月は、そのまま(2027年1月)。12月から1月(年をまたぐ)', () => {
    at('2026-12-20T12:00:00');
    expect(monthly().survey!.title).toBe('2026年12月 アプリの満足度');
    at('2027-01-10T08:00:00');
    expect(monthly().survey!.title).toBe('2027年1月 アプリの満足度');
    expect(surveyRows().map((r) => r[8])).toEqual(['monthly:2026-12', 'monthly:2027-01']);
  });
});

describe('同じ月は、1つだけ', () => {
  it('何度呼んでも、同じアンケート(行は増えない)', () => {
    const a = monthly().survey!.id;
    for (let i = 0; i < 5; i++) expect(monthly().survey!.id).toBe(a);
    expect(surveyRows()).toHaveLength(1);
  });

  it('同時に呼ばれても(ロックを待つあいだに、ほかが作った)、2つ作らない', () => {
    // 1回目の確認のあと、ロックを取るまでのあいだに、ほかの呼び出しが、同じ月を作った、とする
    onLock = () => {
      sheets['アンケート'].push(['s111111111111', '2026年11月 アプリの満足度', '', JSON.stringify([{ id: 'q1', type: 'scale5', text: 'x', required: true }]), 'open', 't', 't', '', 'monthly:2026-11']);
    };
    const r = monthly();
    expect(r.survey!.id).toBe('s111111111111');
    expect(surveyRows()).toHaveLength(1);
  });

  it('ロックが取れないときは、作らずに busy を返す(すでにあれば、ロックなしで返す)', () => {
    onLock = () => {
      throw new Error('timeout');
    };
    expect(monthly().code).toBe('busy');
    expect(surveyRows()).toHaveLength(0);
    onLock = null;
    const id = monthly().survey!.id;
    onLock = () => {
      throw new Error('timeout');
    };
    expect(monthly().survey!.id).toBe(id);
  });

  it('題名の文字ではなく、月の印で探す(題名を変えても、同じ月のアンケート)', () => {
    const id = monthly().survey!.id;
    expect((gas.handleAdminSaveSurvey(TOKEN, { id, title: '11月のアンケート(改題)', questions: surveyQuestions(id), status: 'open' }) as R).status).toBe('success');
    expect(monthly().survey!.id).toBe(id);
    expect(monthly().survey!.title).toBe('11月のアンケート(改題)');
    expect(surveyRows()[0][8]).toBe('monthly:2026-11'); // 管理者の保存は、月の印を消さない
    // 同じ題名の、ふつうのアンケートがあっても、取り違えない
    gas.handleAdminSaveSurvey(TOKEN, { title: '2026年11月 アプリの満足度', questions: [{ id: 'q1', type: 'text', text: 'x' }] });
    expect(monthly().survey!.id).toBe(id);
  });
});

const surveyQuestions = (id: string) => (gas.handleGetSurvey(id) as R).survey!.questions;

describe('月が変わる(前の月は、受付終了)', () => {
  it('翌月になったら、前の月のアンケートは、受付終了(closed)。答えが遅れて届いても、受け付けない', () => {
    at('2026-11-30T23:59:59');
    const nov = monthly().survey!.id;
    expect(submit(nov, { q1: 5 }, 'mark000000000001').status).toBe('success');
    at('2026-12-01T00:00:00');
    expect((gas.handleGetSurvey(nov) as R).code).toBe('closed');
    const late = submit(nov, { q1: 4 }, 'mark000000000002');
    expect(late.code).toBe('closed');
    expect(monthly().survey).toBeNull(); // 12月は、10日まで出さない
    at('2026-12-10T09:00:00');
    const dec = monthly().survey!.id;
    expect(dec).not.toBe(nov);
    expect((gas.handleGetSurvey(nov) as R).code).toBe('closed');
  });

  it('日本時間の月末と月初の境目: UTC で 30日 15:00 が、日本時間の 12/1 0:00', () => {
    at('2026-11-20T12:00:00');
    const nov = monthly().survey!.id;
    nowMs = Date.parse('2026-11-30T14:59:59Z'); // 日本時間 11/30 23:59:59
    expect(submit(nov, { q1: 3 }).status).toBe('success');
    nowMs = Date.parse('2026-11-30T15:00:00Z'); // 日本時間 12/1 0:00
    expect(submit(nov, { q1: 3 }, 'mark000000000009').code).toBe('closed');
  });

  it('管理者の一覧でも、前の月は closed と出る。集計は、月ごとに見られる', () => {
    at('2026-11-12T12:00:00');
    const nov = monthly().survey!.id;
    submit(nov, { q1: 5, q2: 'よい' }, 'mark000000000001');
    submit(nov, { q1: 3 }, 'mark000000000002');
    at('2026-12-12T12:00:00');
    const dec = monthly().survey!.id;
    submit(dec, { q1: 4 }, 'mark000000000001');
    const list = (gas.handleAdminListSurveys(TOKEN) as R).surveys!;
    const byId = Object.fromEntries(list.map((s) => [s.id, s]));
    expect([byId[nov].status, byId[nov].responseCount]).toEqual(['closed', 2]);
    expect([byId[dec].status, byId[dec].responseCount]).toEqual(['open', 1]);
    const rn = gas.handleAdminSurveyResults(TOKEN, nov) as R;
    expect(rn.responseCount).toBe(2);
    expect(rn.results![0].counts).toEqual([0, 0, 1, 0, 1]);
    expect(rn.results![0].average).toBe(4);
    expect(rn.results![1].texts).toEqual(['よい']);
    expect((gas.handleAdminSurveyResults(TOKEN, dec) as R).responseCount).toBe(1);
  });
});

describe('答え(既存の submitSurvey をそのまま使う)', () => {
  it('☆(1〜5)は必須。自由記述は任意(200字まで)', () => {
    const id = monthly().survey!.id;
    expect(submit(id, { q2: 'だけ' }, 'mark000000000001').code).toBe('invalid');
    expect(submit(id, { q1: 6 }, 'mark000000000002').code).toBe('invalid');
    expect(submit(id, { q1: 4 }, 'mark000000000003').status).toBe('success');
    expect(submit(id, { q1: 2, q2: 'あ'.repeat(201) }, 'mark000000000004').code).toBe('invalid');
  });

  it('二重回答の防止は、月ごとに効く(同じ端末は、その月に1回。翌月は、また答えられる)', () => {
    at('2026-11-10T09:00:00');
    const nov = monthly().survey!.id;
    expect(submit(nov, { q1: 5 }).status).toBe('success');
    expect(submit(nov, { q1: 4 }).code).toBe('already_answered');
    at('2026-12-10T09:00:00');
    const dec = monthly().survey!.id;
    expect(submit(dec, { q1: 4 }).status).toBe('success');
    expect(submit(dec, { q1: 4 }).code).toBe('already_answered');
  });
});

describe('管理者が、手で変えたとき', () => {
  it('その月のアンケートを消したら、その月は、もう作り直さない(survey: null)。翌月は、新しく作る', () => {
    const id = monthly().survey!.id;
    expect((gas.handleAdminDeleteSurvey(TOKEN, id) as R).status).toBe('success');
    expect(monthly().survey).toBeNull();
    expect(surveyRows()).toHaveLength(1);
    at('2026-12-10T09:00:00');
    expect(monthly().survey).not.toBeNull();
    expect(surveyRows()).toHaveLength(2);
  });

  it('その月を受付終了(closed)にしたら、null。開け直すと、また返る', () => {
    const { id, questions } = monthly().survey!;
    gas.handleAdminSaveSurvey(TOKEN, { id, title: '2026年11月 アプリの満足度', questions, status: 'closed' });
    expect(monthly().survey).toBeNull();
    gas.handleAdminSaveSurvey(TOKEN, { id, title: '2026年11月 アプリの満足度', questions, status: 'open' });
    expect(monthly().survey!.id).toBe(id);
  });

  it('答えが無いうちは、質問を変えられ、その月は、変えた質問で出る。答えがあると、既存の has_answers のとおり断る', () => {
    const id = monthly().survey!.id;
    const changed = [{ id: 'q1', type: 'scale5', text: '使いやすさは', required: true }];
    expect((gas.handleAdminSaveSurvey(TOKEN, { id, title: 't', questions: changed }) as R).status).toBe('success');
    expect(monthly().survey!.questions).toEqual(changed);
    submit(id, { q1: 5 });
    expect((gas.handleAdminSaveSurvey(TOKEN, { id, title: 't', questions: [{ ...changed[0], text: 'また変える' }] }) as R).code).toBe('has_answers');
  });

  it('前の月を、管理者が open に戻しても、受付終了のまま(月で判断する)', () => {
    at('2026-11-10T09:00:00');
    const { id: nov, questions } = monthly().survey!;
    at('2026-12-02T09:00:00');
    expect((gas.handleAdminSaveSurvey(TOKEN, { id: nov, title: 't', questions, status: 'open' }) as R).status).toBe('success');
    expect(submit(nov, { q1: 5 }).code).toBe('closed');
  });
});

describe('既存のアクションが、壊れていない', () => {
  it('ふつうのアンケート(月の印なし)は、月が変わっても、open のまま', () => {
    const id = (gas.handleAdminSaveSurvey(TOKEN, { title: 'ふつう', questions: [{ id: 'q1', type: 'text', text: '文' }] }) as R & { id: string }).id;
    at('2027-03-01T00:00:00');
    expect((gas.handleGetSurvey(id) as R).survey!.title).toBe('ふつう');
    expect(submit(id, { q1: 'こんにちは' }).status).toBe('success');
  });

  it('前からある8列のシートには、「月の印」の見出しを足す(ほかの見出しは、そのまま)', () => {
    sheets['アンケート'] = [['アンケートID', '題名', '説明', '質問', '状態', '作成日時', '更新日時', '削除']];
    monthly();
    expect(sheets['アンケート'][0]).toEqual(['アンケートID', '題名', '説明', '質問', '状態', '作成日時', '更新日時', '削除', '月の印']);
  });

  it('doPost の入口: getMonthlySurvey は認証なしで通る。既存の getSurvey・submitSurvey・管理用の一覧も、そのまま', () => {
    const r = post({ action: 'getMonthlySurvey' });
    expect(r.status).toBe('success');
    const id = r.survey!.id;
    expect(post({ action: 'getSurvey', surveyId: id }).survey!.id).toBe(id);
    expect(post({ action: 'submitSurvey', surveyId: id, deviceMark: MARK, answers: { q1: 5 } }).status).toBe('success');
    expect(post({ action: 'adminListSurveys' }).code).toBe('admin');
    expect((post({ action: 'adminListSurveys', adminToken: TOKEN }) as R).surveys!).toHaveLength(1);
  });

  it('シートの失敗は、内部の詳細を返さない(server_error)', () => {
    gas.getDataSpreadsheet = () => { throw new Error('権限がありません: secret'); };
    const r = monthly();
    expect(r.code).toBe('server_error');
    expect(JSON.stringify(r)).not.toContain('secret');
  });
});
