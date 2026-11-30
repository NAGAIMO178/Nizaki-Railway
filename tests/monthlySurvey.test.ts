// 毎月の満足度アンケート: 日本時間の10日から月末まで・月に1回だけ・GAS を呼ばない場合・送る通信の失敗は、もう一度だけ。
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/utils/accountApi', () => ({ callGas: vi.fn(async () => ({ status: 'success', survey: null })) }));

import {
  dayKey, jstDate, loadMonthlySurvey, monthKey, noteMonthlyNone, noteMonthlySendFailed, noteMonthlyShown, shouldAskMonthly,
} from '../src/utils/monthlySurvey';

const at = (iso: string) => Date.parse(iso);
const OK = { specialScreen: false, tourPending: false };
const SURVEY = {
  id: 's0123456789ab',
  title: '11月の満足度アンケート',
  description: '',
  questions: [
    { id: 'q1', type: 'scale5', text: '神埼線アプリの満足度を教えてください', required: true },
    { id: 'q2', type: 'text', text: 'ご意見・ご要望があればお聞かせください', required: false },
  ],
};

beforeEach(() => localStorage.clear());

describe('日本時間の日付(端末の時間帯によらない)', () => {
  it('月末の23:59:59と、月初の0:00の境目', () => {
    expect(jstDate(at('2026-11-30T14:59:59Z'))).toEqual({ y: 2026, m: 11, d: 30 });
    expect(jstDate(at('2026-11-30T15:00:00Z'))).toEqual({ y: 2026, m: 12, d: 1 });
    expect(monthKey(at('2026-12-31T15:00:00Z'))).toBe('2027-01');
    expect(dayKey(at('2026-11-09T15:00:00Z'))).toBe('2026-11-10');
  });
  it('9日の23:59(日本時間)までは聞かない。10日の0:00から聞く', () => {
    expect(shouldAskMonthly(at('2026-11-10T14:59:59+09:00') - 86400_000, OK)).toBe(false); // 9日 14:59
    expect(shouldAskMonthly(at('2026-11-09T23:59:59+09:00'), OK)).toBe(false);
    expect(shouldAskMonthly(at('2026-11-10T00:00:00+09:00'), OK)).toBe(true);
    expect(shouldAskMonthly(at('2026-11-30T23:59:59+09:00'), OK)).toBe(true);
    expect(shouldAskMonthly(at('2026-12-01T00:00:00+09:00'), OK)).toBe(false); // 翌月の1日
  });
});

describe('GAS を呼ばない場合', () => {
  const now = at('2026-11-15T12:00:00+09:00');
  it('特別な画面(検札・?survey=)・初めての案内の前は、聞かない', () => {
    expect(shouldAskMonthly(now, { specialScreen: true, tourPending: false })).toBe(false);
    expect(shouldAskMonthly(now, { specialScreen: false, tourPending: true })).toBe(false);
  });
  it('この月に、もう出したら、聞かない(翌月は、また聞く)', () => {
    noteMonthlyShown(now);
    expect(shouldAskMonthly(now, OK)).toBe(false);
    expect(shouldAskMonthly(at('2026-11-30T23:00:00+09:00'), OK)).toBe(false);
    expect(shouldAskMonthly(at('2026-12-10T09:00:00+09:00'), OK)).toBe(true);
  });
  it('出すものが無かった日は、その日は、もう聞かない(次の日は、また聞く)', () => {
    noteMonthlyNone(now);
    expect(shouldAskMonthly(now + 3600_000, OK)).toBe(false);
    expect(shouldAskMonthly(at('2026-11-16T08:00:00+09:00'), OK)).toBe(true);
  });
});

describe('1か月に1回だけ・送る通信の失敗は、もう一度だけ', () => {
  const now = at('2026-11-12T08:00:00+09:00');
  it('出した → その月は出さない', () => {
    expect(noteMonthlyShown(now)).toEqual({ wasRetry: false });
    expect(shouldAskMonthly(now, OK)).toBe(false);
  });
  it('送るときに通信できなかった → 次に開いたときに、もう一度だけ。2回目も失敗したら、その月は出さない', () => {
    const first = noteMonthlyShown(now);
    noteMonthlySendFailed(now, first.wasRetry);
    expect(shouldAskMonthly(now + 60_000, OK)).toBe(true);
    const second = noteMonthlyShown(now + 60_000);
    expect(second.wasRetry).toBe(true);
    noteMonthlySendFailed(now + 60_000, second.wasRetry);
    expect(shouldAskMonthly(now + 120_000, OK)).toBe(false);
  });
  it('もう一度の約束は、出すものが無かった日でも、消えない', () => {
    noteMonthlySendFailed(now, noteMonthlyShown(now).wasRetry);
    noteMonthlyNone(now);
    expect(shouldAskMonthly(now + 60_000, OK)).toBe(true);
  });
});

describe('保存が使えない端末でも、こわれない', () => {
  it('localStorage が例外を出しても、どの関数も、例外を出さない', () => {
    // グローバルの Storage に頼らない(テストの環境によっては無い)。localStorage そのものを、例外を出す作りものに差し替えて、終わったら戻す
    const original = globalThis.localStorage;
    const deny = () => {
      throw new Error('denied');
    };
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: { getItem: deny, setItem: deny, removeItem: deny, clear: deny, key: deny, length: 0 },
    });
    try {
      const now = at('2026-11-20T10:00:00+09:00');
      expect(() => shouldAskMonthly(now, OK)).not.toThrow();
      expect(() => noteMonthlyShown(now)).not.toThrow();
      // 書けなくても、開いているあいだは覚えている(この月は、もう出さない)
      expect(shouldAskMonthly(now, OK)).toBe(false);
      expect(() => noteMonthlyNone(now)).not.toThrow();
      expect(() => noteMonthlySendFailed(now, false)).not.toThrow();
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: original });
    }
  });
});

describe('取得(getMonthlySurvey)', () => {
  const call = (res: unknown) => vi.fn(async () => res as never);
  it('アクションは getMonthlySurvey。☆と一言のアンケートを取る', async () => {
    const c = call({ status: 'success', survey: SURVEY });
    const r = await loadMonthlySurvey(c);
    expect(c).toHaveBeenCalledWith('getMonthlySurvey', {});
    expect(r.kind).toBe('survey');
  });
  it('null(10日より前)・失敗・例外・この画面で出せない形(選択肢の質問)は、none', async () => {
    expect((await loadMonthlySurvey(call({ status: 'success', survey: null }))).kind).toBe('none');
    expect((await loadMonthlySurvey(call({ status: 'error' }))).kind).toBe('none');
    expect((await loadMonthlySurvey(vi.fn(async () => { throw new Error('offline'); }))).kind).toBe('none');
    const withChoice = { ...SURVEY, questions: [...SURVEY.questions, { id: 'q3', type: 'single', text: 'x', required: false, options: ['a', 'b'] }] };
    expect((await loadMonthlySurvey(call({ status: 'success', survey: withChoice }))).kind).toBe('none');
  });
});

describe('画面', () => {
  const src = readFileSync('src/components/MonthlySurveySheet.tsx', 'utf8');
  it('GAS に聞く前に、端末の中で決める(shouldAskMonthly のあとに loadMonthlySurvey)', () => {
    expect(src.indexOf('shouldAskMonthly(')).toBeGreaterThan(0);
    expect(src.indexOf('shouldAskMonthly(')).toBeLessThan(src.indexOf('loadMonthlySurvey('));
  });
  it('既存の submitSurvey(端末の印)で送る。回答ずみ・受付終了は黙って閉じ、通信の失敗は、もう一度だけ', () => {
    expect(src).toContain('submitSurveyAnswers(survey.id');
    expect(src).toContain('noteMonthlySendFailed(Date.now(), wasRetry.current)');
    expect(src).toContain('markAnswered(survey.id)');
  });
  it('閉じる「×」は、見出しの行の中(中身に重ならない。下の余白をマイナスにしない)', () => {
    expect(src).toContain('aria-label="閉じる"');
    expect(src).not.toMatch(/-mb-\d/);
  });
  it('アプリの本体に置く(検札・?survey= の画面は、本体を出さない)', () => {
    expect(readFileSync('src/App.tsx', 'utf8')).toContain('<MonthlySurveySheet />');
  });
});
