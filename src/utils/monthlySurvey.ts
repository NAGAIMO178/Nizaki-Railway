// 毎月の満足度アンケート(アプリを開いたときに出す)。
//  - 日本時間で、毎月10日から月末まで。出すのは月に1回だけ(閉じた・答えた・すでに回答ずみ・受付終了なら、その月はもう出さない)。
//  - 送るときの通信の失敗だけは、その月の、次に開いたときに、もう一度だけ出す。
//  - GAS を呼ぶ前に、端末の中で確かめる(10日より前・この月はもう出した・きょうはもう確かめた・特別な画面 のときは、呼ばない)。
//  - 記録は、端末に月ごとに持つ(保存が使えない端末でも、こわれない)。
import { callGas } from './accountApi';
import { safeStorage } from './safeStorage';
import { parsePublicSurvey, type PublicSurvey, type SurveyCall } from './survey';

export const MONTHLY_START_DAY = 10;
const JST_OFFSET_MS = 9 * 3600 * 1000;
const KEY_PREFIX = 'nizaki_monthly_survey_';

// 日本時間の 年・月・日(端末の時間帯によらない)
export const jstDate = (ms: number): { y: number; m: number; d: number } => {
  const t = new Date(ms + JST_OFFSET_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};
const pad = (n: number) => String(n).padStart(2, '0');
export const monthKey = (ms: number): string => {
  const { y, m } = jstDate(ms);
  return `${y}-${pad(m)}`;
};
export const dayKey = (ms: number): string => {
  const { y, m, d } = jstDate(ms);
  return `${y}-${pad(m)}-${pad(d)}`;
};

// 記録: 'done'(この月はもう出さない)・'retry'(送るときの通信の失敗。次に開いたときに、もう一度だけ出す)・'checked:YYYY-MM-DD'(その日は、もう GAS に聞いた)
type Rec = 'done' | 'retry' | `checked:${string}` | null;

const read = (ms: number): Rec => {
  try {
    return safeStorage.getItem(KEY_PREFIX + monthKey(ms)) as Rec;
  } catch {
    return null;
  }
};
const write = (ms: number, value: Exclude<Rec, null>): void => {
  try {
    safeStorage.setItem(KEY_PREFIX + monthKey(ms), value);
  } catch {
    // 覚えられなくても、続ける(その場合、アプリを開き直すと、また出ることがある)
  }
};

/** GAS に聞くか(端末の中だけで決める) */
export const shouldAskMonthly = (nowMs: number, o: { specialScreen: boolean; tourPending: boolean }): boolean => {
  if (o.specialScreen || o.tourPending) return false;
  if (jstDate(nowMs).d < MONTHLY_START_DAY) return false;
  const rec = read(nowMs);
  if (rec === 'done') return false;
  if (rec === `checked:${dayKey(nowMs)}`) return false;
  return true;
};

const defaultCall: SurveyCall = (a, p) => callGas(a, p) as ReturnType<SurveyCall>;

export type MonthlyLoad = { kind: 'survey'; survey: PublicSurvey } | { kind: 'none' };

/** その月のアンケートを取る。無い・読めない・この画面で出せない形・失敗は 'none' */
export const loadMonthlySurvey = async (call: SurveyCall = defaultCall): Promise<MonthlyLoad> => {
  try {
    const res = await call('getMonthlySurvey', {});
    if (res?.status !== 'success' || !res.survey) return { kind: 'none' };
    const survey = parsePublicSurvey(res.survey);
    // この画面で出せるのは、☆(scale5)と、一言(text)だけ
    if (!survey || !survey.questions.every((q) => q.type === 'scale5' || q.type === 'text')) return { kind: 'none' };
    return { kind: 'survey', survey };
  } catch {
    return { kind: 'none' };
  }
};

/** 聞いたが、出すものが無かった(または取れなかった): その日は、もう聞かない */
export const noteMonthlyNone = (nowMs: number): void => {
  if (read(nowMs) === 'retry') return; // もう一度出す約束は、残す
  write(nowMs, `checked:${dayKey(nowMs)}`);
};

/** 出した: この月は、もう出さない。戻り値は、今回が「もう一度だけ」の回だったか */
export const noteMonthlyShown = (nowMs: number): { wasRetry: boolean } => {
  const wasRetry = read(nowMs) === 'retry';
  write(nowMs, 'done');
  return { wasRetry };
};

/** 送るときに通信できなかった: 次に開いたときに、もう一度だけ出す(すでに、もう一度の回なら、出さない) */
export const noteMonthlySendFailed = (nowMs: number, wasRetry: boolean): void => {
  if (!wasRetry) write(nowMs, 'retry');
};
