import React, { useEffect, useRef, useState } from 'react';
import { Star, X } from 'lucide-react';
import { isLaunched } from '../utils/launch';
import { useBackClose } from '../utils/backClose';
import { isLaunchTourSeen } from './LaunchWelcome';
import { ticketRouteToken } from '../utils/ticketToken';
import { NETWORK_ERROR_TEXT, SURVEY_TEXT_ANSWER_MAX, emptyAnswerInput, buildAnswers, hasAnswered, markAnswered, submitSurveyAnswers, surveyParamFromSearch, type PublicSurvey, type SurveyCall } from '../utils/survey';
import { loadMonthlySurvey, noteMonthlyNone, noteMonthlySendFailed, noteMonthlyShown, shouldAskMonthly } from '../utils/monthlySurvey';

// 毎月の満足度アンケート。アプリを開いたときに、出すかを決めて、出すなら小さなシートで出す(☆と一言)
export const MonthlySurveySheet: React.FC<{ call?: SurveyCall }> = ({ call }) => {
  const [survey, setSurvey] = useState<PublicSurvey | null>(null);
  const [stars, setStars] = useState(0);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [thanks, setThanks] = useState(false);
  const wasRetry = useRef(false);

  useEffect(() => {
    const now = Date.now();
    const specialScreen = ticketRouteToken() !== null || surveyParamFromSearch() !== null;
    const tourPending = isLaunched() && !isLaunchTourSeen();
    if (!shouldAskMonthly(now, { specialScreen, tourPending })) return;
    let alive = true;
    void loadMonthlySurvey(call).then((r) => {
      if (!alive) return;
      if (r.kind === 'none') return noteMonthlyNone(now);
      if (hasAnswered(r.survey.id)) {
        noteMonthlyShown(now);
        return;
      }
      wasRetry.current = noteMonthlyShown(now).wasRetry;
      setSurvey(r.survey);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = () => {
    setSurvey(null);
    setThanks(false);
  };
  useBackClose(survey !== null, close);

  // お礼は、少し見せてから閉じる
  useEffect(() => {
    if (!thanks) return;
    const t = window.setTimeout(close, 1600);
    return () => window.clearTimeout(t);
  }, [thanks]);

  if (!survey) return null;

  const scaleQ = survey.questions.find((q) => q.type === 'scale5');
  const textQ = survey.questions.find((q) => q.type === 'text');
  const missingRequired = survey.questions.some((q) => q.required && (q.type === 'scale5' ? stars === 0 : !text.trim()));

  const send = async () => {
    if (sending || missingRequired) return;
    setSending(true);
    setError(null);
    const inputs = Object.fromEntries(
      survey.questions.map((q) => [q.id, { ...emptyAnswerInput(), scale: q.type === 'scale5' ? stars : 0, text: q.type === 'text' ? text : '' }])
    );
    const res = await submitSurveyAnswers(survey.id, buildAnswers(survey.questions, inputs), call);
    setSending(false);
    if (res.kind === 'done') {
      markAnswered(survey.id);
      setThanks(true);
    } else if (res.kind === 'end') {
      // すでに回答ずみ・受付終了など: 黙って閉じる(この月は、もう出さない)
      if (res.reason === 'already_answered') markAnswered(survey.id);
      close();
    } else if (res.message === NETWORK_ERROR_TEXT) {
      // 通信できなかった: 黙って閉じて、次に開いたときに、もう一度だけ出す
      noteMonthlySendFailed(Date.now(), wasRetry.current);
      close();
    } else {
      setError(res.message);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-slate-900/40 animate-fadeIn pc:justify-center pc:items-center pc:p-4" role="dialog" aria-modal="true" aria-label={survey.title}>
      <button type="button" onClick={close} className="flex-1 cursor-default pc:absolute pc:inset-0 pc:flex-none" aria-label={`${survey.title}を閉じる`} />
      <div className="w-full max-w-md mx-auto bg-white rounded-t-3xl shadow-2xl max-h-[85vh] flex flex-col pc:relative pc:max-w-[420px] pc:rounded-3xl">
        <div className="shrink-0 px-4 pt-4 pb-2 flex items-start justify-between gap-2">
          <h2 className="text-sm font-black text-[#221C35] leading-snug break-words min-w-0">{survey.title}</h2>
          <button type="button" onClick={close} aria-label="閉じる" className="shrink-0 p-1 -mt-0.5 rounded-lg text-[#6B6380] hover:bg-[#F4F3F8] cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto overscroll-contain px-4 pb-6">
          {thanks ? (
            <p className="py-6 text-center text-sm font-black text-[#5B21B6]">ありがとうございました</p>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              {survey.description && <p className="text-[12px] text-[#6B6380] leading-relaxed whitespace-pre-wrap break-words">{survey.description}</p>}

              {scaleQ && (
                <fieldset>
                  <legend className="text-xs font-black text-[#221C35] mb-2">{scaleQ.text}</legend>
                  <div role="radiogroup" aria-label={scaleQ.text} className="flex justify-center gap-2">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        role="radio"
                        aria-checked={stars === n}
                        aria-label={`${n}`}
                        disabled={sending}
                        onClick={() => setStars(n)}
                        className="p-1 rounded-lg cursor-pointer hover:bg-[#F4F3F8]"
                      >
                        <Star className={`w-8 h-8 ${n <= stars ? 'fill-amber-400 text-amber-400' : 'text-[#D1C9E3]'}`} strokeWidth={1.8} />
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}

              {textQ && (
                <label className="block">
                  <span className="block text-xs font-black text-[#221C35] mb-1.5">{textQ.text}</span>
                  <textarea
                    value={text}
                    disabled={sending}
                    maxLength={SURVEY_TEXT_ANSWER_MAX}
                    onChange={(e) => setText(e.target.value)}
                    rows={3}
                    className="w-full rounded-xl border border-[#E6E2EE] px-3 py-2 text-sm text-[#221C35] focus:outline-none focus:border-[#5B21B6]"
                  />
                </label>
              )}

              {error && (
                <p role="alert" className="text-xs font-bold text-[#B91C1C]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={sending || missingRequired}
                className="w-full bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm py-3 rounded-xl cursor-pointer transition-colors"
              >
                {sending ? '送っています…' : '送信'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default MonthlySurveySheet;
