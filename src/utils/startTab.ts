import type { TabType } from '../types';
import { newYearOpen } from './newYearTrain';

// 公式サイトの「時刻表」「アプリで予約」から、そのタブを直接開くための指定(?go=timetable / ?go=reservation)

// 起動時に開くタブ。指定が無い・知らない値は null(いつもどおりホーム)
export const startTabFromSearch = (search: string): TabType | null => {
  const go = new URLSearchParams(search).get('go');
  return go === 'timetable' || go === 'reservation' ? go : null;
};

// 使い終わった go だけを外した URL(再読み込みでは、ふつうの動きになる)。go が無ければ null
export const urlWithoutGo = (href: string): string | null => {
  const url = new URL(href);
  if (!url.searchParams.has('go')) return null;
  url.searchParams.delete('go');
  return url.toString();
};

// 公式サイトの初日の出号の告知(?go=hinode)から、初日の出号の画面を直接開くか。
// 元日の列車が終わって入口が消えたあとは、開かない(いつもどおりホーム)
export const opensNewYear = (search: string, nowMs: number): boolean =>
  new URLSearchParams(search).get('go') === 'hinode' && newYearOpen(nowMs);

// アプリの都合の読み込み直し(更新・画面のファイルの取り直し)でも行き先を失わないように、
// そのときだけ go を URL に戻す。読み込んだ側はまた一度使って外すので、引き戻し続けない
let goOnReload: 'hinode' | null = null;
export const keepGoOnReload = (go: 'hinode' | null): void => {
  goOnReload = go;
};
export const urlWithGo = (href: string, go: string): string => {
  const url = new URL(href);
  url.searchParams.set('go', go);
  return url.toString();
};
export const reloadApp = (): void => {
  if (goOnReload) {
    try {
      window.history.replaceState(window.history.state, '', urlWithGo(window.location.href, goOnReload));
    } catch {
      // 戻せなくても、読み込み直しはする
    }
  }
  window.location.reload();
};
