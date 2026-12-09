import type { TabType } from '../types';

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
