// Google アナリティクス(GA4)への窓口。読み込むかどうかの条件は、public/analytics.js(index.html が読み込む)にある。
export type AnalyticsEvent = 'sign_up_start' | 'sign_up' | 'login' | 'reservation_complete';

interface AnalyticsApi {
  track: (name: AnalyticsEvent) => void;
  pause: () => () => void;
}

const api = (): AnalyticsApi | undefined => (typeof window === 'undefined' ? undefined : (window as unknown as { nizakiAnalytics?: AnalyticsApi }).nizakiAnalytics);

// 成功したときに呼ぶ。名前だけを送る(氏名・会員番号・予約番号・入力内容は、付けない)
export const trackEvent = (name: AnalyticsEvent): void => api()?.track(name);

// 呼んでから、戻り値を呼ぶまで、GA は何も送らない(useEffect の中で、そのまま返して使える)
export const pauseAnalytics = (): (() => void) => api()?.pause() ?? (() => {});
